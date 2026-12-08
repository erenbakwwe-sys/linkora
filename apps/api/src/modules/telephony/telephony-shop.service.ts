import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { getPlatformTenantId, isPlatformTenant } from '../../common/security/secrets.js';
import { availableFunds, bookWallet, destinationType } from '../../common/services/wallet.js';
import { TenantIntegrationsService } from '../integrations/tenant-integrations.service.js';
import { TelnyxClient, unwrap } from './telnyx.client.js';
import { renderLocalDeclaration } from './local-declaration.js';

const UUID = /^[0-9a-f-]{36}$/i;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export type NumberType = 'local' | 'national' | 'mobile';
export const NUMBER_TYPES: NumberType[] = ['local', 'national', 'mobile'];

/** Prices of the platform operator (sale prices for the companies, purchase prices for the margin). */
export interface TelephonySettings {
  numberMonthlyEur: number | null;
  numberSetupEur: number;
  numberTypes: NumberType[];
  minuteSell: { landline: number | null; mobile: number | null };
  minuteCost: { landline: number | null; mobile: number | null };
  /** Telnyx bills in USD: EUR per USD for the margin report */
  eurPerUsd: number | null;
  /** SIP accesses are switched off when balance + credit falls below this (EUR) */
  blockBelowEur: number;
  /** Carrier profile for outbound calls (Germany only), created on first use */
  outboundProfileId: string | null;
}

export const DEFAULT_SETTINGS: TelephonySettings = {
  numberMonthlyEur: null,
  numberSetupEur: 0,
  numberTypes: ['local'],
  minuteSell: { landline: null, mobile: null },
  minuteCost: { landline: null, mobile: null },
  eurPerUsd: null,
  blockBelowEur: 0,
  outboundProfileId: null,
};

const money = (v: any, max = 1000): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(`Ungültiger Betrag: ${v}`);
  return r4(n);
};

export function cleanSettings(input: any, current: TelephonySettings = DEFAULT_SETTINGS): TelephonySettings {
  const s: TelephonySettings = JSON.parse(JSON.stringify(current));
  if (input?.numberMonthlyEur !== undefined) s.numberMonthlyEur = money(input.numberMonthlyEur);
  if (input?.numberSetupEur !== undefined) s.numberSetupEur = money(input.numberSetupEur) ?? 0;
  if (Array.isArray(input?.numberTypes)) {
    s.numberTypes = NUMBER_TYPES.filter((t) => input.numberTypes.includes(t));
    if (!s.numberTypes.length) throw new BadRequestException('Mindestens eine Nummernart.');
  }
  for (const k of ['landline', 'mobile'] as const) {
    if (input?.minuteSell?.[k] !== undefined) s.minuteSell[k] = money(input.minuteSell[k], 5);
    if (input?.minuteCost?.[k] !== undefined) s.minuteCost[k] = money(input.minuteCost[k], 5);
  }
  if (input?.eurPerUsd !== undefined) s.eurPerUsd = money(input.eurPerUsd, 10);
  if (input?.blockBelowEur !== undefined) {
    const n = Number(String(input.blockBelowEur).replace(',', '.'));
    if (!Number.isFinite(n) || n < -10000 || n > 10000) throw new BadRequestException('Ungültige Sperrgrenze.');
    s.blockBelowEur = r4(n);
  }
  if (input?.outboundProfileId !== undefined) s.outboundProfileId = input.outboundProfileId ? String(input.outboundProfileId).slice(0, 80) : null;
  return s;
}

/** Kind of a regulator requirement, recognised from the carrier's wording (shown in our own words). */
export type RequirementKind = 'contact' | 'proof_of_address' | 'identity' | 'local_form' | 'local_address' | 'company_number' | 'other';

export function requirementKind(name: string, type: string): RequirementKind {
  const n = String(name || '').toLowerCase();
  if (type === 'address') return 'local_address';
  if (/registration form|bnetza|bundesnetzagentur/.test(n)) return 'local_form';
  if (/proof of address|address proof|utility|bank statement/.test(n)) return 'proof_of_address';
  if (/passport|government-issued|identity|id copy|registration certificate|certificate of incorporation/.test(n)) return 'identity';
  if (/registration number|handelsregister|company number|vat/.test(n)) return 'company_number';
  if (/contact/.test(n)) return 'contact';
  return 'other';
}

export const KIND_LABEL_DE: Record<RequirementKind, string> = {
  contact: 'Kontaktdaten',
  proof_of_address: 'Adressnachweis',
  identity: 'Handelsregisterauszug bzw. Ausweis',
  local_form: 'Erklärung zum Ortsbezug',
  local_address: 'Anschrift im Ortsnetz',
  company_number: 'Handelsregisternummer',
  other: 'Weitere Angabe',
};

