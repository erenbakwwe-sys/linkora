import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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

/** Details of a filter sale (for the revenue report). */
export interface HanseSaleInput {
  modelId?: string;
  priceGross?: number | string;
  payment?: 'EINMAL' | 'RATEN';
  installments?: number | string;
}

export const PAYMENT_LABEL: Record<string, string> = { EINMAL: 'Einmalzahlung', RATEN: 'Ratenzahlung' };

/**
 * Steps of a filter sale on the phone: water analysis → result → offer → instalment purchase
 * (Klarna) → sale → 14-day cancellation period. Stored in extra_data.hanse.stage / .stages.
 */
export const HANSE_STAGES: Record<string, string> = {
  ANALYSE_VEREINBART: 'Wasseranalyse vereinbart',
  ERGEBNIS_DA: 'Ergebnis liegt vor',
  ANGEBOT: 'Angebot gemacht',
  KLARNA_BEANTRAGT: 'Ratenkauf (Klarna) beantragt',
  KLARNA_ABGELEHNT: 'Ratenkauf abgelehnt',
  VERKAUFT: 'Verkauft',
  WIDERRUF: 'Widerrufen',
  KEIN_INTERESSE: 'Kein Interesse',
};
/** Stages a user sets by hand (sale, cancellation and "no interest" have their own actions). */
export const MANUAL_STAGES = ['ANALYSE_VEREINBART', 'ERGEBNIS_DA', 'ANGEBOT', 'KLARNA_BEANTRAGT', 'KLARNA_ABGELEHNT'];
const FINAL_STAGES = ['VERKAUFT', 'WIDERRUF', 'KEIN_INTERESSE'];
/** Text of the callback a stage schedules. */
const STAGE_CALLBACK: Record<string, string> = {
  ANALYSE_VEREINBART: 'Ergebnis der Wasseranalyse erfragen',
  ERGEBNIS_DA: 'Filterangebot nach Wasseranalyse',
  ANGEBOT: 'Kunde überlegt – erneut anrufen',
  KLARNA_BEANTRAGT: 'Entscheidung zum Ratenkauf nachfragen',
  KLARNA_ABGELEHNT: 'Ratenkauf abgelehnt – andere Zahlungsart besprechen',
};
/** Statutory cancellation period for distance sales (days). */
export const WIDERRUF_DAYS = 14;
const DAY = 86400000;

/** End of the cancellation period of a sold lead, or null. */
export function widerrufEnds(h: any): Date | null {
  const at = h?.sale?.soldAt || h?.saleReported?.at || h?.commission?.bookedAt;
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? new Date(t + WIDERRUF_DAYS * DAY) : null;
}

