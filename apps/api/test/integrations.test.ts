import { createHmac } from 'node:crypto';
import { decryptJson, encryptJson, secretHint } from '../src/common/security/secret-box.js';
import { TenantIntegrationsService, parseSlugNumberMap } from '../src/modules/integrations/tenant-integrations.service.js';
import { MarketplaceService } from '../src/modules/marketplace/marketplace.service.js';

const PLATFORM = '11111111-1111-1111-1111-111111111111';
const FIRMA = '22222222-2222-2222-2222-222222222222';

/** In-memory tenant_integrations table behind a fake DatabaseService. */
function fakeDb() {
  const rows = new Map<string, any>();
  const db = {
    rows,
    query: async (sql: string, params: any[] = []) => {
      if (sql.startsWith('SELECT settings, secrets_enc')) {
        const r = rows.get(`${params[0]}:${params[1]}`);
        return { rows: r ? [r] : [] };
      }
      if (sql.includes('INSERT INTO tenant_integrations')) {
        rows.set(`${params[0]}:${params[1]}`, { settings: JSON.parse(params[2]), secrets_enc: params[3], updated_at: new Date() });
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM tenant_integrations')) {
        const had = rows.delete(`${params[0]}:${params[1]}`);
        return { rows: [], rowCount: had ? 1 : 0 };
      }
      return { rows: [] };
    },
  };
  return db;
}

describe('Secret box', () => {
  it('encrypts and decrypts, never stores plain text', () => {
    const box = encryptJson({ apiKey: 'lk_live_super_geheim_1234' });
    expect(box).not.toContain('super_geheim');
    expect(decryptJson(box)).toEqual({ apiKey: 'lk_live_super_geheim_1234' });
    expect(encryptJson({ a: 1 })).not.toBe(encryptJson({ a: 1 }));
  });

  it('rejects manipulated data', () => {
    const box = encryptJson({ apiKey: 'x' });
    const parts = box.split('.');
    parts[3] = Buffer.from('anders').toString('base64url');
    expect(decryptJson(parts.join('.'))).toBeNull();
    expect(decryptJson('kaputt')).toBeNull();
  });

  it('shows only the last 4 characters', () => {
    expect(secretHint('lk_live_abcd1234')).toBe('…1234');
    expect(secretHint('')).toBeNull();
  });
});

