import {
  buildLeadnodesPayload,
  leadnodesStromverbrauch,
  leadnodesDachflaeche,
  leadnodesUmsetzung,
  leadnodesLeadTypes,
} from '../src/modules/marketplace/leadnodes.payload.js';
import { leadnodesWarnings } from '../src/modules/marketplace/leadnodes-delivery.service.js';

const pvLead = (extra: Record<string, any> = {}, over: Record<string, any> = {}) => ({
  id: '5f0e8400-e29b-41d4-a716-446655440000',
  project_slug: 'photovoltaik',
  project_name: 'Photovoltaik',
  first_name: 'Max',
  last_name: 'Beispiel',
  phone_e164: '+491701234567',
  postal_code: '12345',
  city: 'Musterstadt',
  street: 'Teststraße',
  house_number: '1',
  email: 'max@example.com',
  consent_verified: true,
  dnc_flag: false,
  extra_data: { anrede: 'Herr', ...extra },
  ...over,
});

describe('Leadnodes value mapping', () => {
  it('rounds Stromverbrauch to the allowed 500 kWh steps', () => {
    expect(leadnodesStromverbrauch('4.500 kWh')).toBe('4500');
    expect(leadnodesStromverbrauch('ca. 3720')).toBe('3500');
    expect(leadnodesStromverbrauch('800')).toBe('1000');
    expect(leadnodesStromverbrauch('15000')).toBe('Mehr als 12000');
    expect(leadnodesStromverbrauch('weiß nicht')).toBeNull();
  });

  it('maps Dachfläche to an allowed value', () => {
    expect(leadnodesDachflaeche('75 m²')).toBe('70');
    expect(leadnodesDachflaeche('25')).toBe('Bis 30qm');
    expect(leadnodesDachflaeche('1000 qm')).toBe('800');
  });

  it('maps the installation time', () => {
    expect(leadnodesUmsetzung('Schnellstmöglich (in 1-3 Monaten)')).toBe('In 1 - 3 Monaten');
    expect(leadnodesUmsetzung('In 3-6 Monaten')).toBe('In 3 - 6 Monaten');
    expect(leadnodesUmsetzung('In 6-12 Monaten')).toBe('Länger als 6 Monate');
    expect(leadnodesUmsetzung('Nur unverbindliche Preisinformation')).toBeNull();
  });
});

describe('buildLeadnodesPayload', () => {
  it('builds a lead type 668 payload from the PV questionnaire', () => {
    const { payload, errors } = buildLeadnodesPayload(
      pvLead({
        notes: 'Rückruf nachmittags',
        answers: {
          pvInstallLocation: 'Einfamilienhaus (EFH)',
          pvRoofAge: 'Über 30 Jahre (Sanierungsbedürftig)',
          pvRoofArea: '75 m²',
          pvRoofShape: 'Satteldach',
          pvRoofCover: 'Ziegel / Dachpfannen',
          pvIsOwner: 'Ja, Alleineigentümer',
          pvInstallTime: 'In 3-6 Monaten',
          pvFinancing: 'Barkauf / Eigenkapital',
          pvRoofOrientation: 'Südausrichtung (Optimal)',
          pvPowerConsumption: '4.500 kWh',
          pvBatteryStorage: 'Ja, Speicher unbedingt gewünscht',
          pvAvailability: 'Vormittags (09:00 - 12:00)',
        },
      }),
    );
    expect(errors).toEqual({});
    expect(payload).toMatchObject({
      lead_type_id: 668,
      gender: 'm',
      first_name: 'Max',
      street_no: 'Teststraße 1',
      zip_code: '12345',
      country_code: 'DE',
      uuid: '5f0e8400-e29b-41d4-a716-446655440000',
    });
    expect(payload!.custom_data).toMatchObject({
      hausart: 'Ein-Zweifamilienhaus',
      dachart: 'Satteldach',
      'dachfläche': '70',
      dacheindeckung: 'Ziegel',
      stromverbrauch: '4500',
      umsetzung: 'In 3 - 6 Monaten',
      stromspeicher: 'Ja',
      'dach_älter_als_30_jahre': 'Ja',
      dachausrichtung: 'Südausrichtung (Optimal)',
      'eigentümer': 'Ja, Alleineigentümer',
      erreichbarkeit: 'Vormittags (09:00 - 12:00)',
    });
    expect(payload!.custom_data.info).toContain('Finanzierung: Barkauf / Eigenkapital');
    expect(payload!.custom_data.info).toContain('Rückruf nachmittags');
  });

  it('reads answers from formattedAnswers as well', () => {
    const { payload } = buildLeadnodesPayload(
      pvLead({ formattedAnswers: [{ question_code: 'pvRoofShape', question_label: 'Dachform', value_raw: 'Flachdach' }] }),
    );
    expect(payload!.custom_data.dachart).toBe('Flachdach');
  });

  it('does not send non-PV leads, incomplete leads or excluded answers', () => {
    expect(buildLeadnodesPayload(pvLead({}, { project_slug: 'treppenlift', project_id: 'x' })).errors.product).toBeDefined();
    expect(buildLeadnodesPayload(pvLead({}, { postal_code: '' })).errors.zip).toBeDefined();
    expect(buildLeadnodesPayload(pvLead({}, { consent_verified: false })).errors.consent).toBeDefined();
    expect(buildLeadnodesPayload(pvLead({ answers: { pvIsOwner: 'Nein, Mieter (Ausschluss)' } })).errors.pvIsOwner).toContain('Mieter');
  });
});