/** Customer's data for the regulator (kept to fill the next order in). */
export interface HolderInput {
  [requirementTypeId: string]: string | { filename: string; base64: string } | Record<string, string>;
}

/** Phone numbers bought from Telnyx and sold to the companies; per-minute prices; margin. */
@Injectable()
export class TelephonyShopService {
  private readonly logger = new Logger(TelephonyShopService.name);
  private static lastBillingRun = 0;

  constructor(
    private readonly db: DatabaseService,
    private readonly integrations: TenantIntegrationsService,
  ) {}

  // ---------------------------------------------------------------- settings & prices

  async settings(): Promise<TelephonySettings> {
    if (!isDatabaseConfigured()) return DEFAULT_SETTINGS;
    const r = await runAsSystem(() => this.db.query(`SELECT value FROM platform_settings WHERE key = 'telephony'`));
    return { ...DEFAULT_SETTINGS, ...(r.rows[0]?.value || {}) };
  }

  async saveSettings(input: any, actor?: { email?: string }) {
    const next = cleanSettings(input, await this.settings());
    await runAsSystem(() =>
      this.db.query(
        `INSERT INTO platform_settings (key, value, updated_at, updated_by) VALUES ('telephony', $1::jsonb, NOW(), $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
        [JSON.stringify(next), actor?.email || null],
      ),
    );
    return next;
  }

  /** What a company pays: own prices set by the platform, otherwise the platform defaults. */
  async pricesFor(tenantId: string) {
    const s = await this.settings();
    const r = await runAsSystem(() =>
      this.db.query(`SELECT minute_rate_eur, minute_rate_landline_eur, minute_rate_mobile_eur, number_monthly_eur FROM tenants WHERE id = $1`, [tenantId]),
    );
    const t = r.rows[0] || {};
    // own price of the company → platform price → the company's old flat rate
    const landline =
      t.minute_rate_landline_eur !== null && t.minute_rate_landline_eur !== undefined
        ? Number(t.minute_rate_landline_eur)
        : s.minuteSell.landline ?? Number(t.minute_rate_eur ?? 0);
    const mobile =
      t.minute_rate_mobile_eur !== null && t.minute_rate_mobile_eur !== undefined ? Number(t.minute_rate_mobile_eur) : s.minuteSell.mobile ?? landline;
    return {
      numberMonthlyEur: t.number_monthly_eur !== null && t.number_monthly_eur !== undefined ? Number(t.number_monthly_eur) : s.numberMonthlyEur,
      numberSetupEur: s.numberSetupEur,
      numberTypes: s.numberTypes,
      minute: { landline, mobile },
    };
  }

  /** Platform: own prices for one company (null = platform default). */
  async setCompanyRates(tenantId: string, input: { minuteLandline?: any; minuteMobile?: any; numberMonthly?: any }) {
    if (!UUID.test(tenantId || '')) throw new NotFoundException('Firma nicht gefunden.');
    const sets: string[] = [];
    const vals: any[] = [tenantId];
    const add = (col: string, v: any, max: number) => {
      if (v === undefined) return;
      vals.push(money(v, max));
      sets.push(`${col} = $${vals.length}`);
    };
    add('minute_rate_landline_eur', input.minuteLandline, 5);
    add('minute_rate_mobile_eur', input.minuteMobile, 5);
    add('number_monthly_eur', input.numberMonthly, 1000);
    if (!sets.length) throw new BadRequestException('Keine Änderungen.');
    await runAsSystem(() => this.db.query(`UPDATE tenants SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals));
    return this.pricesFor(tenantId);
  }

  /** Carrier connection of the company's SIP access, if it has one. */
  private async companyConnection(tenantId: string): Promise<string | null> {
    const r = await runAsSystem(() => this.db.query(`SELECT provider_connection_id FROM sip_accounts WHERE tenant_id = $1`, [tenantId])).catch(() => null);
    return r?.rows[0]?.provider_connection_id || null;
  }

  async client(): Promise<TelnyxClient> {
    // the platform's access data, read for any company (row-level security would hide it)
    const creds = await runAsSystem(() => this.integrations.telnyx(getPlatformTenantId()));
    if (!creds) throw new BadRequestException('Der Nummernshop ist noch nicht eingerichtet.');
    return new TelnyxClient(creds);
  }

  // ---------------------------------------------------------------- shop

