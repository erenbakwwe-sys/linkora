import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { getPlatformTenantId, isPlatformTenant } from '../../common/security/secrets.js';
import { HANSE_PROJECT_ID, WIDERRUF_DAYS } from './hanse.service.js';

const UUID = /^[0-9a-f-]{36}$/i;

/** Billing data of a company (recipient of a credit note) or of the platform company (issuer). */
export interface BillingData {
  legalName?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  taxNumber?: string;
  vatId?: string;
  smallBusiness?: boolean;
  iban?: string;
  bic?: string;
  accountHolder?: string;
  email?: string;
}

const FIELDS: (keyof BillingData)[] = ['legalName', 'street', 'postalCode', 'city', 'country', 'taxNumber', 'vatId', 'iban', 'bic', 'accountHolder', 'email'];

export function cleanBilling(input: BillingData | undefined): BillingData {
  const out: BillingData = {};
  for (const k of FIELDS) {
    const v = String((input as any)?.[k] ?? '').trim().slice(0, k === 'legalName' || k === 'street' ? 200 : 80);
    if (v) (out as any)[k] = k === 'iban' ? v.replace(/\s+/g, '').toUpperCase() : v;
  }
  if (out.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(out.iban)) throw new BadRequestException('IBAN ist ungültig.');
  if (out.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) throw new BadRequestException('E-Mail ist ungültig.');
  out.smallBusiness = !!input?.smallBusiness;
  return out;
}

/** What a credit note needs (§ 14 UStG): full name and address, tax number or VAT ID. */
export function missingBilling(b: BillingData | undefined): string[] {
  const miss: string[] = [];
  if (!b?.legalName) miss.push('Firmenname');
  if (!b?.street) miss.push('Straße');
  if (!b?.postalCode || !b?.city) miss.push('PLZ/Ort');
  if (!b?.taxNumber && !b?.vatId) miss.push('Steuernummer oder USt-IdNr.');
  return miss;
}