/** Funnel order: a later step implies the earlier ones. */
const FUNNEL = ['ANALYSE_VEREINBART', 'ERGEBNIS_DA', 'ANGEBOT', 'VERKAUFT'];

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

  // ------------------------------------------------------------------ sales steps

  /** Appends a step to the lead's history (kept short). */
  private async pushStage(tenantId: string, leadId: string, stage: string, extra: Record<string, any> = {}, actor?: { email?: string }, note?: string) {
    const r = await this.db.query(`SELECT extra_data->'hanse'->'stages' AS stages FROM leads WHERE id = $1 AND tenant_id = $2`, [leadId, tenantId]);
    const stages = Array.isArray(r.rows[0]?.stages) ? r.rows[0].stages : [];
    stages.push({ stage, at: new Date().toISOString(), by: actor?.email || null, ...(note ? { note } : {}) });
    await this.mergeHanse(tenantId, leadId, { ...extra, stage, stages: stages.slice(-50) });
  }

  private async scheduleCallback(tenantId: string, leadId: string, days: number, text: string, actor?: { id?: string }) {
    const at = new Date(Date.now() + days * DAY);
    at.setUTCHours(9, 0, 0, 0); // 10:00 Berlin (winter)
    await this.db.query(
      `INSERT INTO callbacks (id, tenant_id, lead_id, assigned_user_id, scheduled_at, timezone, notes, status)
       VALUES ($1, $2, $3, $4, $5, 'Europe/Berlin', $6, 'PENDING')`,
      [randomUUID(), tenantId, leadId, actor?.id && /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null, at.toISOString(), `Hanse Wasserfilter: ${text}`],
    );
    return at;
  }

  /** Only Calendra (own leads) and companies that call themselves work the sales steps. */
  private assertCanWork(tenantId: string, lead: any) {
    if (isPlatformTenant(tenantId)) return;
    const h = lead.extra_data?.hanse || {};
    if (h.mode !== 'SELF') throw new BadRequestException('Die Verkaufsschritte erfassen Sie, wenn Sie selbst nachtelefonieren.');
  }

  /** Records a sales step; optionally schedules the next call in N days. */
  async setStage(tenantId: string, leadId: string, stage: string, opts: { note?: string; followUpDays?: number; actor?: { id?: string; email?: string } } = {}) {
    if (!MANUAL_STAGES.includes(stage)) throw new BadRequestException('Unbekannter Verkaufsschritt.');
    const lead = await this.loadLead(tenantId, leadId);
    this.assertCanWork(tenantId, lead);
    const h = lead.extra_data?.hanse || {};
    if (FINAL_STAGES.includes(h.stage) || lead.status === 'SOLD' || h.saleReported) {
      throw new BadRequestException('Für diesen Lead ist der Verkaufsweg bereits abgeschlossen.');
    }
    const note = String(opts.note || '').trim().slice(0, 500) || undefined;
    let followUpAt: string | null = null;
    const days = Number(opts.followUpDays);
    if (Number.isFinite(days) && days > 0) {
      const at = await this.scheduleCallback(tenantId, leadId, Math.min(Math.round(days), 30), STAGE_CALLBACK[stage] + (note ? ` – ${note}` : ''), opts.actor);
      followUpAt = at.toISOString();
    }
    const extra: Record<string, any> = followUpAt ? { followUpAt } : {};
    if (stage === 'ERGEBNIS_DA') extra.analysisDoneAt = new Date().toISOString();
    await this.pushStage(tenantId, leadId, stage, extra, opts.actor, note);
    await this.event(tenantId, leadId, 'HANSE_STAGE', { stage, note: note || null, followUpAt, by: opts.actor?.email || null });
    return { stage, label: HANSE_STAGES[stage], followUpAt };
  }

  /**
   * The customer cancelled within the cancellation period: the lead becomes Storno and an unpaid
   * commission is removed. A commission that was already paid out is flagged for offsetting.
   */
  async recordWiderruf(tenantId: string, leadId: string, note: string, actor?: { id?: string; email?: string }) {
    const lead = await this.loadLead(tenantId, leadId);
    this.assertCanWork(tenantId, lead);
    const h = lead.extra_data?.hanse || {};
    if (h.stage === 'WIDERRUF') throw new BadRequestException('Der Widerruf ist bereits erfasst.');
    if (lead.status !== 'SOLD' && !h.saleReported && !h.sale) throw new BadRequestException('Ein Widerruf ist nur nach einem Verkauf möglich.');
    const reason = String(note || '').trim().slice(0, 500) || 'Widerruf durch den Kunden';
    const widerruf: Record<string, any> = { at: new Date().toISOString(), note: reason, by: actor?.email || null };
    if (h.commission?.status === 'AUSGEZAHLT') widerruf.commissionAlreadyPaid = true;
    await this.db.query(`UPDATE leads SET status = 'STORNO', updated_at = NOW() WHERE id = $1 AND tenant_id = $2`, [leadId, tenantId]);
    await this.pushStage(tenantId, leadId, 'WIDERRUF', { widerruf }, actor, reason);
    await this.event(tenantId, leadId, 'HANSE_WIDERRUF', widerruf);
    if (!isPlatformTenant(tenantId)) {
      await this.syncCommission(tenantId, leadId, false);
      return { stage: 'WIDERRUF', commissionAlreadyPaid: !!widerruf.commissionAlreadyPaid };
    }
    // a handed-over lead: the company's lead follows (Storno, commission removed unless paid)
    const source = lead.extra_data?.hanseSource;
    let paid = false;
    if (source?.tenantId && source?.leadId) {
      await runAsTenant(source.tenantId, async () => {
        const r = await this.db.query(`SELECT extra_data->'hanse' AS h FROM leads WHERE id = $1 AND tenant_id = $2`, [source.leadId, source.tenantId]);
        const sh = r.rows[0]?.h || {};
        paid = sh.commission?.status === 'AUSGEZAHLT';
        await this.applyDecision(source.tenantId, source.leadId, 'STORNO', `Widerruf: ${reason}`, actor);
        await this.pushStage(source.tenantId, source.leadId, 'WIDERRUF', { widerruf: { ...widerruf, commissionAlreadyPaid: paid || undefined } }, actor, reason);
      });
    }
    return { stage: 'WIDERRUF', company: source?.company || null, commissionAlreadyPaid: paid };
  }

  /**
   * Conversion of the sales steps for leads created in the last N days. Companies see their own
   * self-called leads; Calendra sees its own leads and those of all companies calling themselves.
   */
  async funnel(tenantId: string, days = 90) {
    const span = Math.min(Math.max(Math.round(Number(days) || 90), 7), 730);
    const empty = { days: span, steps: [], total: 0, klarna: { requested: 0, declined: 0 }, sold: 0, widerruf: 0, inPeriod: 0, kept: 0, noInterest: 0, open: 0, bySource: [], handedOver: null };
    if (!isDatabaseConfigured()) return empty;
    const platform = isPlatformTenant(tenantId);
    const pid = getPlatformTenantId();
    const rows = (
      platform
        ? await runAsSystem(() =>
            this.db.query(
              `SELECT l.id, l.tenant_id, l.status, tn.name AS company, l.extra_data->'hanse' AS h, l.extra_data->'hanseSource'->>'company' AS src
                 FROM leads l JOIN tenants tn ON tn.id = l.tenant_id
                WHERE l.project_id = $1 AND l.created_at >= NOW() - make_interval(days => $3::int)
                  AND (l.tenant_id = $2 OR (tn.is_platform_customer AND l.extra_data->'hanse'->>'mode' = 'SELF'))`,
              [HANSE_PROJECT_ID, pid, span],
            ),
          )
        : await this.db.query(
            `SELECT l.id, l.tenant_id, l.status, NULL AS company, l.extra_data->'hanse' AS h, NULL AS src
               FROM leads l WHERE l.tenant_id = $1 AND l.project_id = $2 AND l.created_at >= NOW() - make_interval(days => $3::int)`,
            [tenantId, HANSE_PROJECT_ID, span],
          )
    ).rows;
    const now = Date.now();
    const work = platform ? rows : rows.filter((r: any) => r.h?.mode === 'SELF');
    const summarize = (list: any[]) => {
      const reached = FUNNEL.map(() => 0);
      let requested = 0, declined = 0, widerruf = 0, inPeriod = 0, noInterest = 0;
      for (const r of list) {
        const h = r.h || {};
        const seen = new Set<string>((Array.isArray(h.stages) ? h.stages : []).map((x: any) => x.stage));
        if (h.appointment) seen.add('ANALYSE_VEREINBART');
        if (h.analysisDoneAt) seen.add('ERGEBNIS_DA');
        if (seen.has('KLARNA_BEANTRAGT') || seen.has('KLARNA_ABGELEHNT')) seen.add('ANGEBOT'); // instalments follow an offer
        const sold = r.status === 'SOLD' || !!h.commission || seen.has('VERKAUFT') || seen.has('WIDERRUF');
        if (sold) seen.add('VERKAUFT');
        let max = -1;
        FUNNEL.forEach((st, i) => { if (seen.has(st)) max = i; });
        for (let i = 0; i <= max; i++) reached[i] += 1;
        if (seen.has('KLARNA_BEANTRAGT') || seen.has('KLARNA_ABGELEHNT') || h.sale?.payment === 'RATEN') requested += 1;
        if (seen.has('KLARNA_ABGELEHNT')) declined += 1;
        if (seen.has('WIDERRUF')) widerruf += 1;
        else if (sold) { const end = widerrufEnds(h); if (end && end.getTime() > now) inPeriod += 1; }
        if (!sold && (h.stage === 'KEIN_INTERESSE' || r.status === 'STORNO')) noInterest += 1;
      }
      const total = list.length;
      const steps = [{ key: 'LEADS', label: 'Leads', count: total, rate: null as number | null }].concat(
        FUNNEL.map((st, i) => {
          const prev = i === 0 ? total : reached[i - 1];
          return { key: st, label: HANSE_STAGES[st], count: reached[i], rate: prev ? Math.round((reached[i] / prev) * 1000) / 10 : null };
        }),
      );
      const sold = reached[FUNNEL.length - 1];
      return { total, steps, klarna: { requested, declined }, sold, widerruf, inPeriod, kept: sold - widerruf - inPeriod, noInterest, open: total - sold - noInterest };
    };
    const result: any = { days: span, ...summarize(work) };
    if (platform) {
      const groups = new Map<string, any[]>();
      for (const r of work) {
        const k = r.tenant_id === pid ? (r.src ? `${r.src} (übergeben)` : 'Calendra direkt') : `${r.company} (selbst)`;
        groups.set(k, [...(groups.get(k) || []), r]);
      }
      result.bySource = Array.from(groups.entries())
        .map(([source, list]) => { const x = summarize(list); return { source, total: x.total, sold: x.sold, widerruf: x.widerruf, kept: x.kept }; })
        .sort((a, b) => b.sold - a.sold);
    } else {
      const handed = rows.filter((r: any) => r.h?.mode === 'HANDOVER');
      result.bySource = [];
      result.handedOver = { count: handed.length, sold: handed.filter((r: any) => r.status === 'SOLD').length };
    }
    return result;
  }

  // ------------------------------------------------------------------ filter models & sales

  async filterModels(all = false) {
    if (!isDatabaseConfigured()) return [];
    const platform = getPlatformTenantId();
    const r = await runAsTenant(platform, () =>
      this.db.query(`SELECT * FROM hanse_filter_models WHERE tenant_id = $1 ${all ? '' : 'AND is_active'} ORDER BY name`, [platform]),
    );
    return r.rows.map((m: any) => ({ id: m.id, name: m.name, listPrice: m.list_price === null ? null : Number(m.list_price), isActive: !!m.is_active }));
  }

  async saveFilterModel(id: string | null, input: { name?: string; listPrice?: number | string | null; isActive?: boolean }) {
    const platform = getPlatformTenantId();
    const name = input?.name !== undefined ? String(input.name).trim().slice(0, 120) : undefined;
    if (!id && (!name || name.length < 2)) throw new BadRequestException('Name des Filtermodells fehlt.');
    if (name !== undefined && name.length < 2) throw new BadRequestException('Name des Filtermodells fehlt.');
    let price: number | null | undefined;
    if (input?.listPrice !== undefined) {
      price = input.listPrice === null || input.listPrice === '' ? null : Math.round(Number(input.listPrice) * 100) / 100;
      if (price !== null && (!Number.isFinite(price) || price < 0)) throw new BadRequestException('Ungültiger Listenpreis.');
    }
    const r = await runAsTenant(platform, () =>
      id
        ? this.db.query(
            `UPDATE hanse_filter_models
                SET name = COALESCE($3, name),
                    list_price = CASE WHEN $4::boolean THEN $5::numeric ELSE list_price END,
                    is_active = COALESCE($6, is_active)
              WHERE id = $1 AND tenant_id = $2 RETURNING *`,
            [id, platform, name ?? null, price !== undefined, price ?? null, input?.isActive ?? null],
          )
        : this.db.query(`INSERT INTO hanse_filter_models (tenant_id, name, list_price) VALUES ($1, $2, $3) RETURNING *`, [
            platform,
            name,
            price ?? null,
          ]),
    );
    if (!r.rows[0]) throw new NotFoundException('Filtermodell nicht gefunden.');
    const m = r.rows[0];
    return { id: m.id, name: m.name, listPrice: m.list_price === null ? null : Number(m.list_price), isActive: !!m.is_active };
  }

  /** Validates sale details: model of the list, price, one-off payment or instalments. */
  async cleanSale(input?: HanseSaleInput | null, required = true) {
    if (!input || (!input.modelId && input.priceGross === undefined)) {
      if (required) throw new BadRequestException('Bitte Filtermodell und Preis angeben.');
      return null;
    }
    if (!/^[0-9a-f-]{36}$/i.test(String(input.modelId || ''))) throw new BadRequestException('Bitte ein Filtermodell wählen.');
    const models = await this.filterModels(true);
    const model = models.find((m) => m.id === input.modelId);
    if (!model) throw new BadRequestException('Filtermodell nicht gefunden.');
    const price = Math.round(Number(String(input.priceGross ?? '').replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0 || price > 100000) throw new BadRequestException('Bitte den Verkaufspreis (brutto) angeben.');
    const payment = input.payment === 'RATEN' ? 'RATEN' : 'EINMAL';
    const installments = payment === 'RATEN' ? Math.round(Number(input.installments)) : 1;
    if (payment === 'RATEN' && (!Number.isFinite(installments) || installments < 2 || installments > 120)) {
      throw new BadRequestException('Anzahl der Raten: 2 bis 120.');
    }
    return { modelId: model.id, model: model.name, priceGross: price, payment, installments, soldAt: new Date().toISOString() };
  }

  /**
   * Filter sales: Calendra's own (incl. handed-over leads) and those of companies calling
   * themselves – per month, per model and per source.
   */
  async revenueReport(from?: string, to?: string) {
    if (!isDatabaseConfigured()) return { totals: { count: 0, revenue: 0, avg: 0 }, byMonth: [], byModel: [], bySource: [], sales: [], withoutDetails: 0 };
    const platform = getPlatformTenantId();
    const f = /^\d{4}-\d{2}-\d{2}$/.test(from || '') ? from : null;
    const t = /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? to : null;
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT l.id, l.tenant_id, l.first_name, l.last_name, l.updated_at, tn.name AS company,
                l.extra_data->'hanse'->'sale' AS sale, l.extra_data->'hanseSource'->>'company' AS source_company
           FROM leads l JOIN tenants tn ON tn.id = l.tenant_id
          WHERE l.project_id = $1 AND l.status = 'SOLD'
            AND (l.tenant_id = $2 OR (tn.is_platform_customer AND l.extra_data->'hanse'->>'mode' = 'SELF'))
            AND ($3::date IS NULL OR COALESCE((l.extra_data->'hanse'->'sale'->>'soldAt')::timestamptz, l.updated_at) >= $3::date)
            AND ($4::date IS NULL OR COALESCE((l.extra_data->'hanse'->'sale'->>'soldAt')::timestamptz, l.updated_at) < ($4::date + 1))
          ORDER BY COALESCE((l.extra_data->'hanse'->'sale'->>'soldAt')::timestamptz, l.updated_at) DESC`,
        [HANSE_PROJECT_ID, platform, f, t],
      ),
    );
    const sales = r.rows.map((x: any) => {
      const own = x.tenant_id === platform;
      return {
        leadId: x.id,
        customer: [x.first_name, x.last_name].filter(Boolean).join(' '),
        source: own ? (x.source_company ? `${x.source_company} (übergeben)` : 'Calendra direkt') : `${x.company} (selbst)`,
        model: x.sale?.model || null,
        priceGross: x.sale ? Number(x.sale.priceGross) || 0 : null,
        payment: x.sale?.payment || null,
        installments: x.sale?.installments || null,
        soldAt: x.sale?.soldAt || new Date(x.updated_at).toISOString(),
      };
    });
    const withDetails = sales.filter((s) => s.priceGross !== null);
    const group = (key: (s: any) => string) => {
      const m = new Map<string, { key: string; count: number; revenue: number }>();
      for (const s of withDetails) {
        const k = key(s);
        const g = m.get(k) || { key: k, count: 0, revenue: 0 };
        g.count += 1;
        g.revenue = Math.round((g.revenue + (s.priceGross || 0)) * 100) / 100;
        m.set(k, g);
      }
      return Array.from(m.values()).map((g) => ({ ...g, avg: g.count ? Math.round((g.revenue / g.count) * 100) / 100 : 0 }));
    };
    const revenue = Math.round(withDetails.reduce((a, s) => a + (s.priceGross || 0), 0) * 100) / 100;
    return {
      totals: { count: sales.length, revenue, avg: withDetails.length ? Math.round((revenue / withDetails.length) * 100) / 100 : 0 },
      withoutDetails: sales.length - withDetails.length,
      byMonth: group((s) => s.soldAt.slice(0, 7)).sort((a, b) => b.key.localeCompare(a.key)),
      byModel: group((s) => s.model || '–').sort((a, b) => b.revenue - a.revenue),
      byPayment: group((s) => PAYMENT_LABEL[s.payment] || '–'),
      bySource: group((s) => s.source).sort((a, b) => b.revenue - a.revenue),
      sales,
    };
  }

  /** SELF mode: the company reports a sale; Calendra confirms it (status Verkauft → commission). */
  async reportSale(tenantId: string, leadId: string, note: string, actor?: { id?: string; email?: string }, saleInput?: HanseSaleInput) {
    const lead = await this.loadLead(tenantId, leadId);
    const h = lead.extra_data?.hanse || {};
    if (h.mode !== 'SELF') throw new BadRequestException('Verkäufe meldet nur, wer selbst nachtelefoniert.');
    if (h.commission) throw new BadRequestException('Der Verkauf ist bereits bestätigt.');
    const sale = await this.cleanSale(saleInput, true);
    const report = { at: new Date().toISOString(), note: String(note || '').trim().slice(0, 500) || null, by: actor?.email || null, sale };
    // back into Calendra's "Zu prüfen" list
    await this.db.query(
      `UPDATE leads
          SET extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb) - 'platformReview', '{hanse}',
                                     COALESCE(extra_data->'hanse', '{}'::jsonb) || jsonb_build_object('saleReported', $3::jsonb, 'sale', $4::jsonb)),
              status = 'QC_PENDING', updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2`,
      [leadId, tenantId, JSON.stringify(report), JSON.stringify(sale)],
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
    opts: { note?: string; followUpDays?: number; actor?: { id?: string; email?: string }; sale?: HanseSaleInput } = {},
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
        await this.pushStage(platform, platformLeadId, 'ERGEBNIS_DA', { analysisDoneAt: new Date().toISOString(), followUpAt: at.toISOString() }, opts.actor, note || undefined);
        await this.event(platform, platformLeadId, 'HANSE_ANALYSIS_DONE', { followUpAt: at.toISOString(), note: note || null });
      });
      return { outcome, followUpAt: at.toISOString() };
    }
    if (outcome !== 'SOLD' && outcome !== 'NO_INTEREST') throw new BadRequestException('Unbekanntes Ergebnis.');
    const sold = outcome === 'SOLD';
    const sale = sold ? await this.cleanSale(opts.sale, true) : null;
    await runAsTenant(platform, async () => {
      if (sale) await this.mergeHanse(platform, platformLeadId, { sale });
      await this.pushStage(platform, platformLeadId, sold ? 'VERKAUFT' : 'KEIN_INTERESSE', {}, opts.actor, note || undefined);
      await this.db.query(`UPDATE leads SET status = $3, updated_at = NOW() WHERE id = $1 AND tenant_id = $2`, [
        platformLeadId,
        platform,
        sold ? 'SOLD' : 'STORNO',
      ]);
      await this.event(platform, platformLeadId, sold ? 'HANSE_SOLD' : 'HANSE_NO_INTEREST', { note: note || null, sale, by: opts.actor?.email || null });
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
    if (decision === 'SOLD') await this.markSold(tenantId, leadId, actor);
  }

  /** Puts a confirmed sale into the lead's sales steps (once). */
  async markSold(tenantId: string, leadId: string, actor?: { email?: string }) {
    const r = await this.db.query(`SELECT project_id, extra_data->'hanse'->>'stage' AS stage FROM leads WHERE id = $1 AND tenant_id = $2`, [leadId, tenantId]);
    if (r.rows[0]?.project_id !== HANSE_PROJECT_ID || r.rows[0]?.stage === 'VERKAUFT') return;
    await this.pushStage(tenantId, leadId, 'VERKAUFT', {}, actor);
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
      // payable once the customer's cancellation period has ended
      payableFrom: widerrufEnds(x.hanse)?.toISOString() || null,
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
                COALESCE(SUM((l.extra_data->'hanse'->'commission'->>'amount')::numeric) FILTER (
                  WHERE l.extra_data->'hanse'->'commission'->>'status' = 'OFFEN'
                    AND COALESCE((l.extra_data->'hanse'->'sale'->>'soldAt')::timestamptz, (l.extra_data->'hanse'->'commission'->>'bookedAt')::timestamptz)
                        <= NOW() - make_interval(days => ${WIDERRUF_DAYS})), 0)::float AS due_eur,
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
}
