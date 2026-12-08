import { destinationType } from '../src/common/services/wallet.js';
import { TelnyxClient, unwrap } from '../src/modules/telephony/telnyx.client.js';
import { cleanSettings, DEFAULT_SETTINGS } from '../src/modules/telephony/telephony-shop.service.js';

describe('Telephony resale', () => {
  it('tells German mobile numbers from landlines', () => {
    expect(destinationType('+491701234567')).toBe('mobile');
    expect(destinationType('0157 1234567')).toBe('mobile');
    expect(destinationType('004916012345')).toBe('mobile');
    expect(destinationType('+49401234567')).toBe('landline');
    expect(destinationType('030 123456')).toBe('landline');
  });

  it('validates the price settings', () => {
    const s = cleanSettings({ numberMonthlyEur: '7,90', minuteSell: { mobile: 0.09 }, minuteCost: { mobile: '0,045' }, numberTypes: ['local', 'x'] });
    expect(s.numberMonthlyEur).toBe(7.9);
    expect(s.minuteSell).toEqual({ landline: null, mobile: 0.09 });
    expect(s.minuteCost.mobile).toBe(0.045);
    expect(s.numberTypes).toEqual(['local']);
    expect(() => cleanSettings({ numberMonthlyEur: -1 })).toThrow('Ungültiger Betrag');
    expect(() => cleanSettings({ numberTypes: [] })).toThrow('Nummernart');
    expect(DEFAULT_SETTINGS.numberMonthlyEur).toBeNull();
  });

  it('asks Telnyx with the documented filters and the API key', async () => {
    const calls: any[] = [];
    const orig = global.fetch;
    (global as any).fetch = async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ data: [{ phone_number: '+4940123456' }] }), { status: 200 });
    };
    try {
      const c = new TelnyxClient({ source: 'own', apiKey: 'KEY', apiUrl: 'https://api.telnyx.com/v2', connectionId: null });
      const r = await c.searchNumbers({ countryCode: 'DE', ndc: '40', type: 'local' });
      expect(r.data?.[0].phone_number).toBe('+4940123456');
      const u = new URL(calls[0].url);
      expect(u.pathname).toBe('/v2/available_phone_numbers');
      expect(u.searchParams.get('filter[country_code]')).toBe('DE');
      expect(u.searchParams.get('filter[national_destination_code]')).toBe('40');
      expect(u.searchParams.get('filter[features]')).toBe('voice');
      expect(calls[0].init.headers.Authorization).toBe('Bearer KEY');
    } finally {
      (global as any).fetch = orig;
    }
  });

  it('reports a rejected key without leaking it', async () => {
    const orig = global.fetch;
    (global as any).fetch = async () => new Response(JSON.stringify({ errors: [{ title: 'Authentication failed' }] }), { status: 401 });
    try {
      const c = new TelnyxClient({ source: 'own', apiKey: 'SECRET-KEY', apiUrl: 'https://api.telnyx.com/v2', connectionId: null });
      await expect(c.requirements('DE', 'local')).rejects.toThrow('Telefonanbieter ist ungültig');
      await c.requirements('DE', 'local').catch((e) => expect(String(e.message)).not.toMatch(/SECRET-KEY|telnyx/i));
    } finally {
      (global as any).fetch = orig;
    }
    expect(unwrap({ data: { id: 'x' } })).toEqual({ id: 'x' });
    expect(unwrap({ id: 'y' })).toEqual({ id: 'y' });
  });
});

describe('Per-minute prices', () => {
  const { TelephonyShopService } = require('../src/modules/telephony/telephony-shop.service.js');
  const make = () => {
    const svc = new TelephonyShopService({} as any, {} as any);
    jest.spyOn(svc, 'pricesFor').mockResolvedValue({ numberMonthlyEur: 7.9, numberSetupEur: 0, numberTypes: ['local'], minute: { landline: 0.03, mobile: 0.09 } });
    jest.spyOn(svc, 'settings').mockResolvedValue({ ...DEFAULT_SETTINGS, minuteCost: { landline: 0.01, mobile: 0.045 } });
    return svc;
  };

  it('charges mobile and landline minutes at their own price', async () => {
    const svc = make();
    expect(await svc.callCharge('t1', '+491701234567', 120)).toEqual({ type: 'mobile', sell: 0.18, cost: 0.09 });
    expect(await svc.callCharge('t1', '+49401234567', 180)).toEqual({ type: 'landline', sell: 0.09, cost: 0.03 });
    expect(await svc.callCharge('t1', '+49401234567', 0)).toEqual({ type: 'landline', sell: 0, cost: 0 });
  });

  it('never charges the platform company itself', async () => {
    const svc = make();
    expect(await svc.chargeCall('11111111-1111-1111-1111-111111111111', 'c1', 1, '+4940')).toBeNull();
  });
});

describe('Regulator requirements in our own words', () => {
  const { requirementKind } = require('../src/modules/telephony/telephony-shop.service.js');
  const { renderLocalDeclaration } = require('../src/modules/telephony/local-declaration.js');

  it('recognises the German requirements of the carrier', () => {
    expect(requirementKind('Contact Information (Name, Business Name, Phone Number)', 'textual')).toBe('contact');
    expect(requirementKind('Proof of Address (Local), with Local Activity Evidence', 'document')).toBe('proof_of_address');
    expect(requirementKind('Local Government-Issued ID/Passport Copy or Local Company Registration Certificate', 'document')).toBe('identity');
    expect(requirementKind('German Local Service Number Registration Form (BNetzA)', 'document')).toBe('local_form');
    expect(requirementKind('Address Matching the DID Area Code (Geographic Match)', 'address')).toBe('local_address');
    expect(requirementKind('Local Company Registration Number (Business Use Only)', 'textual')).toBe('company_number');
    expect(requirementKind('Something new', 'textual')).toBe('other');
  });

  it('renders the declaration of the local connection', async () => {
    const bytes = await renderLocalDeclaration({
      company: 'Muster Callcenter GmbH',
      street: 'Mönckebergstraße 1',
      postalCode: '20095',
      city: 'Hamburg',
      areaCode: '40',
      numbers: ['+49405550001'],
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
  });
});

describe('Carrier call records', () => {
  const { parseCdr } = require('../src/modules/telephony/telephony-sip.service.js');
  it('reads the fields under their different names', () => {
    expect(parseCdr({ id: 'c1', connection_id: '99', direction: 'outbound', cli: '+4940111', cld: '+491701234567', call_sec: 61, billed_sec: 120, cost: '0.012', currency: 'USD', started_at: '2026-12-08T10:00:00Z' })).toMatchObject({
      id: 'c1', connectionId: '99', outbound: true, from: '+4940111', to: '+491701234567', seconds: 61, billedSeconds: 120, cost: 0.012, currency: 'USD',
    });
    // without billed seconds: full minutes
    expect(parseCdr({ uuid: 'c2', connection_id: 7, direction: 'inbound', from: 'a', to: 'b', duration_sec: 61 })).toMatchObject({ outbound: false, billedSeconds: 120 });
    expect(parseCdr({ id: 'x' })).toBeNull();
  });
});
