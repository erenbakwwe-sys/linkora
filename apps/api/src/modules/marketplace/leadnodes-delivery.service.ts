import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/services/database.service.js';
import { runAsSystem } from '../../common/services/request-context.js';
import { getPlatformTenantId, isPlatformTenant, NOT_PLATFORM_TENANT_MESSAGE } from '../../common/security/secrets.js';
import { LeadnodesCredentials, TenantIntegrationsService } from '../integrations/tenant-integrations.service.js';
import { buildLeadnodesPayload, leadnodesLeadTypes, LEADNODES_PV_LEAD_TYPE_ID } from './leadnodes.payload.js';

const DEFAULT_URL = 'https://app.leadnodes.com/api/v2/lead';
const TIMEOUT_MS = 15000;

/** Personal API token (Leadnodes calls the variable LEADNODES_TOKEN; LEADNODES_API_TOKEN works too). */
export function leadnodesToken(): string {
  return (process.env.LEADNODES_API_TOKEN || process.env.LEADNODES_TOKEN || '').trim();
}

/** Lead create URL; other endpoints are resolved relative to it (…/api/v2/lead/types). */
function leadnodesUrl(creds: LeadnodesCredentials, suffix = ''): string {
  return (creds.apiUrl || DEFAULT_URL).replace(/\/+$/, '') + suffix;
}

/**
 * Maximum leads per day and project. Treppenlift: up to five per day as agreed with Leadnodes.
 * Override with LEADNODES_DAILY_CAPS={"treppenlift":5,"photovoltaik":20}.
 */
export function leadnodesDailyCaps(env: string | undefined = process.env.LEADNODES_DAILY_CAPS): Record<string, number> {
  const caps: Record<string, number> = { treppenlift: 5 };
  if (!env) return caps;
  try {
    for (const [slug, n] of Object.entries(JSON.parse(env) || {})) {
      const v = Number(n);
      if (Number.isInteger(v) && v >= 0) caps[slug.toLowerCase()] = v;
    }
  } catch {
    /* invalid JSON: keep the defaults */
  }
  return caps;
}

async function callLeadnodes(creds: LeadnodesCredentials, method: 'GET' | 'POST', url: string, body?: unknown) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${creds.token}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    const text = await res.text();
    let response: any;
    try {
      response = JSON.parse(text);
    } catch {
      response = text.slice(0, 500);
    }
    return { httpStatus: res.status, ok: res.ok, response };
  } finally {
    clearTimeout(timer);
  }
}

/** Human-readable reason for a failed Leadnodes call (401/403/422 as described by Leadnodes). */
export function leadnodesErrorText(httpStatus: number, response: any): string {
  const warnings = leadnodesWarnings(response);
  const detail = warnings.length ? `: ${warnings.join(' ')}` : typeof response?.message === 'string' ? `: ${response.message}` : '';
  if (httpStatus === 401) return `Token ungültig (HTTP 401)${detail}`;
  if (httpStatus === 403) return `Keine Berechtigung (HTTP 403)${detail}`;
  if (httpStatus === 422) return `Felder fehlerhaft (HTTP 422)${detail}`;
  return `Leadnodes hat abgelehnt (HTTP ${httpStatus})${detail}`;
}

export interface LeadnodesDeliveryResult {
  leadId: string;
  ok: boolean;
  skipped?: boolean;
  httpStatus?: number;
  message: string;
  errors?: Record<string, string>;
  response?: any;
}

/** Warning texts from a Leadnodes error answer: { data: [{ type: 'warning', msg: [...] }] }. */
export function leadnodesWarnings(response: any): string[] {
  const data = response && typeof response === 'object' ? response.data : null;
  if (!Array.isArray(data)) {
    // Laravel-style validation answer: { message, errors: { field: [..] } }
    const errs = response && typeof response === 'object' ? response.errors : null;
    return errs && typeof errs === 'object' ? Object.values(errs).flat().map(String) : [];
  }
  return data.flatMap((d: any) => (Array.isArray(d?.msg) ? d.msg : d?.msg ? [d.msg] : [])).map(String);
}