const eur = (n: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** VAT rate on commissions of a company liable to VAT (default 19 %). */
export function vatRate(b: BillingData | undefined): number {
  if (b?.smallBusiness) return 0;
  const n = Number(process.env.HANSE_VAT_RATE);
  return Number.isFinite(n) && n >= 0 && n <= 30 ? n : 19;
}

/**
 * Commission payouts with a credit note (Gutschrift): the platform company pays the commission
 * and issues the document in the company's name; the company uses it for its bookkeeping.
 * Commission amounts are net; VAT is added for companies liable to VAT.
 */
@Injectable()
export class HanseBillingService {
  constructor(private readonly db: DatabaseService) {}

  async billing(tenantId: string) {
    if (!isDatabaseConfigured()) return { billing: {}, missing: missingBilling({}) };
    const r = await runAsSystem(() => this.db.query(`SELECT name, billing FROM tenants WHERE id = $1`, [tenantId]));
    if (!r.rows[0]) throw new NotFoundException('Firma nicht gefunden.');
    const billing: BillingData = r.rows[0].billing || {};
    return { company: r.rows[0].name, billing, missing: missingBilling(billing), vatRate: vatRate(billing) };
  }

  async saveBilling(tenantId: string, input: BillingData) {
    const billing = cleanBilling(input);
    await runAsSystem(() => this.db.query(`UPDATE tenants SET billing = $2::jsonb, updated_at = NOW() WHERE id = $1`, [tenantId, JSON.stringify(billing)]));
    return this.billing(tenantId);
  }

  /** Marks all open commissions of a company as paid out and issues the credit note. */
  async payout(tenantId: string, actor?: { email?: string }) {
    if (!UUID.test(tenantId || '')) throw new NotFoundException('Firma nicht gefunden.');
    const platform = getPlatformTenantId();
    const [recipient, issuer] = await Promise.all([this.billing(tenantId), this.billing(platform)]);
    if (recipient.missing.length) {
      throw new BadRequestException(`Rechnungsdaten der Firma fehlen: ${recipient.missing.join(', ')}`);
    }
    if (issuer.missing.length) {
      throw new BadRequestException(`Eigene Absenderdaten für Gutschriften fehlen: ${issuer.missing.join(', ')}`);
    }
    return runAsTenant(tenantId, async () => {
      const t = await this.db.query(`SELECT is_platform_customer FROM tenants WHERE id = $1`, [tenantId]);
      if (!t.rows[0]?.is_platform_customer) throw new ForbiddenException('Keine Firma der Plattform.');
      const paidAt = new Date().toISOString();
      const r = await this.db.query(
        `UPDATE leads
            SET extra_data = jsonb_set(extra_data, '{hanse,commission}',
                  (extra_data->'hanse'->'commission') || jsonb_build_object('status', 'AUSGEZAHLT', 'paidAt', $3::text, 'paidBy', $4::text))
          WHERE tenant_id = $1 AND project_id = $2 AND extra_data->'hanse'->'commission'->>'status' = 'OFFEN'
            -- only after the customer's 14-day cancellation period
            AND COALESCE((extra_data->'hanse'->'sale'->>'soldAt')::timestamptz, (extra_data->'hanse'->'commission'->>'bookedAt')::timestamptz)
                <= NOW() - make_interval(days => ${WIDERRUF_DAYS})
          RETURNING id, first_name, last_name, extra_data->'hanse'->'commission' AS commission,
                    COALESCE(extra_data->'hanse'->'sale'->>'soldAt', extra_data->'hanse'->'commission'->>'bookedAt') AS sold_at`,
        [tenantId, HANSE_PROJECT_ID, paidAt, actor?.email || ''],
      );
      if (!r.rows.length) return { paid: 0, amountEur: 0, paidAt, creditNote: null, note: `Keine fälligen Provisionen – Provisionen werden ${WIDERRUF_DAYS} Tage nach dem Verkauf (Widerrufsfrist) fällig.` };
      const items = r.rows.map((x: any) => ({
        leadId: x.id,
        customer: [x.first_name, x.last_name ? `${String(x.last_name).charAt(0)}.` : ''].filter(Boolean).join(' '),
        mode: x.commission?.mode,
        soldAt: x.sold_at,
        amount: Number(x.commission?.amount) || 0,
      }));
      const net = r2(items.reduce((a: number, i: any) => a + i.amount, 0));
      const rate = vatRate(recipient.billing);
      const vat = r2((net * rate) / 100);
      const seq = await this.db.query(`SELECT nextval('hanse_credit_note_seq') AS n`);
      const number = `GS-${paidAt.slice(0, 4)}-${String(seq.rows[0].n).padStart(4, '0')}`;
      const ins = await this.db.query(
        `INSERT INTO hanse_payouts (tenant_id, number, amount_net, vat_rate, vat, amount_gross, items, recipient, issuer, paid_at, paid_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          tenantId,
          number,
          net,
          rate,
          vat,
          r2(net + vat),
          JSON.stringify(items),
          JSON.stringify(recipient.billing),
          JSON.stringify(issuer.billing),
          paidAt,
          actor?.email || null,
        ],
      );
      return { paid: items.length, amountEur: net, paidAt, creditNote: { id: ins.rows[0].id, number, net, vat, gross: r2(net + vat) } };
    });
  }

  private mapPayout(p: any) {
    return {
      id: p.id,
      tenantId: p.tenant_id,
      company: p.company,
      number: p.number,
      net: Number(p.amount_net),
      vatRate: Number(p.vat_rate),
      vat: Number(p.vat),
      gross: Number(p.amount_gross),
      count: Array.isArray(p.items) ? p.items.length : 0,
      paidAt: new Date(p.paid_at).toISOString(),
    };
  }

  async companyPayouts(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    const r = await this.db.query(`SELECT * FROM hanse_payouts WHERE tenant_id = $1 ORDER BY paid_at DESC`, [tenantId]);
    return r.rows.map((p: any) => this.mapPayout(p));
  }

  async allPayouts() {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(`SELECT p.*, t.name AS company FROM hanse_payouts p JOIN tenants t ON t.id = p.tenant_id ORDER BY p.paid_at DESC LIMIT 500`),
    );
    return r.rows.map((p: any) => this.mapPayout(p));
  }

  /** The credit note as PDF. Companies get only their own; the platform gets every one. */
  async pdf(id: string, viewerTenantId: string): Promise<{ filename: string; bytes: Uint8Array }> {
    if (!UUID.test(id || '')) throw new NotFoundException('Gutschrift nicht gefunden.');
    const r = await runAsSystem(() => this.db.query(`SELECT * FROM hanse_payouts WHERE id = $1`, [id]));
    const p = r.rows[0];
    if (!p || (!isPlatformTenant(viewerTenantId) && p.tenant_id !== viewerTenantId)) throw new NotFoundException('Gutschrift nicht gefunden.');
    return { filename: `${p.number}.pdf`, bytes: await renderCreditNote(p) };
  }
}

// ------------------------------------------------------------------ PDF

/** Characters the standard PDF fonts (WinAnsi) can show. */
const safe = (s: any) =>
  String(s ?? '')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF€]/g, '');

export async function renderCreditNote(p: any): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const issuer: BillingData = p.issuer || {};
  const recipient: BillingData = p.recipient || {};
  const items: any[] = Array.isArray(p.items) ? p.items : [];
  const date = new Date(p.paid_at);
  const dateDe = date.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  doc.setTitle(`Gutschrift ${p.number}`);
  doc.setAuthor(safe(issuer.legalName));

  let page: PDFPage = doc.addPage([595.28, 841.89]);
  const W = 595.28;
  const L = 56;
  let y = 790;
  const text = (s: string, x: number, yy: number, size = 10, f: PDFFont = font, color = rgb(0.1, 0.12, 0.16)) =>
    page.drawText(safe(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 10, f: PDFFont = font) =>
    text(s, xr - f.widthOfTextAtSize(safe(s), size), yy, size, f);

  // issuer line and recipient block
  text([issuer.legalName, issuer.street, [issuer.postalCode, issuer.city].filter(Boolean).join(' ')].filter(Boolean).join(' · '), L, y, 8, font, rgb(0.4, 0.42, 0.46));
  y -= 28;
  for (const line of [recipient.legalName, recipient.street, [recipient.postalCode, recipient.city].filter(Boolean).join(' '), recipient.country && recipient.country !== 'Deutschland' ? recipient.country : '']) {
    if (line) {
      text(line, L, y, 11);
      y -= 15;
    }
  }
  // document data on the right
  let ry = 762;
  const meta: [string, string][] = [
    ['Gutschrift-Nr.', p.number],
    ['Datum', dateDe],
    ['Leistungszeitraum', items.length ? periodOf(items) : dateDe],
  ];
  if (recipient.taxNumber) meta.push(['Ihre Steuernummer', recipient.taxNumber]);
  if (recipient.vatId) meta.push(['Ihre USt-IdNr.', recipient.vatId]);
  for (const [k, v] of meta) {
    text(k, 360, ry, 9, font, rgb(0.4, 0.42, 0.46));
    right(v, W - L, ry, 9, bold);
    ry -= 14;
  }

  y = Math.min(y, ry) - 30;
  text('Gutschrift', L, y, 18, bold);
  y -= 20;
  text('Provisionen Hanse Wasserfilter', L, y, 11, font, rgb(0.3, 0.32, 0.36));
  y -= 26;

  // table
  const cols = [L, L + 28, L + 200, L + 330];
  const head = () => {
    page.drawRectangle({ x: L - 4, y: y - 4, width: W - 2 * L + 8, height: 18, color: rgb(0.94, 0.95, 0.97) });
    text('Pos.', cols[0], y + 1, 9, bold);
    text('Kunde', cols[1], y + 1, 9, bold);
    text('Bearbeitung', cols[2], y + 1, 9, bold);
    text('Verkauf am', cols[3], y + 1, 9, bold);
    right('Betrag (netto)', W - L, y + 1, 9, bold);
    y -= 20;
  };
  head();
  items.forEach((it, i) => {
    if (y < 140) {
      page = doc.addPage([595.28, 841.89]);
      y = 790;
      head();
    }
    text(String(i + 1), cols[0], y, 9);
    text(it.customer || '-', cols[1], y, 9);
    text(it.mode === 'HANDOVER' ? 'An Calendra übergeben' : 'Selbst nachtelefoniert', cols[2], y, 9);
    text(it.soldAt ? new Date(it.soldAt).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }) : '-', cols[3], y, 9);
    right(eur(Number(it.amount) || 0), W - L, y, 9);
    y -= 15;
  });
  y -= 6;
  page.drawLine({ start: { x: 330, y }, end: { x: W - L, y }, thickness: 0.6, color: rgb(0.7, 0.72, 0.76) });
  y -= 16;
  const net = Number(p.amount_net);
  const vat = Number(p.vat);
  const rate = Number(p.vat_rate);
  text('Summe netto', 330, y, 10);
  right(eur(net), W - L, y, 10);
  y -= 15;
  text(rate > 0 ? `zzgl. ${String(rate).replace('.', ',')} % USt` : 'USt', 330, y, 10);
  right(eur(vat), W - L, y, 10);
  y -= 17;
  text('Auszahlungsbetrag', 330, y, 11, bold);
  right(eur(Number(p.amount_gross)), W - L, y, 11, bold);
  y -= 30;

  const notes = [
    'Abrechnung im Gutschriftsverfahren (§ 14 Abs. 2 Satz 2 UStG): Wir rechnen als Leistungsempfänger Ihre Vermittlungsleistung ab.',
    'Bitte widersprechen Sie innerhalb von 14 Tagen, falls die Angaben nicht stimmen.',
  ];
  if (rate === 0) notes.push('Kein Ausweis der Umsatzsteuer, da Sie Kleinunternehmer im Sinne von § 19 UStG sind.');
  notes.push(`Der Betrag wurde am ${dateDe} ausgezahlt${recipient.iban ? ` auf das Konto ${maskIban(recipient.iban)}` : ''}.`);
  for (const n of notes) {
    text(n, L, y, 8.5, font, rgb(0.3, 0.32, 0.36));
    y -= 12;
  }

  // footer with the issuer's data
  const foot = [
    [issuer.legalName, issuer.street, [issuer.postalCode, issuer.city].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
    [issuer.taxNumber ? `Steuernr. ${issuer.taxNumber}` : '', issuer.vatId ? `USt-IdNr. ${issuer.vatId}` : '', issuer.email || ''].filter(Boolean).join(' · '),
  ];
  for (const pg of doc.getPages()) {
    let fy = 48;
    for (const f of foot) {
      if (!f) continue;
      const w = font.widthOfTextAtSize(safe(f), 7.5);
      pg.drawText(safe(f), { x: (W - w) / 2, y: fy, size: 7.5, font, color: rgb(0.45, 0.47, 0.5) });
      fy -= 11;
    }
  }
  return doc.save();
}

function periodOf(items: any[]) {
  const ds = items.map((i) => new Date(i.soldAt || 0).getTime()).filter((t) => t > 0);
  if (!ds.length) return '-';
  const f = (t: number) => new Date(t).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  const a = Math.min(...ds);
  const b = Math.max(...ds);
  return a === b ? f(a) : `${f(a)} - ${f(b)}`;
}

const maskIban = (iban: string) => `${iban.slice(0, 4)} **** ${iban.slice(-4)}`;
