import { answerKey, buildVipCallPayload, vipCallGebaeudetyp } from '../src/modules/marketplace/vipcall.payload.js';
import { VipCallDeliveryService } from '../src/modules/marketplace/vipcall-delivery.service.js';
import { createHmac } from 'node:crypto';
import { MarketplaceService, vipCallToLeadStatus } from '../src/modules/marketplace/marketplace.service.js';

// 't1' is the platform operator's company: the environment keys belong to it
process.env.PLATFORM_TENANT_ID = 't1';

const leadRow = () => ({
  id: '6a1cb962-0fdf-4c9c-bfb5-6f5d0921f543',
  project_id: 'cccccccc-0000-0000-0000-000000000003',
  project_slug: 'treppenlift',
  project_name: 'Treppenlift',
  first_name: 'Erika',
  last_name: 'Muster',
  phone_e164: '+491712345678',
  email: 'erika@example.de',
  street: 'Hauptstraße',
  house_number: '12a',
  postal_code: '80331',
  city: 'München',
  consent_verified: true,
  dnc_flag: false,
  created_at: '2026-11-27T10:00:00Z',
  extra_data: {
    partner: 'Partner GmbH',
    externalId: 'crm-48213',
    hyperion: { anrede: 'FRAU', liftTyp: 'SITZLIFT', zeitrahmen: 'M1_3', eigentuemer: 'EIGENTUM', treppenform: 'KURVIG', innenAussen: 'INNEN', etagen: 1, nutzer: 'SELBST', pflegegrad: 'PG2', notizen: 'Treppe mit Podest' },
  },
});

describe('VIP Call payload (Aroundhome)', () => {
  it('builds the VIP Call format for a Treppenlift partner lead', () => {
    const { payload, errors } = buildVipCallPayload(leadRow(), [{ source: 'Partner-API: Partner GmbH', opt_in_timestamp: '2026-11-27T09:00:00Z' }]);
    expect(errors).toEqual({});
    expect(payload).toMatchObject({
      external_id: 'LNK-6a1cb962-0fdf-4c9c-bfb5-6f5d0921f543',
      product: 'tb',
      customer: { first_name: 'Erika', last_name: 'Muster', street: 'Hauptstraße 12a', zip: '80331', city: 'München', phone: '+491712345678', email: 'erika@example.de' },
      answers: {
        anrede: 'Frau',
        was_fuer_einen_lift_suchen_sie: expect.stringContaining('Sitzlift'),
        wann_wird_der_lift_benoetigt: '1 bis 3 Monate',
        sind_sie_eigentuemer_entscheider: 'Ja',
      },
      consent: { contact: true, source: 'Partner-API: Partner GmbH' },
    });
    // VIP Call rejects consent.recording=false (HTTP 422) – the flag is omitted without a recording
    expect(payload!.consent).not.toHaveProperty('recording');
    expect(payload!.customer.note).toContain('Treppe mit Podest');
    expect(payload!.customer.note).toContain('Pflegegrad 2');
  });

  it('never fills in placeholder data – incomplete leads are rejected', () => {
    const lead: any = leadRow();
    lead.phone_e164 = '';
    lead.street = '';
    lead.house_number = '';
    lead.consent_verified = false;
    const { payload, errors } = buildVipCallPayload(lead);
    expect(payload).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['consent', 'phone', 'street']);
  });

  it('rejects projects VIP Call does not accept (e.g. Hausnotruf)', () => {
    const lead: any = { ...leadRow(), project_slug: 'hausnotruf', project_id: 'cccccccc-0000-0000-0000-000000000006', project_name: 'Hausnotruf' };
    expect(buildVipCallPayload(lead).errors.product).toBeDefined();
  });

  it('sends only time frames VIP Call accepts; unclear ones go to the note', () => {
    const lead: any = leadRow();
    lead.extra_data.hyperion.zeitrahmen = 'UNKLAR';
    lead.extra_data.partnerPayload = { zeitrahmenText: 'Wenn es soweit wäre' };
    const { payload } = buildVipCallPayload(lead);
    expect(payload!.answers).not.toHaveProperty('wann_wird_der_lift_benoetigt');
    expect(payload!.customer.note).toContain('Zeitrahmen: unklar');
    expect(payload!.customer.note).toContain('Zeitwunsch: Wenn es soweit wäre');
    lead.extra_data.hyperion.zeitrahmen = 'M3_6';
    expect(buildVipCallPayload(lead).payload!.answers.wann_wird_der_lift_benoetigt).toBe('4 bis 6 Monate');
  });

  it('maps the building type to the values VIP Call accepts', () => {
    expect(vipCallGebaeudetyp('Mehrfamilienhaus')).toBe('Mehrfamilienhaus / Wohnanlage');
    expect(vipCallGebaeudetyp('Einfamilienhaus')).toBe('Einfamilienhaus');
    expect(vipCallGebaeudetyp('ZWEIFAMILIENHAUS')).toBe('Zweifamilienhaus');
    expect(vipCallGebaeudetyp('Bungalow')).toBeNull();
  });

  it('creates VIP Call answer keys from question labels', () => {
    expect(answerKey('Wie alt ist Ihr Dach?')).toBe('wie_alt_ist_ihr_dach');
    expect(answerKey('Handelt es sich bei dem Interessenten um den Eigentümer/Entscheider?')).toBe('handelt_es_sich_bei_dem_interessenten_um_den_eigen');
  });
});

