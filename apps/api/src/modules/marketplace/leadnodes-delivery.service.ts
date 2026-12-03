import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/services/database.service.js';
import { buildLeadnodesPayload } from './leadnodes.payload.js';

const DEFAULT_URL = 'https://app.leadnodes.com/api/v2/lead';
const TIMEOUT_MS = 15000;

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
  if (!Array.isArray(data)) return [];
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

  constructor(private readonly db: DatabaseService) {}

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

  async preview(tenantId: string, leadId: string) {
    const lead = await this.loadLead(tenantId, leadId);
    const { payload, errors } = buildLeadnodesPayload(lead);
    return { ready: !!payload, errors, payload, lastDelivery: lead.extra_data?.leadnodesDelivery || null };
  }

  async deliver(tenantId: string, leadId: string, opts: { force?: boolean; actorId?: string } = {}): Promise<LeadnodesDeliveryResult> {
    const lead = await this.loadLead(tenantId, leadId);
    const last = lead.extra_data?.leadnodesDelivery;
    if (last?.ok && !opts.force) {
      return { leadId, ok: true, skipped: true, message: `Bereits am ${new Date(last.sentAt).toLocaleString('de-DE')} an Leadnodes gesendet` };
    }

    const { payload, errors } = buildLeadnodesPayload(lead);
    if (!payload) return { leadId, ok: false, message: 'Lead unvollständig – nicht gesendet', errors };

    const token = process.env.LEADNODES_API_TOKEN;
    if (!token) return { leadId, ok: false, message: 'LEADNODES_API_TOKEN ist nicht konfiguriert' };

    let httpStatus = 0;
    let response: any = null;
    let ok = false;
    let message = '';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(process.env.LEADNODES_API_URL || DEFAULT_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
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
        ok = res.ok && !!response && typeof response === 'object' && response.lead_id != null;
        const warnings = leadnodesWarnings(response);
        message = ok
          ? 'An Leadnodes übermittelt'
          : `Leadnodes hat abgelehnt (HTTP ${res.status})${warnings.length ? `: ${warnings.join(' ')}` : ''}`;
      } finally {
        clearTimeout(timer);
      }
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
       SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('leadnodesDelivery', $1::jsonb),
           status = CASE WHEN $2::boolean AND status IN ('NEW', 'QC_PENDING', 'IN_REVIEW', 'CONFIRMED') THEN 'ROUTED' ELSE status END,
           updated_at = NOW()
       WHERE id = $3 AND tenant_id = $4`,
      [JSON.stringify(delivery), ok, leadId, tenantId],
    );
    await this.db
      .query(
        `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
         VALUES ($1, $2, $3, $4, 'USER', $5)`,
        [randomUUID(), leadId, tenantId, ok ? 'LEADNODES_DELIVERED' : 'LEADNODES_DELIVERY_FAILED', JSON.stringify({ ...delivery, actorId: opts.actorId })],
      )
      .catch(() => undefined);

    this.logger.log(`Leadnodes delivery ${leadId}: ${ok ? 'OK' : 'FAILED'} (${httpStatus})`);
    return { leadId, ok, httpStatus, message, response };
  }
}