describe('leadnodesWarnings', () => {
  it('reads warning messages from an error answer', () => {
    expect(
      leadnodesWarnings({ data: [{ type: 'warning', msg: ['The selected first name is invalid.', 'The phone field contains an invalid number.'] }] }),
    ).toEqual(['The selected first name is invalid.', 'The phone field contains an invalid number.']);
    expect(leadnodesWarnings({ lead_id: 1 })).toEqual([]);
  });
});

describe('Leadnodes for other products', () => {
  const tbLead = () =>
    pvLead(
      {
        hyperion: {
          liftTyp: 'SITZLIFT',
          zeitrahmen: 'SOFORT',
          eigentuemer: 'EIGENTUM',
          treppenform: 'KURVIG',
          etagen: 1,
          nutzergewicht: 85,
          besteErreichbarkeit: 'vormittags',
          notizen: 'Bitte vorher anrufen',
        },
      },
      { project_slug: 'treppenlift', project_name: 'Treppenlift', project_id: 'cccccccc-0000-0000-0000-000000000003' },
    );

  it('reads lead types from LEADNODES_LEAD_TYPES (JSON or slug:id list)', () => {
    expect(leadnodesLeadTypes('{"treppenlift": 701}')).toEqual({ photovoltaik: 668, treppenlift: 701 });
    expect(leadnodesLeadTypes('treppenlift:701, waermepumpe:702')).toEqual({ photovoltaik: 668, treppenlift: 701, waermepumpe: 702 });
    expect(leadnodesLeadTypes(undefined)).toEqual({ photovoltaik: 668 });
  });

  it('needs a configured lead type for Treppenlift', () => {
    expect(buildLeadnodesPayload(tbLead(), { photovoltaik: 668 }).errors.product).toContain('Treppenlift');
  });

  it('sends Treppenlift answers as readable text', () => {
    const { payload, errors } = buildLeadnodesPayload(tbLead(), { photovoltaik: 668, treppenlift: 701 });
    expect(errors).toEqual({});
    expect(payload!.lead_type_id).toBe(701);
    expect(payload!.custom_data.erreichbarkeit).toBe('vormittags');
    expect(payload!.custom_data['eigentümer']).toBe('Ja');
    expect(payload!.custom_data.info).toContain('Treppe: kurvig');
    expect(payload!.custom_data.info).toContain('Nutzergewicht: 85 kg');
    expect(payload!.custom_data.info).toContain('Bitte vorher anrufen');
    // PV-only fields are not sent for other products
    expect(payload!.custom_data.hausart).toBeUndefined();
  });
});

describe('Leadnodes callback time', () => {
  it('writes the callback wish in German date format', () => {
    const lead = pvLead(
      { hyperion: { rueckrufVon: '2026-12-01T10:00', rueckrufBis: '2026-12-01T12:00' } },
      { project_slug: 'treppenlift', project_name: 'Treppenlift' },
    );
    const { payload } = buildLeadnodesPayload(lead, { treppenlift: 701 });
    expect(payload!.custom_data.info).toContain('Rückrufwunsch: 01.12.2026 10:00 – 12:00');
  });
});

