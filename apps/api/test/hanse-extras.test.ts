import { PDFDocument } from 'pdf-lib';
import { berlinDate, berlinToUtc, isoWeekday } from '../src/common/services/berlin-time.js';
import { SmsService } from '../src/common/services/sms.service.js';
import { cleanBilling, missingBilling, renderCreditNote, vatRate } from '../src/modules/hanse/hanse-billing.service.js';
import { coversPostalCode, HanseCalendarService } from '../src/modules/hanse/hanse-calendar.service.js';
import { PartnerApplicationsService } from '../src/modules/tenants/partner-applications.service.js';

describe('Berlin time', () => {
  it('converts wall-clock times in winter and summer', () => {
    expect(berlinToUtc('2026-12-08', 10).toISOString()).toBe('2026-12-08T09:00:00.000Z');
    expect(berlinToUtc('2026-07-08', 10).toISOString()).toBe('2026-07-08T08:00:00.000Z');
    expect(berlinToUtc('2026-03-29', 12).toISOString()).toBe('2026-03-29T10:00:00.000Z'); // day of the clock change
    expect(isoWeekday('2026-12-06')).toBe(7);
    expect(berlinDate(new Date('2026-12-06T23:30:00Z'))).toBe('2026-12-07');
  });
});

describe('Water analysis calendar', () => {
  it('matches advisors to postal areas', () => {
    expect(coversPostalCode('', '20095')).toBe(true);
    expect(coversPostalCode('20, 21', '21073')).toBe(true);
    expect(coversPostalCode('20, 21', '80331')).toBe(false);
  });

  it('writes an SMS with the appointment time and no personal data', () => {
    const svc = new HanseCalendarService({} as any, {} as any);
    const text = svc.smsText(new Date('2026-12-08T09:00:00Z'));
    expect(text).toContain('08.12.2026');
    expect(text).toContain('10:00 Uhr');
  });

  it('does not send SMS without a configured provider', async () => {
    delete process.env.SMS_PROVIDER;
    const r = await new SmsService().send('+491701234567', 'x');
    expect(r).toMatchObject({ ok: false, skipped: true });
  });
});

describe('Credit notes (Gutschrift)', () => {
  it('requires address and tax number of both sides', () => {
    expect(missingBilling({})).toEqual(['Firmenname', 'Straße', 'PLZ/Ort', 'Steuernummer oder USt-IdNr.']);
    expect(missingBilling({ legalName: 'A GmbH', street: 'Weg 1', postalCode: '20095', city: 'Hamburg', vatId: 'DE123' })).toEqual([]);
    expect(() => cleanBilling({ iban: 'kaputt' })).toThrow('IBAN');
    expect(cleanBilling({ iban: 'de89 3704 0044 0532 0130 00' }).iban).toBe('DE89370400440532013000');
  });

  it('adds VAT unless the company is a small business (§ 19 UStG)', () => {
    expect(vatRate({})).toBe(19);
    expect(vatRate({ smallBusiness: true })).toBe(0);
  });

  it('renders a PDF with the credit note number', async () => {
    const bytes = await renderCreditNote({
      number: 'GS-2026-0001',
      paid_at: '2026-12-06T10:00:00Z',
      amount_net: 350,
      vat_rate: 19,
      vat: 66.5,
      amount_gross: 416.5,
      items: [
        { customer: 'Hans W.', mode: 'HANDOVER', soldAt: '2026-12-01T10:00:00Z', amount: 150 },
        { customer: 'Jörg Ü.', mode: 'SELF', soldAt: '2026-12-03T10:00:00Z', amount: 200 },
      ],
      recipient: { legalName: 'Muster Callcenter GmbH', street: 'Hauptstraße 1', postalCode: '20095', city: 'Hamburg', taxNumber: '12/345/67890' },
      issuer: { legalName: 'Plattform GmbH', street: 'Weg 2', postalCode: '10115', city: 'Berlin', vatId: 'DE000000000' },
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Gutschrift GS-2026-0001');
  });
});

describe('Partner applications', () => {
  const make = () => {
    const calls: any[] = [];
    const db = { query: async (sql: string, params: any[] = []) => (calls.push({ sql, params }), { rows: [] }) };
    return { svc: new PartnerApplicationsService(db as any, {} as any), calls };
  };
  const ok = { company: 'Nord Call GmbH', contactName: 'Nina Nord', email: 'nina@nord-call.example', privacy: true };

  it('validates the form and needs consent', async () => {
    const { svc } = make();
    await expect(svc.apply({ ...ok, email: 'x' }, '1.1.1.1')).rejects.toThrow('E-Mail');
    await expect(svc.apply({ ...ok, privacy: false }, '1.1.1.2')).rejects.toThrow('zustimmen');
  });

  it('ignores bots that fill the hidden field', async () => {
    const { svc, calls } = make();
    expect(await svc.apply({ ...ok, website: 'http://spam' }, '1.1.1.3')).toEqual({ received: true });
    expect(calls).toHaveLength(0);
  });

  it('limits submissions per address', async () => {
    const { svc } = make();
    const prev = process.env.DATABASE_URL;
    process.env.DATABASE_URL = prev || 'postgres://x';
    for (let i = 0; i < 5; i++) await svc.apply(ok, '9.9.9.9').catch(() => undefined);
    await expect(svc.apply(ok, '9.9.9.9')).rejects.toThrow('Zu viele');
    if (prev === undefined) delete process.env.DATABASE_URL;
  });
});
