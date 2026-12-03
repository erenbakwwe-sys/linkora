import { PlatformService } from '../src/modules/tenants/platform.service.js';
import { VipCallDeliveryService } from '../src/modules/marketplace/vipcall-delivery.service.js';

const PLATFORM = '11111111-1111-1111-1111-111111111111';
const FIRMA = '33333333-3333-3333-3333-333333333333';
const LEAD = 'aaaaaaaa-1111-2222-3333-444444444444';

describe('Forwarding company leads with the platform contract', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.PLATFORM_TENANT_ID = PLATFORM;
    process.env.DATABASE_URL = 'postgres://test';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  const platform = (opts: { duplicate?: boolean; found?: boolean } = {}) => {
    const calls: any[] = [];
    const db = {
      query: async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('t.is_platform_customer = true') && sql.includes('WHERE l.id = $1')) {
          return { rows: opts.found === false ? [] : [{ id: LEAD, tenant_id: FIRMA, phone_e164: '+4915112345678', email: 'kunde@example.de', tenant_name: 'Firma' }] };
        }
        if (sql.includes('FROM leads d JOIN tenants t')) return { rows: opts.duplicate ? [{ name: 'Andere GmbH', platform_own: false }] : [] };
        return { rows: [] };
      },
    };
    const deliveries: any[] = [];
    const vipcall = {
      deliver: async (tenantId: string, leadId: string, o: any) => {
        deliveries.push({ tenantId, leadId, o });
        return { leadId, ok: true, message: 'An Aroundhome (VIP Call) übermittelt' };
      },
    };
    return { svc: new PlatformService(db as any, undefined, vipcall as any, undefined), calls, deliveries };
  };

  it("sends in the company's context with the platform contract", async () => {
    const { svc, deliveries } = platform();
    const res = await svc.forwardLeads([LEAD], 'aroundhome', 'admin-1');
    expect(res).toMatchObject({ total: 1, sent: 1, skipped: 0, failed: 0 });
    expect(deliveries[0]).toEqual({ tenantId: FIRMA, leadId: LEAD, o: { viaPlatform: true, actorId: 'admin-1' } });
  });

  it('skips a customer that was already sent (duplicate)', async () => {
    const { svc, deliveries } = platform({ duplicate: true });
    const res = await svc.forwardLeads([LEAD], 'aroundhome');
    expect(res).toMatchObject({ sent: 0, skipped: 1 });
    expect(res.results[0].message).toContain('über Andere GmbH');
    expect(deliveries).toHaveLength(0);
  });

  it('only forwards leads of companies on the platform', async () => {
    const { svc, deliveries } = platform({ found: false });
    const res = await svc.forwardLeads([LEAD], 'aroundhome');
    expect(res).toMatchObject({ sent: 0, failed: 1 });
    expect(deliveries).toHaveLength(0);
    await expect(svc.forwardLeads([], 'aroundhome')).rejects.toThrow('Keine Leads');
    await expect(svc.forwardLeads([LEAD], 'x' as any)).rejects.toThrow('Unbekannter');
  });

  it('keeps the forwarded delivery apart from the company’s own (LNKP- id, no status change)', async () => {
    process.env.VIPCALL_API_KEY = 'plattform-key';
    const updates: any[] = [];
    const lead = {
      id: LEAD, tenant_id: FIRMA, project_id: 'cccccccc-0000-0000-0000-000000000003', project_slug: 'treppenlift', project_name: 'Treppenlift',
      first_name: 'Max', last_name: 'Muster', phone_e164: '+4915112345678', postal_code: '10115', city: 'Berlin', street: 'Weg', house_number: '1',
      consent_verified: true, dnc_flag: false, extra_data: { hyperion: { liftTyp: 'SITZLIFT' } }, created_at: new Date().toISOString(),
    };
    const db = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM leads l LEFT JOIN projects')) return { rows: [lead] };
        if (sql.trim().startsWith('UPDATE leads')) updates.push(params);
        return { rows: [] };
      },
    };
    let sentBody: any = null;
    const realFetch = global.fetch;
    global.fetch = (async (_url: string, init: any) => {
      sentBody = JSON.parse(init.body);
      expect(init.headers.Authorization).toBe('Bearer plattform-key');
      return { ok: true, status: 201, text: async () => JSON.stringify({ lead_id: 9, lead: { lead_id: 9, status: { code: 'qc_pending' } } }) };
    }) as any;
    try {
      const r = await new VipCallDeliveryService(db as any).deliver(FIRMA, LEAD, { viaPlatform: true, actorId: 'admin-1' });
      expect(r.ok).toBe(true);
      expect(sentBody.external_id).toBe(`LNKP-${LEAD}`);
      expect(updates[0][5]).toBe('platformAroundhome');
      expect(updates[0][6]).toBe(true); // company's status untouched
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('Status of company leads is decided by the platform', () => {
  const FIRMA2 = '44444444-4444-4444-4444-444444444444';
  const make = () => {
    const calls: any[] = [];
    const db = {
      query: async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('l.id = ANY($1::uuid[])')) return { rows: [{ id: LEAD, tenant_id: FIRMA2 }] };
        if (sql.trim().startsWith('UPDATE leads')) return { rows: [], rowCount: 1 };
        return { rows: [] };
      },
    };
    return { svc: new PlatformService(db as any), calls };
  };

  it('sets the status the company sees and records the decision', async () => {
    const { svc, calls } = make();
    const res = await svc.reviewLeads([LEAD], 'sold', undefined, { email: 'chef@calendra.example' });
    expect(res).toMatchObject({ updated: 1, decision: 'SOLD', label: 'Verkauft' });
    const upd = calls.find((c) => c.sql.trim().startsWith('UPDATE leads'));
    expect(upd.params.slice(0, 3)).toEqual([LEAD, FIRMA2, 'SOLD']);
    expect(JSON.parse(upd.params[3])).toMatchObject({ decision: 'SOLD', label: 'Verkauft', by: 'chef@calendra.example' });
    expect(calls.some((c) => c.sql.includes("'PLATFORM_REVIEW'"))).toBe(true);
  });

  it('needs a reason for Storno and Rückfrage', async () => {
    const { svc } = make();
    await expect(svc.reviewLeads([LEAD], 'STORNO')).rejects.toThrow('Begründung');
    await expect(svc.reviewLeads([LEAD], 'RETURNED', 'x')).rejects.toThrow('Begründung');
    await expect(svc.reviewLeads([LEAD], 'IRGENDWAS')).rejects.toThrow('Unbekannte');
    const ok = await svc.reviewLeads([LEAD], 'STORNO', 'Kunde nicht erreichbar');
    expect(ok.label).toBe('Storno');
  });
});

describe('Companies working through the platform', () => {
  it('cannot send directly or set the status themselves', async () => {
    process.env.DATABASE_URL = 'postgres://test';
    process.env.VIPCALL_API_KEY = 'k';
    const tenantRow = { is_platform_customer: true, direct_delivery_allowed: false };
    const db = { query: async (sql: string) => (sql.includes('FROM tenants WHERE id') ? { rows: [tenantRow] } : { rows: [] }) };
    const r = await new VipCallDeliveryService(db as any).deliver(FIRMA, LEAD);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('über Calendra');
    const { LeadsService } = await import('../src/modules/leads/leads.service.js');
    const leads = new (LeadsService as any)(db, { log: async () => undefined });
    await expect(leads.handleQcAction(FIRMA, LEAD, { action: 'APPROVE', reason: 'ok' }, { id: 'u' })).rejects.toThrow('von Calendra festgelegt');
    tenantRow.direct_delivery_allowed = true;
    const r2 = await new VipCallDeliveryService(db as any).deliver(FIRMA, LEAD).catch((e) => ({ ok: false, message: String(e.message) }));
    expect(r2.message).not.toContain('über Calendra');
  });
});