import {
  LeadnodesDeliveryService,
  leadnodesDailyCaps,
  leadnodesErrorText,
} from '../src/modules/marketplace/leadnodes-delivery.service.js';

describe('Leadnodes delivery service', () => {
  const realFetch = global.fetch;
  const env = { ...process.env };
  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...env };
  });

  it('limits Treppenlift to five leads per day by default', () => {
    expect(leadnodesDailyCaps(undefined)).toEqual({ treppenlift: 5 });
    expect(leadnodesDailyCaps('{"treppenlift":3,"photovoltaik":20}')).toEqual({ treppenlift: 3, photovoltaik: 20 });
  });

  it('explains 401/403/422 answers', () => {
    expect(leadnodesErrorText(401, {})).toContain('Token ungültig');
    expect(leadnodesErrorText(403, {})).toContain('Keine Berechtigung');
    expect(leadnodesErrorText(422, { message: 'invalid', errors: { phone: ['The phone field is invalid.'] } })).toBe(
      'Felder fehlerhaft (HTTP 422): The phone field is invalid.',
    );
  });

  it('sends the technical PV test lead exactly as Leadnodes described it', async () => {
    process.env.LEADNODES_TOKEN = 'abc|token';
    delete process.env.LEADNODES_API_TOKEN;
    const calls: any[] = [];
    global.fetch = (async (url: string, init: any) => {
      calls.push({ url, init });
      return { status: 201, ok: true, text: async () => JSON.stringify({ lead_id: 4711, message: 'Lead has been successfully saved.' }) };
    }) as any;
    const svc = new LeadnodesDeliveryService({ query: async () => ({ rows: [] }) } as any);

    expect((await svc.sendTestLead('11111111-1111-1111-1111-111111111111', { phone: '', email: 'x@y.de' })).ok).toBe(false);
    const res = await svc.sendTestLead('11111111-1111-1111-1111-111111111111', { phone: '+49 170 0000000', email: 'test@calendra.example' });
    expect(res).toMatchObject({ ok: true, leadId: 4711 });
    expect(calls[0].url).toBe('https://app.leadnodes.com/api/v2/lead');
    expect(calls[0].init.headers.Authorization).toBe('Bearer abc|token');
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({ lead_type_id: 668, first_name: 'Test', last_name: 'Calendra Group', zip_code: '04178', city: 'Leipzig' });
    expect(body.custom_data.info).toBe('Technischer Test – bitte nicht kontaktieren');
    expect(body.custom_data.record_file).toBeUndefined();
  });

  it('reads the lead types for the access check', async () => {
    process.env.LEADNODES_API_TOKEN = 't';
    global.fetch = (async (url: string) => {
      expect(url).toBe('https://app.leadnodes.com/api/v2/lead/types');
      return { status: 200, ok: true, text: async () => JSON.stringify({ data: [{ id: 668, name: 'Photovoltaik' }] }) };
    }) as any;
    const svc = new LeadnodesDeliveryService({ query: async () => ({ rows: [] }) } as any);
    const res = await svc.checkAccess('11111111-1111-1111-1111-111111111111');
    expect(res).toMatchObject({ ok: true, photovoltaik668: true, types: [{ id: 668, name: 'Photovoltaik' }] });
  });

  it('stops at the daily limit without calling Leadnodes', async () => {
    process.env.LEADNODES_API_TOKEN = 't';
    process.env.LEADNODES_LEAD_TYPES = '{"treppenlift":701}';
    let fetched = false;
    global.fetch = (async () => {
      fetched = true;
      return { status: 201, ok: true, text: async () => '{"lead_id":1}' };
    }) as any;
    const lead = { ...pvLead({}, { project_slug: 'treppenlift', project_name: 'Treppenlift' }) };
    const db = {
      query: async (sql: string) => (sql.includes('COUNT(*)') ? { rows: [{ n: 5 }] } : { rows: [lead] }),
    };
    const svc = new LeadnodesDeliveryService(db as any);
    const res = await svc.deliver('11111111-1111-1111-1111-111111111111', lead.id);
    expect(res.ok).toBe(false);
    expect(res.message).toContain('Tageslimit');
    expect(fetched).toBe(false);
  });
});
