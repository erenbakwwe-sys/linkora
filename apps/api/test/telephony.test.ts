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
      await expect(c.requirements('DE', 'local')).rejects.toThrow('API-Key ab');
      await c.requirements('DE', 'local').catch((e) => expect(String(e.message)).not.toContain('SECRET-KEY'));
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
