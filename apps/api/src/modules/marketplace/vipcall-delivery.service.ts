import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/services/database.service.js';
import { getPlatformTenantId, isPlatformTenant, NOT_PLATFORM_TENANT_MESSAGE } from '../../common/security/secrets.js';
import { TenantIntegrationsService } from '../integrations/tenant-integrations.service.js';
import { vipCallToLeadStatus } from './vipcall.status.js';
import { buildVipCallPayload } from './vipcall.payload.js';

const DEFAULT_URL = 'https://vipcalldailer.com/api/v1/leads';
const TIMEOUT_MS = 15000;

export interface VipCallDeliveryResult {
  leadId: string;
  ok: boolean;
  skipped?: boolean;
  httpStatus?: number;
  message: string;
  errors?: Record<string, string>;
  response?: any;
}

/**
 * Sends leads to Aroundhome through the VIP Call Dialer API.
 * - No placeholder data: incomplete leads are not sent (errors are returned instead).
 * - No simulated success: network errors and non-2xx answers are reported as failures.
 * - A lead that was delivered successfully is not sent twice unless `force` is set.
 */
@Injectable()
export class VipCallDeliveryService {
  private readonly logger = new Logger(VipCallDeliveryService.name);

  private readonly integrations: TenantIntegrationsService;

  constructor(
    private readonly db: DatabaseService,
    @Optional() integrations?: TenantIntegrationsService,
  ) {
    this.integrations = integrations || new TenantIntegrationsService(db);
  }

  /** Message when the company has no VIP Call access (own credentials or, for the platform, env). */
  private missing(tenantId: string) {
    return isPlatformTenant(tenantId) ? 'VIPCALL_API_KEY ist nicht konfiguriert' : NOT_PLATFORM_TENANT_MESSAGE;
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
    const prov = await this.db.query(
      `SELECT * FROM lead_provenance WHERE lead_id = $1 ORDER BY opt_in_timestamp ASC`,
      [leadId],
    );
    return { lead: res.rows[0], provenance: prov.rows };
  }

  async preview(tenantId: string, leadId: string) {
    if ((await this.integrations.deliveryMode(tenantId)).viaPlatform) {
      return { ready: false, errors: { integration: 'Ihre Leads werden über Calendra an die Abnehmer weitergeleitet. Direktversand ist für Ihre Firma nicht freigeschaltet.' }, payload: null, lastDelivery: null };
    }
    if (!(await this.integrations.vipcall(tenantId))) {
      return { ready: false, errors: { integration: this.missing(tenantId) }, payload: null, lastDelivery: null };
    }
    const { lead, provenance } = await this.loadLead(tenantId, leadId);
    const { payload, errors } = buildVipCallPayload(lead, provenance);
    return { ready: !!payload, errors, payload, lastDelivery: lead.extra_data?.aroundhomeDelivery || null };
  }