  async search(tenantId: string, q: { ndc?: string; type?: string; contains?: string }) {
    const prices = await this.pricesFor(tenantId);
    if (prices.numberMonthlyEur === null) throw new BadRequestException('Für Rufnummern ist noch kein Preis festgelegt.');
    const type = (prices.numberTypes.includes(q.type as NumberType) ? q.type : prices.numberTypes[0]) as NumberType;
    const ndc = String(q.ndc || '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 5);
    const contains = String(q.contains || '').replace(/\D/g, '').slice(0, 8);
    if (type === 'local' && !ndc) throw new BadRequestException('Bitte eine Vorwahl wählen.');
    const res = await (await this.client()).searchNumbers({ countryCode: 'DE', ndc: ndc || undefined, type, contains: contains || undefined, limit: 30 });
    const platform = isPlatformTenant(tenantId);
    const taken = await runAsSystem(() => this.db.query(`SELECT e164 FROM phone_numbers WHERE status IN ('PENDING', 'ACTIVE')`));
    const busy = new Set(taken.rows.map((x: any) => x.e164));
    return {
      type,
      prices,
      numbers: (res.data || [])
        .filter((n: any) => n?.phone_number && !busy.has(n.phone_number))
        .map((n: any) => ({
          phoneNumber: n.phone_number,
          locality: (n.region_information || []).find((r: any) => r.region_type === 'location' || r.region_type === 'rate_center')?.region_name || null,
          type,
          monthlyPriceEur: prices.numberMonthlyEur,
          setupPriceEur: prices.numberSetupEur,
          ...(platform
            ? { cost: { monthly: Number(n.cost_information?.monthly_cost) || null, upfront: Number(n.cost_information?.upfront_cost) || null, currency: n.cost_information?.currency || null } }
            : {}),
        })),
    };
  }

  /** The regulator's questions for a number type (Germany), with the company's saved answers. */
  async requirementFields(tenantId: string, type: string) {
    const t = NUMBER_TYPES.includes(type as NumberType) ? type : 'local';
    const res = await (await this.client()).requirements('DE', t);
    const seen = new Set<string>();
    const fields: any[] = [];
    for (const req of res.data || []) {
      for (const rt of req.requirement_types || []) {
        if (!rt?.id || seen.has(rt.id)) continue;
        seen.add(rt.id);
        // the carrier's own wording stays internal: companies see our texts (by kind)
        fields.push({ id: rt.id, type: rt.type || 'textual', kind: requirementKind(rt.name, rt.type) });
      }
    }
    const h = await runAsSystem(() => this.db.query(`SELECT number_holder, name, billing FROM tenants WHERE id = $1`, [tenantId]));
    const holder = h.rows[0]?.number_holder || {};
    const billing = h.rows[0]?.billing || {};
    return {
      type: t,
      fields,
      saved: {
        address: holder.address || {
          business_name: billing.legalName || h.rows[0]?.name || '',
          street_address: billing.street || '',
          postal_code: billing.postalCode || '',
          locality: billing.city || '',
          first_name: '',
          last_name: '',
        },
        textual: holder.textual || {},
      },
    };
  }

  async purchase(tenantId: string, user: { id?: string; email?: string }, input: { phoneNumber?: string; type?: string; answers?: HolderInput }) {
    const e164 = String(input?.phoneNumber || '').trim();
    if (!/^\+49\d{6,13}$/.test(e164)) throw new BadRequestException('Ungültige Rufnummer.');
    const prices = await this.pricesFor(tenantId);
    if (prices.numberMonthlyEur === null) throw new BadRequestException('Für Rufnummern ist noch kein Preis festgelegt.');
    const type = (prices.numberTypes.includes(input?.type as NumberType) ? input.type : prices.numberTypes[0]) as NumberType;
    const telnyx = await this.client();
    const live = await runAsSystem(() => this.db.query(`SELECT 1 FROM phone_numbers WHERE e164 = $1 AND status IN ('PENDING', 'ACTIVE')`, [e164]));
    if (live.rows.length) throw new BadRequestException('Diese Nummer wird gerade schon bestellt.');

    // still available? (and the purchase price for the margin)
    const national = e164.slice(3);
    const found = await telnyx.searchNumbers({ countryCode: 'DE', type, contains: national.slice(-6), limit: 50 });
    const offer = (found.data || []).find((n: any) => n.phone_number === e164);
    if (!offer) throw new BadRequestException('Diese Nummer ist nicht mehr verfügbar. Bitte eine andere wählen.');

    const isPlatform = isPlatformTenant(tenantId);
    const charge = isPlatform ? 0 : r2(Number(prices.numberMonthlyEur) + Number(prices.numberSetupEur || 0));
    if (charge > 0 && (await availableFunds(this.db, tenantId)) < charge) {
      throw new BadRequestException(`Guthaben reicht nicht: ${charge.toFixed(2).replace('.', ',')} € werden benötigt (Einrichtung + erster Monat).`);
    }

    // answers for the regulator
    const req = await this.requirementFields(tenantId, type);
    const answers = input?.answers || {};
    const values: { requirement_id: string; field_value: string }[] = [];
    const keep: { address?: any; textual: Record<string, string> } = { textual: {} };
    for (const f of req.fields) {
      const a: any = answers[f.id];
      if (f.type === 'address') {
        const addr = {
          business_name: String(a?.business_name || '').trim(),
          first_name: String(a?.first_name || '').trim(),
          last_name: String(a?.last_name || '').trim(),
          street_address: String(a?.street_address || '').trim(),
          postal_code: String(a?.postal_code || '').trim(),
          locality: String(a?.locality || '').trim(),
        };
        if (!addr.business_name || !addr.first_name || !addr.last_name || !addr.street_address || !addr.postal_code || !addr.locality) {
          throw new BadRequestException(`Bitte die Anschrift im Ortsnetz vollständig angeben.`);
        }
        const created = unwrap(await telnyx.createAddress({ ...addr, country_code: 'DE', customer_reference: tenantId }));
        values.push({ requirement_id: f.id, field_value: created.id });
        keep.address = addr;
      } else if (f.type === 'document') {
        const file = a as { filename?: string; base64?: string };
        if (!file?.base64 || !file?.filename) throw new BadRequestException(`Bitte das Dokument hochladen: ${KIND_LABEL_DE[f.kind as RequirementKind] || 'Dokument'}.`);
        if (file.base64.length > 7_000_000) throw new BadRequestException('Dokument zu groß (max. 5 MB).');
        if (!/\.(pdf|jpe?g|png)$/i.test(file.filename)) throw new BadRequestException('Dokument als PDF, JPG oder PNG.');
        const doc = unwrap(await telnyx.uploadDocument(file.filename.slice(0, 120), file.base64, tenantId));
        values.push({ requirement_id: f.id, field_value: doc.id });
      } else {
        const v = String(a ?? '').trim();
        if (!v) throw new BadRequestException(`Bitte ausfüllen: ${KIND_LABEL_DE[f.kind as RequirementKind] || 'Angabe'}.`);
        values.push({ requirement_id: f.id, field_value: v.slice(0, 500) });
        keep.textual[f.id] = v.slice(0, 500);
      }
    }
    let groupId: string | null = null;
    if (values.length) {
      const g = unwrap(await telnyx.createRequirementGroup({ country_code: 'DE', phone_number_type: type, customer_reference: tenantId, regulatory_requirements: values }));
      groupId = g?.id || null;
    }

    // reserve in our books first (unique per live number), then charge, then order
    const row = (
      await runAsTenant(tenantId, () =>
        this.db
          .query(
            `INSERT INTO phone_numbers (tenant_id, e164, number_type, locality, requirement_group_id, monthly_price_eur, setup_price_eur, monthly_cost, upfront_cost, cost_currency, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
            [
              tenantId,
              e164,
              type,
              (offer.region_information || []).find((r: any) => r.region_type === 'location' || r.region_type === 'rate_center')?.region_name || null,
              groupId,
              isPlatform ? 0 : prices.numberMonthlyEur,
              isPlatform ? 0 : prices.numberSetupEur || 0,
              Number(offer.cost_information?.monthly_cost) || null,
              Number(offer.cost_information?.upfront_cost) || null,
              offer.cost_information?.currency || null,
              user?.id && UUID.test(user.id) ? user.id : null,
            ],
          )
          .catch((e: any) => {
            if (String(e?.code) === '23505') throw new BadRequestException('Diese Nummer wird gerade schon bestellt.');
            throw e;
          }),
      )
    ).rows[0];
    if (charge > 0) {
      await bookWallet(this.db, tenantId, {
        amount: -charge,
        txType: 'NUMBER',
        referenceType: 'PHONE_NUMBER',
        referenceId: row.id,
        idempotencyKey: `number:${row.id}:start`,
        description: `Rufnummer ${e164}: Einrichtung und erster Monat`,
      });
    }
    try {
      const order = unwrap(
        await telnyx.createNumberOrder({
          phone_numbers: [{ phone_number: e164, ...(groupId ? { requirement_group_id: groupId } : {}) }],
          // the company's own SIP access when it has one, otherwise the platform connection
          ...((await this.companyConnection(tenantId)) || telnyx.connectionId ? { connection_id: (await this.companyConnection(tenantId)) || telnyx.connectionId } : {}),
          customer_reference: tenantId,
        }),
      );
      await runAsTenant(tenantId, () =>
        this.db.query(`UPDATE phone_numbers SET provider_order_id = $2, status_detail = $3 WHERE id = $1`, [
          row.id,
          order?.id || null,
          order?.requirements_met === false ? 'Unterlagen werden vom Anbieter geprüft' : null,
        ]),
      );
      await runAsTenant(tenantId, () =>
        this.db.query(`UPDATE tenants SET number_holder = $2::jsonb WHERE id = $1`, [tenantId, JSON.stringify(keep)]),
      ).catch(() => undefined);
      if (order?.status === 'success') await this.activate(tenantId, row.id);
      if (order?.status === 'failure') await this.fail(tenantId, row.id, 'Bestellung vom Anbieter abgelehnt');
    } catch (e: any) {
      await this.fail(tenantId, row.id, e?.message || 'Bestellung fehlgeschlagen');
      throw e;
    }
    return this.one(tenantId, row.id);
  }

  private async activate(tenantId: string, id: string) {
    await runAsTenant(tenantId, () =>
      this.db.query(
        `UPDATE phone_numbers SET status = 'ACTIVE', status_detail = NULL, activated_at = NOW(),
                next_billing_at = COALESCE(next_billing_at, created_at + INTERVAL '1 month')
          WHERE id = $1 AND status = 'PENDING'`,
        [id],
      ),
    );
  }

  /** Failed order: number back, money back. */
  private async fail(tenantId: string, id: string, reason: string) {
    const r = await runAsTenant(tenantId, () =>
      this.db.query(`UPDATE phone_numbers SET status = 'FAILED', status_detail = $2 WHERE id = $1 AND status = 'PENDING' RETURNING *`, [
        id,
        reason.slice(0, 300),
      ]),
    );
    const row = r.rows[0];
    const refund = row ? r2(Number(row.monthly_price_eur) + Number(row.setup_price_eur)) : 0;
    if (row && refund > 0) {
      await bookWallet(this.db, tenantId, {
        amount: refund,
        txType: 'REFUND',
        referenceType: 'PHONE_NUMBER',
        referenceId: id,
        idempotencyKey: `number:${id}:refund`,
        description: `Rufnummer ${row.e164}: Bestellung fehlgeschlagen – Erstattung`,
      }).catch((e) => this.logger.error(`Erstattung fehlgeschlagen (${id}): ${e?.message}`));
    }
  }

  /** Pending orders: ask Telnyx for the result. */
  async syncPending(tenantId: string) {
    const r = await runAsTenant(tenantId, () =>
      this.db.query(`SELECT id, provider_order_id FROM phone_numbers WHERE tenant_id = $1 AND status = 'PENDING' AND provider_order_id IS NOT NULL LIMIT 10`, [tenantId]),
    );
    if (!r.rows.length) return;
    const telnyx = await this.client().catch(() => null);
    if (!telnyx) return;
    for (const row of r.rows) {
      try {
        const o = unwrap(await telnyx.numberOrder(row.provider_order_id));
        const pn = o?.phone_numbers?.[0];
        const st = pn?.status || o?.status;
        if (st === 'success') await this.activate(tenantId, row.id);
        else if (st === 'failure') await this.fail(tenantId, row.id, 'Bestellung vom Anbieter abgelehnt');
        else if (pn?.requirements_status) {
          const label: Record<string, string> = {
            'requirement-info-pending': 'Unterlagen fehlen',
            'requirement-info-under-review': 'Unterlagen werden geprüft',
            'requirement-info-exception': 'Unterlagen abgelehnt – bitte neu bestellen',
            pending: 'In Bearbeitung',
          };
          await runAsTenant(tenantId, () =>
            this.db.query(`UPDATE phone_numbers SET status_detail = $2 WHERE id = $1`, [row.id, label[pn.requirements_status] || pn.requirements_status]),
          );
        }
      } catch (e: any) {
        this.logger.warn(`Bestellstatus ${row.provider_order_id}: ${e?.message}`);
      }
    }
  }

  private mapRow(n: any) {
    return {
      id: n.id,
      tenantId: n.tenant_id,
      company: n.company,
      phoneNumber: n.e164,
      type: n.number_type,
      locality: n.locality,
      status: n.status,
      statusDetail: n.status_detail,
      monthlyPriceEur: Number(n.monthly_price_eur),
      setupPriceEur: Number(n.setup_price_eur),
      assignedUserId: n.user_id || null,
      assignedUser: n.user_name || null,
      nextBillingAt: n.next_billing_at ? new Date(n.next_billing_at).toISOString() : null,
      createdAt: new Date(n.created_at).toISOString(),
      activatedAt: n.activated_at ? new Date(n.activated_at).toISOString() : null,
    };
  }

  private async one(tenantId: string, id: string) {
    const r = await runAsTenant(tenantId, () =>
      this.db.query(
        `SELECT n.*, u.id AS user_id, NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), '') AS user_name
           FROM phone_numbers n LEFT JOIN users u ON u.tenant_id = n.tenant_id AND u.caller_id_number = n.e164 AND u.is_active WHERE n.id = $1 AND n.tenant_id = $2`,
        [id, tenantId],
      ),
    );
    if (!r.rows[0]) throw new NotFoundException('Rufnummer nicht gefunden.');
    return this.mapRow(r.rows[0]);
  }

  async list(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    await this.syncPending(tenantId).catch(() => undefined);
    this.runBillingSoon();
    const r = await runAsTenant(tenantId, () =>
      this.db.query(
        `SELECT n.*, u.id AS user_id, NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), '') AS user_name
           FROM phone_numbers n LEFT JOIN users u ON u.tenant_id = n.tenant_id AND u.caller_id_number = n.e164 AND u.is_active
          WHERE n.tenant_id = $1 AND (n.status <> 'FAILED' OR n.created_at > NOW() - INTERVAL '30 days')
          ORDER BY (n.status = 'RELEASED'), n.created_at DESC`,
        [tenantId],
      ),
    );
    return r.rows.map((n: any) => this.mapRow(n));
  }

  /** The number becomes the caller ID of an agent (or of nobody). */
  async assign(tenantId: string, id: string, userId: string | null) {
    const n = await this.one(tenantId, id);
    if (n.status !== 'ACTIVE') throw new BadRequestException('Nur aktive Nummern können zugewiesen werden.');
    if (userId && !UUID.test(userId)) throw new BadRequestException('Benutzer nicht gefunden.');
    await runAsTenant(tenantId, async () => {
      if (userId) {
        const u = await this.db.query(`SELECT id FROM users WHERE id = $1 AND tenant_id = $2 AND is_active`, [userId, tenantId]);
        if (!u.rows[0]) throw new BadRequestException('Benutzer nicht gefunden.');
      }
      await this.db.query(`UPDATE users SET caller_id_number = NULL WHERE tenant_id = $1 AND caller_id_number = $2`, [tenantId, n.phoneNumber]);
      if (userId) {
        await this.db.query(`UPDATE phone_numbers SET assigned_user_id = NULL WHERE tenant_id = $1 AND assigned_user_id = $2`, [tenantId, userId]);
        await this.db.query(`UPDATE users SET caller_id_number = $3 WHERE id = $1 AND tenant_id = $2`, [userId, tenantId, n.phoneNumber]);
      }
      await this.db.query(`UPDATE phone_numbers SET assigned_user_id = $2 WHERE id = $1`, [id, userId]);
    });
    return this.one(tenantId, id);
  }

  /** Gives the number back to the carrier (no refund of the current month). */
  async release(tenantId: string, id: string) {
    const n = await this.one(tenantId, id);
    if (n.status !== 'ACTIVE') throw new BadRequestException('Nur aktive Nummern können gekündigt werden.');
    const telnyx = await this.client();
    const found = unwrap(await telnyx.findNumber(n.phoneNumber));
    const providerId = Array.isArray(found) ? found[0]?.id : null;
    if (providerId) await telnyx.releaseNumber(providerId);
    await runAsTenant(tenantId, async () => {
      await this.db.query(`UPDATE users SET caller_id_number = NULL WHERE tenant_id = $1 AND caller_id_number = $2`, [tenantId, n.phoneNumber]);
      await this.db.query(
        `UPDATE phone_numbers SET status = 'RELEASED', released_at = NOW(), assigned_user_id = NULL, next_billing_at = NULL, provider_number_id = $2 WHERE id = $1`,
        [id, providerId || null],
      );
    });
    return this.one(tenantId, id);
  }

  /** Pre-filled declaration of the local connection (to sign and upload with the order). */
  async declarationPdf(tenantId: string, q: { ndc?: string; number?: string }) {
    const r = await runAsSystem(() => this.db.query(`SELECT name, billing, number_holder FROM tenants WHERE id = $1`, [tenantId]));
    const t = r.rows[0] || {};
    const b = t.billing || {};
    const a = t.number_holder?.address || {};
    const number = /^\+?\d{6,16}$/.test(String(q.number || '')) ? String(q.number) : '';
    return renderLocalDeclaration({
      company: a.business_name || b.legalName || t.name || '',
      street: a.street_address || b.street || '',
      postalCode: a.postal_code || b.postalCode || '',
      city: a.locality || b.city || '',
      contactName: [a.first_name, a.last_name].filter(Boolean).join(' '),
      areaCode: String(q.ndc || '').replace(/\D/g, '').slice(0, 5),
      numbers: number ? [number] : [],
    });
  }

  // ---------------------------------------------------------------- monthly fees

  /** Runs the monthly billing at most every 15 minutes (no scheduler needed). */
  runBillingSoon() {
    const now = Date.now();
    if (now - TelephonyShopService.lastBillingRun < 15 * 60000) return;
    TelephonyShopService.lastBillingRun = now;
    this.chargeDue().catch((e) => this.logger.warn(`Monatsabrechnung: ${e?.message}`));
  }

  /** Books the monthly fee of every number whose period has started. */
  async chargeDue(now = new Date()) {
    if (!isDatabaseConfigured()) return { charged: 0 };
    const due = await runAsSystem(() =>
      this.db.query(
        `SELECT id, tenant_id, e164, monthly_price_eur, next_billing_at, next_billing_at::text AS next_billing_text FROM phone_numbers
          WHERE status = 'ACTIVE' AND next_billing_at IS NOT NULL AND next_billing_at <= $1 ORDER BY next_billing_at LIMIT 500`,
        [now.toISOString()],
      ),
    );
    let charged = 0;
    for (const n of due.rows) {
      const period = new Date(n.next_billing_at).toISOString().slice(0, 10);
      const price = Number(n.monthly_price_eur);
      if (price > 0 && !isPlatformTenant(n.tenant_id)) {
        const res = await bookWallet(this.db, n.tenant_id, {
          amount: -price,
          txType: 'NUMBER',
          referenceType: 'PHONE_NUMBER',
          referenceId: n.id,
          idempotencyKey: `number:${n.id}:${period}`,
          description: `Rufnummer ${n.e164}: Monatsgebühr ab ${period}`,
        });
        if (res !== null) charged++;
      }
      await runAsSystem(() =>
        // compared as text: a JavaScript date would lose the microseconds
        this.db.query(
          `UPDATE phone_numbers SET next_billing_at = next_billing_at + INTERVAL '1 month' WHERE id = $1 AND next_billing_at = $2::timestamptz`,
          [n.id, n.next_billing_text],
        ),
      );
    }
    return { charged, due: due.rows.length };
  }

  // ---------------------------------------------------------------- minutes

  /** Price of a call for a company and the purchase price (for the margin). */
  async callCharge(tenantId: string, callee: string, billableSeconds: number) {
    const type = destinationType(callee);
    const [prices, s] = await Promise.all([this.pricesFor(tenantId), this.settings()]);
    const minutes = Math.max(0, billableSeconds) / 60;
    const sell = r4(minutes * (type === 'mobile' ? prices.minute.mobile : prices.minute.landline));
    const costRate = type === 'mobile' ? s.minuteCost.mobile : s.minuteCost.landline;
    return { type, sell, cost: costRate === null ? null : r4(minutes * costRate) };
  }

  /** Debits a finished call from the company's wallet (not for the platform company itself). */
  async chargeCall(tenantId: string, callRowId: string, amount: number, callee: string) {
    if (amount <= 0 || isPlatformTenant(tenantId)) return null;
    const res = await bookWallet(this.db, tenantId, {
      amount: -amount,
      txType: 'CALL',
      referenceType: 'CALL',
      referenceId: callRowId,
      idempotencyKey: `call:${callRowId}`,
      description: `Gespräch mit ${String(callee || '').replace(/\d{3}$/, 'xxx')}`,
    });
    await runAsTenant(tenantId, () => this.db.query(`UPDATE calls SET charged = true WHERE id = $1`, [callRowId])).catch(() => undefined);
    return res;
  }

  // ---------------------------------------------------------------- margin report (platform)

  async report(month?: string) {
    if (!isDatabaseConfigured()) return null;
    this.runBillingSoon();
    const s = await this.settings();
    const m = /^\d{4}-\d{2}$/.test(month || '') ? (month as string) : new Date().toISOString().slice(0, 7);
    const start = `${m}-01`;
    const fx = (amount: number | null, currency: string | null) =>
      amount === null ? null : !currency || currency === 'EUR' ? amount : currency === 'USD' && s.eurPerUsd ? amount * s.eurPerUsd : null;
    const [numbers, calls, ledger] = await Promise.all([
      runAsSystem(() =>
        this.db.query(
          `SELECT n.tenant_id, t.name AS company, n.status, n.monthly_price_eur, n.monthly_cost, n.cost_currency
             FROM phone_numbers n JOIN tenants t ON t.id = n.tenant_id WHERE n.status = 'ACTIVE'`,
        ),
      ),
      runAsSystem(() =>
        this.db.query(
          `SELECT c.tenant_id, t.name AS company, COALESCE(c.destination_type, 'landline') AS dest,
                  COALESCE(SUM(c.billable_seconds), 0)::int AS seconds,
                  COALESCE(SUM(c.cost_eur), 0)::float AS revenue,
                  COALESCE(SUM(c.provider_cost_eur), 0)::float AS cost,
                  COUNT(*) FILTER (WHERE c.provider_cost_eur IS NULL AND c.billable_seconds > 0)::int AS without_cost
             FROM calls c JOIN tenants t ON t.id = c.tenant_id
            WHERE c.start_time >= $1::date AND c.start_time < ($1::date + INTERVAL '1 month')
            GROUP BY c.tenant_id, t.name, dest`,
          [start],
        ),
      ),
      runAsSystem(() =>
        this.db.query(
          `SELECT COALESCE(SUM(-amount), 0)::float AS number_revenue FROM ledger_entries
            WHERE reference_type = 'PHONE_NUMBER' AND created_at >= $1::date AND created_at < ($1::date + INTERVAL '1 month')`,
          [start],
        ),
      ),
    ]);
    const companies = new Map<string, any>();
    const co = (id: string, name: string) => {
      if (!companies.has(id)) {
        companies.set(id, { tenantId: id, company: name, numbers: 0, numberRevenue: 0, numberCost: 0, minutes: { landline: 0, mobile: 0 }, minuteRevenue: 0, minuteCost: 0 });
      }
      return companies.get(id);
    };
    let costMissing = false;
    for (const n of numbers.rows) {
      const c = co(n.tenant_id, n.company);
      c.numbers += 1;
      c.numberRevenue = r2(c.numberRevenue + Number(n.monthly_price_eur));
      const cost = fx(n.monthly_cost === null ? null : Number(n.monthly_cost), n.cost_currency);
      if (cost === null) costMissing = true;
      c.numberCost = r2(c.numberCost + (cost || 0));
    }
    let callsWithoutCost = 0;
    for (const x of calls.rows) {
      const c = co(x.tenant_id, x.company);
      c.minutes[x.dest === 'mobile' ? 'mobile' : 'landline'] += Math.round(x.seconds / 60);
      c.minuteRevenue = r2(c.minuteRevenue + x.revenue);
      c.minuteCost = r2(c.minuteCost + x.cost);
      callsWithoutCost += x.without_cost;
    }
    const list = Array.from(companies.values()).map((c) => ({
      ...c,
      margin: r2(c.numberRevenue - c.numberCost + c.minuteRevenue - c.minuteCost),
    }));
    const sum = (k: string) => r2(list.reduce((a, c: any) => a + c[k], 0));
    return {
      month: m,
      settings: s,
      totals: {
        activeNumbers: numbers.rows.length,
        numberRevenueMonthly: sum('numberRevenue'),
        numberCostMonthly: sum('numberCost'),
        numberChargesBooked: r2(ledger.rows[0]?.number_revenue || 0),
        minuteRevenue: sum('minuteRevenue'),
        minuteCost: sum('minuteCost'),
        margin: sum('margin'),
      },
      warnings: [
        ...(costMissing ? ['Einkaufspreise der Nummern in USD: bitte den Umrechnungskurs (EUR je USD) eintragen.'] : []),
        ...(callsWithoutCost ? [`${callsWithoutCost} Gespräche ohne Einkaufspreis (Einkaufspreise je Minute fehlen).`] : []),
      ],
      companies: list.sort((a, b) => b.margin - a.margin),
    };
  }

  /** Platform: numbers of every company. */
  async allNumbers() {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT n.*, t.name AS company, u.id AS user_id, NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), '') AS user_name
           FROM phone_numbers n JOIN tenants t ON t.id = n.tenant_id LEFT JOIN users u ON u.tenant_id = n.tenant_id AND u.caller_id_number = n.e164 AND u.is_active
          WHERE n.status IN ('PENDING', 'ACTIVE') ORDER BY t.name, n.created_at DESC`,
      ),
    );
    return r.rows.map((n: any) => ({ ...this.mapRow(n), cost: { monthly: n.monthly_cost === null ? null : Number(n.monthly_cost), currency: n.cost_currency } }));
  }

  assertCompanyAdmin(user: any) {
    if (!['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(user?.role))) throw new ForbiddenException('Nur für Administratoren.');
  }
}