describe('Company credentials', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.DATABASE_URL = 'postgres://test';
    process.env.PLATFORM_TENANT_ID = PLATFORM;
    process.env.VIPCALL_API_KEY = 'plattform-key';
    process.env.LEADNODES_API_TOKEN = 'plattform-token';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('gives other companies no access to the platform keys', async () => {
    const svc = new TenantIntegrationsService(fakeDb() as any);
    expect(await svc.vipcall(FIRMA)).toBeNull();
    expect(await svc.leadnodes(FIRMA)).toBeNull();
    expect(await svc.sip(FIRMA)).toBeNull();
    expect((await svc.vipcall(PLATFORM))?.source).toBe('platform');
    expect((await svc.leadnodes(PLATFORM))?.leadTypes).toMatchObject({ photovoltaik: 668 });
  });

  it("uses a company's own keys and never returns them in the overview", async () => {
    const db = fakeDb();
    const svc = new TenantIntegrationsService(db as any);
    await svc.save(FIRMA, 'vipcall', { apiKey: 'firma-vip-key-9876', webhookSecret: 'whsec_firma_5555' });
    await svc.save(FIRMA, 'leadnodes', { token: '99|firmatoken4321', leadTypes: '{"treppenlift":669}', dailyCaps: 'treppenlift:3' });

    expect(await svc.vipcall(FIRMA)).toMatchObject({ source: 'own', apiKey: 'firma-vip-key-9876', webhookSecret: 'whsec_firma_5555' });
    expect(await svc.leadnodes(FIRMA)).toMatchObject({ source: 'own', token: '99|firmatoken4321', leadTypes: { treppenlift: 669 }, dailyCaps: { treppenlift: 3 } });

    const overview = JSON.stringify(await svc.describe(FIRMA));
    expect(overview).not.toContain('firma-vip-key-9876');
    expect(overview).not.toContain('whsec_firma_5555');
    expect(overview).not.toContain('firmatoken4321');
    expect(overview).toContain('…9876');
    expect(JSON.stringify([...db.rows.values()])).not.toContain('firma-vip-key');
  });

  it('keeps a stored secret when the field is left empty and removes it with null', async () => {
    const svc = new TenantIntegrationsService(fakeDb() as any);
    await svc.save(FIRMA, 'vipcall', { apiKey: 'erster-key-0001', webhookSecret: 'secret-0001' });
    await svc.save(FIRMA, 'vipcall', { apiKey: '', webhookSecret: null });
    expect(await svc.vipcall(FIRMA)).toMatchObject({ apiKey: 'erster-key-0001', webhookSecret: '' });
  });

  it('validates the input', async () => {
    const svc = new TenantIntegrationsService(fakeDb() as any);
    await expect(svc.save(FIRMA, 'vipcall', {})).rejects.toThrow('API-Key fehlt');
    await expect(svc.save(FIRMA, 'vipcall', { apiKey: 'k', apiUrl: 'http://unsicher.example' })).rejects.toThrow('https');
    await expect(svc.save(FIRMA, 'leadnodes', { token: 't' })).rejects.toThrow('Lead-Typ');
    await expect(svc.save(FIRMA, 'sip', { sipServer: 'sip.example.de' })).rejects.toThrow('Benutzername');
    await expect(svc.save(FIRMA, 'sip', { sipServer: 'sip.example.de', username: 'u', callerId: 'abc' })).rejects.toThrow('Anrufer-ID');
  });

  it('parses project → number maps', () => {
    expect(parseSlugNumberMap('{"Treppenlift": 669, "x": "a"}')).toEqual({ treppenlift: 669 });
    expect(parseSlugNumberMap('treppenlift:5, photovoltaik:0', { min: 0 })).toEqual({ treppenlift: 5, photovoltaik: 0 });
  });
});

describe('VIP Call webhook of one company', () => {
  const svc = () => {
    const updates: any[] = [];
    const db = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.trim().startsWith('UPDATE leads')) {
          updates.push(params);
          return { rows: [{ id: params[2], tenant_id: params[4] }] };
        }
        return { rows: [] };
      },
    };
    const connectors = { recordCallbackLog: () => ({}) };
    const m = new MarketplaceService(db as any, {} as any, {} as any, connectors as any, {} as any);
    return { m, updates };
  };
  const body = { event: 'lead.status_changed', lead: { external_id: 'LNK-aaaaaaaa-0000-0000-0000-000000000001', lead_id: 77, status: { code: 'approved' } } };
  const sign = (secret: string, raw: string) => {
    const t = Math.floor(Date.now() / 1000);
    return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
  };

  it("only accepts the company's own signature and only updates the company's leads", async () => {
    const { m, updates } = svc();
    const raw = JSON.stringify(body);
    await expect(m.processVipCallWebhook(body, sign('falsch', raw), raw, 'd1', { tenantId: FIRMA, secret: 'whsec_firma' })).rejects.toThrow();
    await m.processVipCallWebhook(body, sign('whsec_firma', raw), raw, 'd2', { tenantId: FIRMA, secret: 'whsec_firma' });
    expect(updates.length).toBeGreaterThan(0);
    expect(updates.every((p) => p[4] === FIRMA)).toBe(true);
  });

  it('refuses a company webhook without a stored secret', async () => {
    const { m } = svc();
    const raw = JSON.stringify(body);
    await expect(m.processVipCallWebhook(body, undefined, raw, 'd3', { tenantId: FIRMA, secret: '' })).rejects.toThrow('kein VIP Call Webhook-Secret');
  });
});