  /**
   * @param opts.viaPlatform  the lead belongs to a company on the platform but is sent with the
   *   platform operator's VIP Call contract. The result is kept separately (extra_data.platformAroundhome,
   *   external id `LNKP-…`) so it does not show up in the company's own deliveries, status or cash.
   */
  async deliver(
    tenantId: string,
    leadId: string,
    opts: { force?: boolean; actorId?: string; viaPlatform?: boolean } = {},
  ): Promise<VipCallDeliveryResult> {
    const via = !!opts.viaPlatform;
    const storeKey = via ? 'platformAroundhome' : 'aroundhomeDelivery';
    if (!via && (await this.integrations.deliveryMode(tenantId)).viaPlatform) {
      return { leadId, ok: false, message: 'Ihre Leads werden über Calendra an die Abnehmer weitergeleitet. Direktversand ist für Ihre Firma nicht freigeschaltet.' };
    }
    // The company's own VIP Call access; the platform company may still use the environment key
    const creds = await this.integrations.vipcall(via ? getPlatformTenantId() : tenantId);
    if (!creds) return { leadId, ok: false, message: this.missing(via ? getPlatformTenantId() : tenantId) };
    const { lead, provenance } = await this.loadLead(tenantId, leadId);
    const last = lead.extra_data?.[storeKey];
    if (last?.ok && !opts.force) {
      return { leadId, ok: true, skipped: true, message: `Bereits am ${new Date(last.sentAt).toLocaleString('de-DE')} gesendet` };
    }

    const { payload, errors } = buildVipCallPayload(lead, provenance);
    if (!payload) {
      return { leadId, ok: false, message: 'Lead unvollständig – nicht gesendet', errors };
    }
    if (via) payload.external_id = `LNKP-${lead.id}`;

    const apiKey = creds.apiKey;

    let httpStatus = 0;
    let response: any = null;
    let ok = false;
    let message = '';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(creds.apiUrl || DEFAULT_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Accept-Language': 'de',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        httpStatus = res.status;
        const text = await res.text();
        try {
          response = JSON.parse(text);
        } catch {
          response = text.slice(0, 500);
        }
        ok = res.ok;
        message = ok ? 'An Aroundhome (VIP Call) übermittelt' : `VIP Call hat abgelehnt (HTTP ${res.status})`;
      } finally {
        clearTimeout(timer);
      }
    } catch (err: any) {
      message = `VIP Call nicht erreichbar: ${err?.name === 'AbortError' ? 'Zeitüberschreitung' : err?.message || err}`;
    }

    const vipLead = typeof response === 'object' && response ? response.lead || null : null;
    const delivery = {
      ok,
      httpStatus,
      externalId: payload.external_id,
      sentAt: new Date().toISOString(),
      response: typeof response === 'object' ? response : String(response ?? ''),
      // VIP Call's own lead number and first status – later updated by the status webhook
      ...(ok && vipLead
        ? {
            partner: {
              vipcallLeadId: vipLead.lead_id ?? response.lead_id ?? null,
              code: vipLead.status?.code ?? null,
              label: vipLead.status?.label ?? null,
              reason: vipLead.status?.reason ?? null,
              money: vipLead.money ?? null,
              updatedAt: new Date().toISOString(),
            },
          }
        : {}),
    };
    await this.db.query(
      `UPDATE leads
       SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object($6::text, $1::jsonb),
           status = CASE WHEN $2::boolean AND NOT $7::boolean THEN COALESCE($5::text, 'ROUTED') ELSE status END,
           updated_at = NOW()
       WHERE id = $3 AND tenant_id = $4`,
      [
        JSON.stringify(via ? { ...delivery, actorId: opts.actorId || null } : delivery),
        ok,
        leadId,
        tenantId,
        ok ? vipCallToLeadStatus(vipLead?.status?.code) : null,
        storeKey,
        via,
      ],
    );
    await this.db
      .query(
        `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
         VALUES ($1, $2, $3, $4, 'USER', $5)`,
        [
          randomUUID(),
          leadId,
          tenantId,
          `${via ? 'PLATFORM_' : ''}${ok ? 'AROUNDHOME_DELIVERED' : 'AROUNDHOME_DELIVERY_FAILED'}`,
          JSON.stringify({ ...delivery, actorId: opts.actorId }),
        ],
      )
      .catch(() => undefined);

    this.logger.log(`VIP Call delivery ${leadId}: ${ok ? 'OK' : 'FAILED'} (${httpStatus})`);
    return { leadId, ok, httpStatus, message, response };
  }

  /** Sends several leads one after another (max. ~2 per second). */
  async deliverMany(tenantId: string, leadIds: string[], opts: { actorId?: string } = {}) {
    const results: VipCallDeliveryResult[] = [];
    for (const id of leadIds.slice(0, 500)) {
      try {
        results.push(await this.deliver(tenantId, id, opts));
      } catch (err: any) {
        results.push({ leadId: id, ok: false, message: err?.message || 'Fehler' });
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return {
      total: results.length,
      sent: results.filter((r) => r.ok && !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    };
  }
}
