import { HanseService, HANSE_PROJECT_ID, hanseCommission } from '../src/modules/hanse/hanse.service.js';

const PLATFORM = '11111111-1111-1111-1111-111111111111';
const FIRMA = '55555555-5555-5555-5555-555555555555';
const LEAD = 'bbbbbbbb-1111-2222-3333-444444444444';
const MODEL = 'abababab-1111-2222-3333-444444444444';

/** Minimal fake of the leads table for one company lead. */
function fakeDb(lead: Record<string, any>) {
  const calls: any[] = [];
  const db: { lead: any; calls: any[]; query: (sql: string, params?: any[]) => Promise<any> } = {
    lead,
    calls,
    query: async (sql: string, params: any[] = []): Promise<any> => {
      calls.push({ sql, params });
      if (sql.includes('FROM leads l JOIN tenants t')) return { rows: [{ ...lead, tenant_name: 'Firma GmbH', is_platform_customer: true }] };
      if (sql.startsWith('SELECT project_id, extra_data FROM leads')) return { rows: [{ project_id: lead.project_id, extra_data: lead.extra_data }] };
      if (sql.includes("'{hanse}'") && sql.trim().startsWith('UPDATE leads') && typeof params[2] === 'string') {
        const patch = JSON.parse(params[2]);
        lead.extra_data = { ...lead.extra_data, hanse: { ...(lead.extra_data?.hanse || {}), ...patch } };
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  return db;
}

const baseLead = (extra: any = {}) => ({
  id: LEAD,
  tenant_id: FIRMA,
  project_id: HANSE_PROJECT_ID,
  first_name: 'Hans',
  last_name: 'Wasser',
  consent_verified: true,
  extra_data: extra,
});

describe('Hanse Wasserfilter', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.PLATFORM_TENANT_ID = PLATFORM;
    process.env.DATABASE_URL = 'postgres://test';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('pays 200 € when the company calls itself and 150 € when it hands over (adjustable)', () => {
    expect(hanseCommission('SELF')).toBe(200);
    expect(hanseCommission('HANDOVER')).toBe(150);
    process.env.HANSE_PROVISION_SELBST = '220';
    expect(hanseCommission('SELF')).toBe(220);
  });

  it('lets a company choose to call itself', async () => {
    const db = fakeDb(baseLead());
    const svc = new HanseService(db as any, {} as any);
    const r = await svc.setMode(FIRMA, LEAD, 'SELF', { email: 'a@firma.de' });
    expect(r).toEqual({ mode: 'SELF', commissionEur: 200 });
    expect(db.lead.extra_data.hanse.mode).toBe('SELF');
    await expect(svc.setMode(FIRMA, LEAD, 'X' as any)).rejects.toThrow('Unbekannte');
    await expect(svc.setMode(PLATFORM, LEAD, 'SELF')).rejects.toThrow('direkt');
  });

  it('only accepts sale reports from companies that call themselves', async () => {
    const svc = new HanseService(fakeDb(baseLead({ hanse: { mode: 'HANDOVER' } })) as any, {} as any);
    await expect(svc.reportSale(FIRMA, LEAD, 'x')).rejects.toThrow('selbst nachtelefoniert');
    const db = fakeDb(baseLead({ hanse: { mode: 'SELF' } }));
    const self = new HanseService(db as any, {} as any);
    jest.spyOn(self, 'filterModels').mockResolvedValue([{ id: MODEL, name: 'AquaPure 300', listPrice: 2490, isActive: true }]);
    await expect(self.reportSale(FIRMA, LEAD, 'x')).rejects.toThrow('Filtermodell und Preis');
    await expect(self.reportSale(FIRMA, LEAD, 'x', {}, { modelId: MODEL, priceGross: 0 })).rejects.toThrow('Verkaufspreis');
    await expect(self.reportSale(FIRMA, LEAD, 'x', {}, { modelId: MODEL, priceGross: 2000, payment: 'RATEN', installments: 1 })).rejects.toThrow('Raten');
    await self.reportSale(FIRMA, LEAD, 'Filter bestellt', {}, { modelId: MODEL, priceGross: '2.290,50'.replace('.', ''), payment: 'RATEN', installments: 24 });
    const upd = db.calls.find((c) => c.sql.includes("'platformReview'"));
    expect(upd.sql).toContain("status = 'QC_PENDING'");
    expect(JSON.parse(upd.params[2]).note).toBe('Filter bestellt');
    expect(JSON.parse(upd.params[3])).toMatchObject({ model: 'AquaPure 300', priceGross: 2290.5, payment: 'RATEN', installments: 24 });
  });

  it('books the commission of the mode on a confirmed sale and never touches paid ones', async () => {
    const db = fakeDb(baseLead({ hanse: { mode: 'HANDOVER', platformLeadId: 'p1' } }));
    const svc = new HanseService(db as any, {} as any);
    await svc.syncCommission(FIRMA, LEAD, true);
    expect(db.lead.extra_data.hanse.commission).toMatchObject({ amount: 150, mode: 'HANDOVER', status: 'OFFEN' });

    const paid = fakeDb(baseLead({ hanse: { mode: 'SELF', commission: { amount: 200, status: 'AUSGEZAHLT' } } }));
    await new HanseService(paid as any, {} as any).syncCommission(FIRMA, LEAD, false);
    expect(paid.calls.some((c) => c.sql.includes("- 'commission'"))).toBe(false);

    const open = fakeDb(baseLead({ hanse: { mode: 'SELF', commission: { amount: 200, status: 'OFFEN' } } }));
    await new HanseService(open as any, {} as any).syncCommission(FIRMA, LEAD, false);
    expect(open.calls.some((c) => c.sql.includes("- 'commission'"))).toBe(true);
  });

  it('hands a lead over to the platform with its consent proof', async () => {
    const db = fakeDb(baseLead({ answers: { hwQuelle: 'Stadtwasser' } }));
    const orig = db.query;
    db.query = async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM lead_provenance')) {
        return { rows: [{ source: 'Agent', opt_in_timestamp: '2026-12-05T10:00:00Z', consent_text: 'Einwilligung telefonisch erteilt', consent_channel: 'PHONE' }] };
      }
      return orig(sql, params);
    };
    const ingested: any[] = [];
    const ingestion = {
      ingestLeadRow: async (tenantId: string, input: any) => {
        ingested.push({ tenantId, input });
        return { success: true, leadId: 'platform-copy-1' };
      },
    };
    const r = await new HanseService(db as any, ingestion as any).setMode(FIRMA, LEAD, 'HANDOVER');
    expect(r).toMatchObject({ mode: 'HANDOVER', commissionEur: 150, platformLeadId: 'platform-copy-1' });
    expect(ingested[0].tenantId).toBe(PLATFORM);
    expect(ingested[0].input.projectId).toBe(HANSE_PROJECT_ID);
    expect(ingested[0].input.provenance.consentText).toBe('Einwilligung telefonisch erteilt');
    expect(ingested[0].input.extraData.hanseSource).toMatchObject({ tenantId: FIRMA, leadId: LEAD, company: 'Firma GmbH' });
  });

  it('refuses to hand over a lead without consent proof', async () => {
    const db = fakeDb({ ...baseLead(), consent_verified: false });
    await expect(new HanseService(db as any, {} as any).setMode(FIRMA, LEAD, 'HANDOVER')).rejects.toThrow('Einwilligung');
  });
});
