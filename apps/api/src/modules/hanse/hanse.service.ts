import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { getPlatformTenantId, isPlatformTenant } from '../../common/security/secrets.js';
import { IngestionService } from '../leads/ingestion.service.js';

/** Hanse Wasserfilter – the platform operator's own product. */
export const HANSE_PROJECT_ID = 'cccccccc-0000-0000-0000-000000000007';

/**
 * SELF: the company calls the customer again itself (water analysis follow-up, filter offer).
 * HANDOVER: the company hands the lead to the platform, which does the calls.
 */
export type HanseMode = 'SELF' | 'HANDOVER';

/** Commission per confirmed sale (EUR). Defaults 200 / 150, adjustable via environment. */
export function hanseCommission(mode: HanseMode): number {
  const env = mode === 'SELF' ? process.env.HANSE_PROVISION_SELBST : process.env.HANSE_PROVISION_UEBERGABE;
  const n = Number(env);
  if (Number.isFinite(n) && n >= 0) return n;
  return mode === 'SELF' ? 200 : 150;
}

const MODE_LABEL: Record<HanseMode, string> = { SELF: 'Selbst nachtelefonieren', HANDOVER: 'An Calendra übergeben' };

@Injectable()
export class HanseService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ingestion: IngestionService,
  ) {}

  settings(tenantId: string) {
    return {
      projectId: HANSE_PROJECT_ID,
      platform: isPlatformTenant(tenantId),
      commission: { SELF: hanseCommission('SELF'), HANDOVER: hanseCommission('HANDOVER') },
      modes: MODE_LABEL,
    };
  }

  private async loadLead(tenantId: string, leadId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(leadId || '')) throw new NotFoundException('Lead nicht gefunden.');
    const r = await this.db.query(
      `SELECT l.*, t.name AS tenant_name, t.is_platform_customer
         FROM leads l JOIN tenants t ON t.id = l.tenant_id
        WHERE l.id = $1 AND l.tenant_id = $2`,
      [leadId, tenantId],
    );
    const lead = r.rows[0];
    if (!lead) throw new NotFoundException('Lead nicht gefunden.');
    if (lead.project_id !== HANSE_PROJECT_ID) throw new BadRequestException('Kein Hanse-Wasserfilter-Lead.');
    return lead;
  }

  private async event(tenantId: string, leadId: string, type: string, payload: any) {
    await this.db
      .query(`INSERT INTO lead_events (lead_id, tenant_id, event_type, actor_type, payload) VALUES ($1, $2, $3, 'USER', $4)`, [
        leadId,
        tenantId,
        type,
        JSON.stringify(payload),
      ])
      .catch(() => undefined);
  }

  private async mergeHanse(tenantId: string, leadId: string, patch: Record<string, any>) {
    await this.db.query(
      `UPDATE leads
          SET extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb), '{hanse}',
                                     COALESCE(extra_data->'hanse', '{}'::jsonb) || $3::jsonb),
              updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [leadId, tenantId, JSON.stringify(patch)],
    );
  }

  /** The company chooses how the lead is worked: hand it over to the platform or call itself. */
  async setMode(tenantId: string, leadId: string, mode: HanseMode, actor?: { id?: string; email?: string }) {
    if (mode !== 'SELF' && mode !== 'HANDOVER') throw new BadRequestException('Unbekannte Bearbeitungsart.');
    if (isPlatformTenant(tenantId)) throw new BadRequestException('Calendra bearbeitet eigene Leads direkt.');
    const lead = await this.loadLead(tenantId, leadId);
    const h = lead.extra_data?.hanse || {};
    if (h.commission) throw new BadRequestException('Für diesen Lead ist der Verkauf bereits bestätigt.');
    if (h.platformLeadId && mode === 'SELF') throw new BadRequestException('Der Lead wurde bereits an Calendra übergeben.');
    if (mode === 'HANDOVER') return this.handover(lead, actor);
    await this.mergeHanse(tenantId, leadId, { mode: 'SELF', commissionEur: hanseCommission('SELF'), modeSetAt: new Date().toISOString() });
    await this.event(tenantId, leadId, 'HANSE_MODE', { mode: 'SELF', by: actor?.email || null });
    return { mode: 'SELF', commissionEur: hanseCommission('SELF') };
  }

  /** Copies the lead (with its consent proof) to the platform company, which calls the customer. */
  private async handover(lead: any, actor?: { id?: string; email?: string }) {
    const h = lead.extra_data?.hanse || {};
    if (h.platformLeadId) return { mode: 'HANDOVER', platformLeadId: h.platformLeadId, alreadyHandedOver: true };
    const prov = (
      await this.db.query(`SELECT * FROM lead_provenance WHERE lead_id = $1 ORDER BY opt_in_timestamp ASC LIMIT 1`, [lead.id])
    ).rows[0];
    if (!prov || lead.consent_verified !== true) {
      throw new BadRequestException('Ohne nachgewiesene Einwilligung kann der Lead nicht übergeben werden.');
    }
    const platform = getPlatformTenantId();
    const extra = lead.extra_data || {};
    const input: any = {
      projectId: HANSE_PROJECT_ID,
      firstName: lead.first_name,
      lastName: lead.last_name,
      phone: lead.phone_e164 || lead.phone_raw,
      phoneCountry: 'DE',
      email: lead.email || undefined,
      street: lead.street || undefined,
      houseNumber: lead.house_number || undefined,
      postalCode: lead.postal_code || undefined,
      city: lead.city || undefined,
      answers: extra.answers || {},
      extraData: {
        hanseSource: { tenantId: lead.tenant_id, leadId: lead.id, company: lead.tenant_name, handedOverAt: new Date().toISOString() },
        ...(Array.isArray(extra.formattedAnswers) ? { formattedAnswers: extra.formattedAnswers } : {}),
        ...(extra.anrede ? { anrede: extra.anrede } : {}),
      },
      notes: [`Übergeben von ${lead.tenant_name}`, extra.notes].filter(Boolean).join(' – '),
      provenance: {
        source: `Übergabe ${lead.tenant_name}: ${prov.source || 'Telefon'}`.slice(0, 200),
        optInTimestamp: new Date(prov.opt_in_timestamp).toISOString(),
        consentText: prov.consent_text,
        consentVersion: prov.consent_version || 'v1',
        consentChannel: prov.consent_channel || 'PHONE',
      },
    };
    const res: any = await runAsTenant(platform, () =>
      this.ingestion.ingestLeadRow(platform, input, { channel: 'HANSE_UEBERGABE', rawPayload: { formattedAnswers: extra.formattedAnswers, notes: input.notes } } as any),
    );
    const platformLeadId = res?.leadId;
    if (!res?.success || !platformLeadId) {
      throw new BadRequestException(`Übergabe fehlgeschlagen: ${res?.message || (res?.errors || []).join(', ') || 'unbekannt'}`);
    }
    await runAsTenant(platform, () =>
      this.db.query(
        `UPDATE leads SET extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('hanseSource', $2::jsonb) WHERE id = $1 AND tenant_id = $3`,
        [platformLeadId, JSON.stringify(input.extraData.hanseSource), platform],
      ),
    );
    await this.mergeHanse(lead.tenant_id, lead.id, {
      mode: 'HANDOVER',
      commissionEur: hanseCommission('HANDOVER'),
      platformLeadId,
      handedOverAt: new Date().toISOString(),
    });
    await this.event(lead.tenant_id, lead.id, 'HANSE_HANDOVER', { platformLeadId, by: actor?.email || null });
    return { mode: 'HANDOVER', commissionEur: hanseCommission('HANDOVER'), platformLeadId, duplicate: !!res.isDuplicate };
  }

  /** SELF mode: the company reports a sale; Calendra confirms it (status Verkauft → commission). */
  async reportSale(tenantId: string, leadId: string, note: string, actor?: { id?: string; email?: string }) {
    const lead = await this.loadLead(tenantId, leadId);
    const h = lead.extra_data?.hanse || {};
    if (h.mode !== 'SELF') throw new BadRequestException('Verkäufe meldet nur, wer selbst nachtelefoniert.');
    if (h.commission) throw new BadRequestException('Der Verkauf ist bereits bestätigt.');
    const report = { at: new Date().toISOString(), note: String(note || '').trim().slice(0, 500) || null, by: actor?.email || null };
    // back into Calendra's "Zu prüfen" list
    await this.db.query(
      `UPDATE leads
          SET extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb) - 'platformReview', '{hanse}',
                                     COALESCE(extra_data->'hanse', '{}'::jsonb) || jsonb_build_object('saleReported', $3::jsonb)),
              status = 'QC_PENDING', updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [leadId, tenantId, JSON.stringify(report)],
    );
    await this.event(tenantId, leadId, 'HANSE_SALE_REPORTED', report);
    return { reported: true };
  }

  /**
   * Result of Calendra's own calls on a handed-over lead (lead of the platform company):
   * water analysis done (follow-up call in N days), sold, or no interest. Sold / no interest are
   * passed on to the company's lead (status, commission).
   */
  async platformOutcome(
    platformLeadId: string,
    outcome: 'ANALYSIS_DONE' | 'SOLD' | 'NO_INTEREST',
    opts: { note?: string; followUpDays?: number; actor?: { id?: string; email?: string } } = {},
  ) {
    const platform = getPlatformTenantId();
    const lead = await runAsTenant(platform, () => this.loadLead(platform, platformLeadId));
    const note = String(opts.note || '').trim().slice(0, 500);
    const source = lead.extra_data?.hanseSource;
    if (outcome === 'ANALYSIS_DONE') {
      const days = Math.min(Math.max(Number(opts.followUpDays) || 2, 1), 14);
      const at = new Date(Date.now() + days * 86400000);
      at.setUTCHours(9, 0, 0, 0); // 10:00 Berlin (winter)
      await runAsTenant(platform, async () => {
        await this.db.query(
          `INSERT INTO callbacks (id, tenant_id, lead_id, assigned_user_id, scheduled_at, timezone, notes, status)
           VALUES ($1, $2, $3, $4, $5, 'Europe/Berlin', $6, 'PENDING')`,
          [randomUUID(), platform, platformLeadId, opts.actor?.id && /^[0-9a-f-]{36}$/i.test(opts.actor.id) ? opts.actor.id : null, at.toISOString(),
            `Hanse Wasserfilter: Nachfass nach Wasseranalyse${note ? ` – ${note}` : ''}`],
        );
        await this.mergeHanse(platform, platformLeadId, { analysisDoneAt: new Date().toISOString(), followUpAt: at.toISOString() });
        await this.event(platform, platformLeadId, 'HANSE_ANALYSIS_DONE', { followUpAt: at.toISOString(), note: note || null });
      });
      return { outcome, followUpAt: at.toISOString() };
    }
    if (outcome !== 'SOLD' && outcome !== 'NO_INTEREST') throw new BadRequestException('Unbekanntes Ergebnis.');
    const sold = outcome === 'SOLD';
    await runAsTenant(platform, async () => {
      await this.db.query(`UPDATE leads SET status = $3, updated_at = NOW() WHERE id = $1 AND tenant_id = $2`, [
        platformLeadId,
        platform,
        sold ? 'SOLD' : 'STORNO',
      ]);
      await this.event(platform, platformLeadId, sold ? 'HANSE_SOLD' : 'HANSE_NO_INTEREST', { note: note || null, by: opts.actor?.email || null });
    });
    if (source?.tenantId && source?.leadId) {
      await runAsTenant(source.tenantId, () =>
        this.applyDecision(source.tenantId, source.leadId, sold ? 'SOLD' : 'STORNO', sold ? null : note || 'Kein Interesse', opts.actor),
      );
    }
    return { outcome, company: source?.company || null };
  }

  /**
   * Sets the status the company sees and keeps the commission in step: a confirmed sale books the
   * commission of the lead's mode; any other decision removes a commission that was not paid yet.
   */
  async applyDecision(tenantId: string, leadId: string, decision: string, reason: string | null, actor?: { email?: string }) {
    const labels: Record<string, [string, string]> = {
      CONFIRMED: ['CONFIRMED', 'Bestätigt'],
      SOLD: ['SOLD', 'Verkauft'],
      STORNO: ['STORNO', 'Storno'],
      RETURNED: ['RETURNED', 'Rückfrage'],
    };
    const [status, label] = labels[decision] || labels.CONFIRMED;
    const review = { decision, label, reason: reason || null, at: new Date().toISOString(), by: actor?.email || null };
    await this.db.query(
      `UPDATE leads SET status = $3, extra_data = COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('platformReview', $4::jsonb), updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [leadId, tenantId, status, JSON.stringify(review)],
    );
    await this.event(tenantId, leadId, 'PLATFORM_REVIEW', review);
    await this.syncCommission(tenantId, leadId, decision === 'SOLD');
  }

  /** Books or removes the commission of a company's Hanse lead (paid commissions are never touched). */
  async syncCommission(tenantId: string, leadId: string, sold: boolean) {
    const r = await this.db.query(`SELECT project_id, extra_data FROM leads WHERE id = $1 AND tenant_id = $2`, [leadId, tenantId]);
    const row = r.rows[0];
    if (!row || row.project_id !== HANSE_PROJECT_ID || isPlatformTenant(tenantId)) return;
    const h = row.extra_data?.hanse || {};
    if (h.commission?.status === 'AUSGEZAHLT') return;
    if (sold) {
      const mode: HanseMode = h.mode === 'HANDOVER' || h.platformLeadId ? 'HANDOVER' : 'SELF';
      const commission = { amount: hanseCommission(mode), mode, status: 'OFFEN', bookedAt: new Date().toISOString() };
      await this.mergeHanse(tenantId, leadId, { mode, commission });
      await this.event(tenantId, leadId, 'HANSE_COMMISSION', commission);
    } else if (h.commission) {
      await this.db.query(
        `UPDATE leads SET extra_data = jsonb_set(extra_data, '{hanse}', (extra_data->'hanse') - 'commission') WHERE id = $1 AND tenant_id = $2`,
        [leadId, tenantId],
      );
    }
  }

  /** The company's own commissions. */
  async companyCommissions(tenantId: string) {
    if (!isDatabaseConfigured()) return { items: [], open: 0, paid: 0, count: 0 };
    const r = await this.db.query(
      `SELECT l.id, l.first_name, l.last_name, l.extra_data->'hanse' AS hanse
         FROM leads l WHERE l.tenant_id = $1 AND l.project_id = $2 AND l.extra_data->'hanse' ? 'commission'
        ORDER BY l.updated_at DESC`,
      [tenantId, HANSE_PROJECT_ID],
    );
    const items = r.rows.map((x: any) => ({
      leadId: x.id,
      name: [x.first_name, x.last_name].filter(Boolean).join(' '),
      amount: Number(x.hanse?.commission?.amount) || 0,
      mode: x.hanse?.commission?.mode,
      status: x.hanse?.commission?.status,
      bookedAt: x.hanse?.commission?.bookedAt,
      paidAt: x.hanse?.commission?.paidAt || null,
    }));
    const sum = (s: string) => items.filter((i) => i.status === s).reduce((a, i) => a + i.amount, 0);
    return { items, open: sum('OFFEN'), paid: sum('AUSGEZAHLT'), count: items.length };
  }

  /** Commissions owed to each company (platform operator). */
  async platformCommissions() {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT t.id, t.name,
                COUNT(l.id) FILTER (WHERE l.extra_data->'hanse'->'commission'->>'status' = 'OFFEN')::int AS open_count,
                COALESCE(SUM((l.extra_data->'hanse'->'commission'->>'amount')::numeric) FILTER (WHERE l.extra_data->'hanse'->'commission'->>'status' = 'OFFEN'), 0)::float AS open_eur,
                COALESCE(SUM((l.extra_data->'hanse'->'commission'->>'amount')::numeric) FILTER (WHERE l.extra_data->'hanse'->'commission'->>'status' = 'AUSGEZAHLT'), 0)::float AS paid_eur,
                COUNT(l.id) FILTER (WHERE l.extra_data->'hanse'->>'mode' = 'HANDOVER')::int AS handed_over,
                COUNT(l.id) FILTER (WHERE l.extra_data->'hanse'->>'mode' = 'SELF')::int AS self_calling
           FROM tenants t LEFT JOIN leads l ON l.tenant_id = t.id AND l.project_id = $1
          WHERE t.is_platform_customer = true
          GROUP BY t.id, t.name ORDER BY t.name`,
        [HANSE_PROJECT_ID],
      ),
    );
    return r.rows;
  }

  /** Marks all open commissions of a company as paid out. */
  async payout(tenantId: string, actor?: { email?: string }) {
    if (!/^[0-9a-f-]{36}$/i.test(tenantId || '')) throw new NotFoundException('Firma nicht gefunden.');
    return runAsTenant(tenantId, async () => {
      const t = await this.db.query(`SELECT is_platform_customer FROM tenants WHERE id = $1`, [tenantId]);
      if (!t.rows[0]?.is_platform_customer) throw new ForbiddenException('Keine Firma der Plattform.');
      const paidAt = new Date().toISOString();
      const r = await this.db.query(
        `UPDATE leads
            SET extra_data = jsonb_set(extra_data, '{hanse,commission}',
                  (extra_data->'hanse'->'commission') || jsonb_build_object('status', 'AUSGEZAHLT', 'paidAt', $3::text, 'paidBy', $4::text))
          WHERE tenant_id = $1 AND project_id = $2 AND extra_data->'hanse'->'commission'->>'status' = 'OFFEN'
          RETURNING (extra_data->'hanse'->'commission'->>'amount')::numeric AS amount`,
        [tenantId, HANSE_PROJECT_ID, paidAt, actor?.email || ''],
      );
      return { paid: r.rowCount || 0, amountEur: r.rows.reduce((a: number, x: any) => a + Number(x.amount), 0), paidAt };
    });
  }
}