/**
 * Sends leads to Leadnodes (second buyer next to Aroundhome / VIP Call); lead type per project.
 * Leads already sent to Aroundhome can be sent here as well.
 * - No placeholder data: incomplete leads are not sent.
 * - No simulated success: only an answer with a Leadnodes lead_id counts as delivered.
 * - A lead that was delivered successfully is not sent twice unless `force` is set.
 */
@Injectable()
export class LeadnodesDeliveryService {
  private readonly logger = new Logger(LeadnodesDeliveryService.name);

  private readonly integrations: TenantIntegrationsService;

  constructor(
    private readonly db: DatabaseService,
    @Optional() integrations?: TenantIntegrationsService,
  ) {
    this.integrations = integrations || new TenantIntegrationsService(db);
  }

  /** The company's Leadnodes access (own token; the platform company may use the environment). */
  credentials(tenantId: string) {
    return this.integrations.leadnodes(tenantId);
  }

  private missing(tenantId: string) {
    return isPlatformTenant(tenantId) ? 'LEADNODES_API_TOKEN ist nicht konfiguriert' : NOT_PLATFORM_TENANT_MESSAGE;
  }

  private async loadLead(tenantId: string, leadId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(leadId)) throw new NotFoundException('Lead nicht gefunden');
    const res = await this.db.query(
      `SELECT l.*, p.slug AS project_slug, p.name AS project_name
       FROM leads l LEFT JOIN projects p ON p.id = l.project_id
       WHERE l.id = $1 AND l.tenant_id = $2`,
      [leadId, tenantId],
    );
    if (!res.rows[0]) throw new NotFoundException('Lead nicht gefunden');
    return res.rows[0];
  }

  /** Step 1 from Leadnodes: can we read the lead types with our token? (GET /api/v2/lead/types) */
  async checkAccess(tenantId: string) {
    const creds = await this.credentials(tenantId);
    if (!creds) return { ok: false, message: this.missing(tenantId) };
    try {
      const r = await callLeadnodes(creds, 'GET', leadnodesUrl(creds, '/types'));
      const list: any[] = Array.isArray(r.response) ? r.response : Array.isArray(r.response?.data) ? r.response.data : [];
      const types = list.map((t: any) => ({ id: t?.id ?? t?.lead_type_id, name: t?.name ?? t?.title ?? t?.short_code ?? null }));
      const pv = types.some((t) => Number(t.id) === LEADNODES_PV_LEAD_TYPE_ID);
      return {
        ok: r.ok,
        httpStatus: r.httpStatus,
        message: r.ok ? (pv ? 'Zugang ok – Photovoltaik (668) ist freigeschaltet' : 'Zugang ok, aber Photovoltaik (668) fehlt in der Liste') : leadnodesErrorText(r.httpStatus, r.response),
        photovoltaik668: pv,
        types,
        configuredForProjects: creds.leadTypes,
        dailyCaps: creds.dailyCaps,
        raw: r.ok && types.length === 0 ? r.response : undefined,
      };
    } catch (err: any) {
      return { ok: false, message: `Leadnodes nicht erreichbar: ${err?.name === 'AbortError' ? 'Zeitüberschreitung' : err?.message || err}` };
    }
  }

  /**
   * Step 2 from Leadnodes: technical PV test lead, marked as test, with our own contact data.
   * Not linked to any customer; no recording is sent.
   */
  async sendTestLead(tenantId: string, input: { phone?: string; email?: string; companyName?: string }) {
    const phone = String(input?.phone || '').trim();
    const email = String(input?.email || '').trim();
    if ((phone.match(/\d/g) || []).length < 6) return { ok: false, message: 'Eigene Testnummer fehlt' };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, message: 'Eigene Test-E-Mail fehlt' };
    const creds = await this.credentials(tenantId);
    if (!creds) return { ok: false, message: this.missing(tenantId) };
    const payload = {
      lead_type_id: LEADNODES_PV_LEAD_TYPE_ID,
      first_name: 'Test',
      last_name: String(input?.companyName || '').trim().slice(0, 80) || 'Calendra Group',
      email,
      phone,
      zip_code: '04178',
      city: 'Leipzig',
      country_code: 'DE',
      custom_data: {
        info: 'Technischer Test – bitte nicht kontaktieren',
        hausart: 'Ein-Zweifamilienhaus',
        dachart: 'Satteldach',
        stromspeicher: 'Ja',
      },
    };
    try {
      const r = await callLeadnodes(creds, 'POST', leadnodesUrl(creds), payload);
      const ok = r.ok && r.response?.lead_id != null;
      this.logger.log(`Leadnodes test lead: ${ok ? `OK lead_id=${r.response.lead_id}` : `FAILED (${r.httpStatus})`}`);
      return {
        ok,
        httpStatus: r.httpStatus,
        leadId: ok ? r.response.lead_id : null,
        message: ok ? `Test-Lead angenommen – Leadnodes lead_id ${r.response.lead_id}` : leadnodesErrorText(r.httpStatus, r.response),
        response: r.response,
      };
    } catch (err: any) {
      return { ok: false, message: `Leadnodes nicht erreichbar: ${err?.name === 'AbortError' ? 'Zeitüberschreitung' : err?.message || err}` };
    }
  }

  /** Leads the platform sent to Leadnodes today for a project: its own and forwarded company leads. */
  private async platformSentToday(slug: string): Promise<number> {
    const res = await runAsSystem(() =>
      this.db.query(
        `SELECT COUNT(*)::int AS n FROM leads l LEFT JOIN projects p ON p.id = l.project_id
          WHERE lower(p.slug) = $2
            AND ((l.tenant_id = $1 AND l.extra_data->'leadnodesDelivery'->>'ok' = 'true'
                  AND (l.extra_data->'leadnodesDelivery'->>'sentAt')::timestamptz >= date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')
              OR (l.extra_data->'platformLeadnodes'->>'ok' = 'true'
                  AND (l.extra_data->'platformLeadnodes'->>'sentAt')::timestamptz >= date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'))`,
        [getPlatformTenantId(), slug],
      ),
    );
    return res.rows[0]?.n ?? 0;
  }

  async preview(tenantId: string, leadId: string) {
    const creds = await this.credentials(tenantId);
    if (!creds) return { ready: false, errors: { integration: this.missing(tenantId) }, payload: null, lastDelivery: null };
    const lead = await this.loadLead(tenantId, leadId);
    const { payload, errors } = buildLeadnodesPayload(lead, creds.leadTypes);
    return { ready: !!payload, errors, payload, lastDelivery: lead.extra_data?.leadnodesDelivery || null };
  }

  /** @param opts.viaPlatform  company lead sent with the platform operator's Leadnodes account (kept separately). */
  async deliver(
    tenantId: string,
    leadId: string,
    opts: { force?: boolean; actorId?: string; viaPlatform?: boolean } = {},
  ): Promise<LeadnodesDeliveryResult> {
    const via = !!opts.viaPlatform;
    const storeKey = via ? 'platformLeadnodes' : 'leadnodesDelivery';
    if (!via && (await this.integrations.deliveryMode(tenantId)).viaPlatform) {
      return { leadId, ok: false, message: 'Ihre Leads werden über Calendra an die Abnehmer weitergeleitet. Direktversand ist für Ihre Firma nicht freigeschaltet.' };
    }
    // The company's own Leadnodes account (the environment token belongs to the platform company)
    const creds = await this.credentials(via ? getPlatformTenantId() : tenantId);
    if (!creds) return { leadId, ok: false, message: this.missing(via ? getPlatformTenantId() : tenantId) };
    const lead = await this.loadLead(tenantId, leadId);
    const last = lead.extra_data?.[storeKey];
    if (last?.ok && !opts.force) {
      return { leadId, ok: true, skipped: true, message: `Bereits am ${new Date(last.sentAt).toLocaleString('de-DE')} an Leadnodes gesendet` };
    }

    const { payload, errors } = buildLeadnodesPayload(lead, creds.leadTypes);
    if (!payload) return { leadId, ok: false, message: 'Lead unvollständig – nicht gesendet', errors };

    // Daily limit per project (e.g. Treppenlift: 5 per day)
    const slug = String(lead.project_slug || '').toLowerCase();
    const cap = creds.dailyCaps[slug];
    if (cap !== undefined && via) {
      // the platform's daily limit counts its own leads and company leads it forwarded
      const n = await this.platformSentToday(slug);
      if (n >= cap) {
        return { leadId, ok: false, message: `Tageslimit für ${lead.project_name || slug} erreicht (${n}/${cap} heute an Leadnodes gesendet)` };
      }
    } else if (cap !== undefined) {
      const sentToday = await this.db.query(
        `SELECT COUNT(*)::int AS n FROM leads l LEFT JOIN projects p ON p.id = l.project_id
          WHERE l.tenant_id = $1 AND lower(p.slug) = $2
            AND l.extra_data->'leadnodesDelivery'->>'ok' = 'true'
            AND (l.extra_data->'leadnodesDelivery'->>'sentAt')::timestamptz
                >= date_trunc('day', NOW() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'`,
        [tenantId, slug],
      );
      const n = sentToday.rows[0]?.n ?? 0;
      if (n >= cap) {
        return { leadId, ok: false, message: `Tageslimit für ${lead.project_name || slug} erreicht (${n}/${cap} heute an Leadnodes gesendet)` };
      }
    }

    let httpStatus = 0;
    let response: any = null;
    let ok = false;
    let message = '';
    try {
      const r = await callLeadnodes(creds, 'POST', leadnodesUrl(creds), payload);
      httpStatus = r.httpStatus;
      response = r.response;
      ok = r.ok && !!response && typeof response === 'object' && response.lead_id != null;
      message = ok ? 'An Leadnodes übermittelt' : leadnodesErrorText(httpStatus, response);
    } catch (err: any) {
      message = `Leadnodes nicht erreichbar: ${err?.name === 'AbortError' ? 'Zeitüberschreitung' : err?.message || err}`;
    }

    const delivery = {
      ok,
      httpStatus,
      sentAt: new Date().toISOString(),
      leadnodesLeadId: ok ? response.lead_id : null,
      message,
      response: typeof response === 'object' ? response : String(response ?? ''),
    };
    await this.db.query(
      `UPDATE leads
       SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object($5::text, $1::jsonb),
           status = CASE WHEN $2::boolean AND NOT $6::boolean AND status IN ('NEW', 'QC_PENDING', 'IN_REVIEW', 'CONFIRMED') THEN 'ROUTED' ELSE status END,
           updated_at = NOW()
       WHERE id = $3 AND tenant_id = $4`,
      [JSON.stringify(via ? { ...delivery, actorId: opts.actorId || null } : delivery), ok, leadId, tenantId, storeKey, via],
    );
    await this.db
      .query(
        `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
         VALUES ($1, $2, $3, $4, 'USER', $5)`,
        [
          randomUUID(),
          leadId,
          tenantId,
          `${via ? 'PLATFORM_' : ''}${ok ? 'LEADNODES_DELIVERED' : 'LEADNODES_DELIVERY_FAILED'}`,
          JSON.stringify({ ...delivery, actorId: opts.actorId }),
        ],
      )
      .catch(() => undefined);

    this.logger.log(`Leadnodes delivery ${leadId}: ${ok ? 'OK' : 'FAILED'} (${httpStatus})`);
    return { leadId, ok, httpStatus, message, response };
  }
}