describe('VipCallDeliveryService', () => {
  const realFetch = global.fetch;
  let stored: any[] = [];
  const db = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM leads l LEFT JOIN projects')) return { rows: [leadRow()] };
      if (sql.includes('FROM lead_provenance')) return { rows: [] };
      if (sql.startsWith('UPDATE leads')) stored.push(JSON.parse(params[0]));
      return { rows: [] };
    }),
  } as any;
  const svc = new VipCallDeliveryService(db);
  const id = leadRow().id;

  beforeEach(() => {
    stored = [];
    process.env.VIPCALL_API_KEY = 'lk_test_dummy';
  });
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.VIPCALL_API_KEY;
  });

  it('does not let another company use the platform VIP Call key', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;
    const r = await svc.deliver('t2', id);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('nicht eingerichtet');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stored).toHaveLength(0);
  });

  it('reports network errors as failures (no simulated success)', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as any;
    const r = await svc.deliver('t1', id);
    expect(r.ok).toBe(false);
    expect(stored[0].ok).toBe(false);
  });

  it('reports a rejection by VIP Call as failure', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 422, text: async () => '{"error":"invalid"}' })) as any;
    const r = await svc.deliver('t1', id);
    expect(r).toMatchObject({ ok: false, httpStatus: 422 });
  });

  it('sends with the API key and records the successful delivery', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 201, text: async () => '{"lead_id":"V-1"}' })) as any;
    const r = await svc.deliver('t1', id);
    expect(r).toMatchObject({ ok: true, httpStatus: 201 });
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer lk_test_dummy');
    expect(JSON.parse(init.body).product).toBe('tb');
    expect(stored[0]).toMatchObject({ ok: true, externalId: `LNK-${id}` });
  });

  it('keeps an immediate rejection with its reason and marks the lead Storno', async () => {
    const body = { ok: true, lead: { lead_id: 13775, status: { code: 'rejected', label: 'Abgelehnt', reason: 'Blacklist' } } };
    global.fetch = jest.fn(async () => ({ ok: true, status: 201, text: async () => JSON.stringify(body) })) as any;
    await svc.deliver('t1', id);
    expect(stored[0].partner).toMatchObject({ vipcallLeadId: 13775, code: 'rejected', label: 'Abgelehnt', reason: 'Blacklist' });
    const update = (db.query as jest.Mock).mock.calls.filter(([sql]: any[]) => String(sql).startsWith('UPDATE leads')).pop();
    expect(update[1][4]).toBe('STORNO');
  });
});

describe('VIP Call status webhook', () => {
  const secret = 'whsec_test_only';
  const sign = (body: string) => {
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
    return `t=${t},v1=${v1}`;
  };
  let updates: any[][] = [];
  const db = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.trim().startsWith('UPDATE leads')) {
        updates.push(params);
        return { rows: [{ id: params[2], tenant_id: 't1' }] };
      }
      return { rows: [] };
    }),
  } as any;
  const connectors = { recordCallbackLog: () => ({ id: 'log-1' }) } as any;
  const svc = new MarketplaceService(db, {} as any, {} as any, connectors, {} as any);

  beforeEach(() => {
    updates = [];
    process.env.VIPCALL_WEBHOOK_SECRET = secret;
  });
  afterEach(() => delete process.env.VIPCALL_WEBHOOK_SECRET);

  it('finds our lead from the LNK- external id and stores VIP Call status and money', async () => {
    const leadId = '6a1cb962-0fdf-4c9c-bfb5-6f5d0921f543';
    const body = JSON.stringify({
      event: 'lead.status_changed',
      data: { lead: { lead_id: 13683, external_id: `LNK-${leadId}`, status: { code: 'paid', label: 'Bezahlt' }, money: { amount: 45, currency: 'EUR', state: 'paid' } } },
    });
    const r = await svc.processVipCallWebhook(JSON.parse(body), sign(body), body, 'd-1');
    expect(r.ok).toBe(true);
    expect(updates).toHaveLength(1);
    const [partnerJson, nextStatus, ownId, vipId] = updates[0];
    expect(ownId).toBe(leadId);
    expect(vipId).toBe('13683');
    expect(nextStatus).toBe('SOLD');
    expect(JSON.parse(partnerJson)).toMatchObject({ code: 'paid', label: 'Bezahlt', money: { amount: 45 }, vipcallLeadId: 13683 });
  });

  it('rejects unsigned status events', async () => {
    const body = JSON.stringify({ event: 'lead.status_changed', external_id: 'LNK-x', status: 'paid' });
    await expect(svc.processVipCallWebhook(JSON.parse(body), undefined, body)).rejects.toThrow();
    expect(updates).toHaveLength(0);
  });

  it('maps VIP Call codes to lead statuses (unknown codes change nothing)', () => {
    expect(vipCallToLeadStatus('approved')).toBe('SOLD');
    expect(vipCallToLeadStatus('qc_rejected')).toBe('STORNO');
    expect(vipCallToLeadStatus('returned')).toBe('RETURNED');
    expect(vipCallToLeadStatus('qc_pending')).toBeNull();
  });
});
