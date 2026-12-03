/**
 * Builds the Leadnodes lead payload (POST https://app.leadnodes.com/api/v2/lead) for the
 * Photovoltaik lead type (ID 668, short code PV).
 *
 * Leadnodes only accepts fixed values for its select fields, so answers from our PV questionnaire
 * are mapped onto those values. Anything that cannot be mapped without guessing goes into the
 * free-text `info` field instead. Pure function: missing data is reported as errors, never filled
 * with placeholder values.
 */

export const LEADNODES_PV_LEAD_TYPE_ID = 668;

const PV_PROJECT_ID = 'cccccccc-0000-0000-0000-000000000001';

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());

export interface LeadnodesPayload {
  lead_type_id: number;
  gender?: 'm' | 'f';
  first_name: string;
  last_name: string;
  street_no: string;
  zip_code: string;
  city: string;
  country_code: string;
  phone: string;
  email?: string;
  uuid: string;
  custom_data: Record<string, string>;
}

/** Allowed Stromverbrauch values: 1000 … 12000 in steps of 500, or "Mehr als 12000". */
export function leadnodesStromverbrauch(raw: string): string | null {
  const digits = raw.replace(/\./g, '').replace(/,\d+/, '').match(/\d{3,6}/);
  if (!digits) return null;
  const kwh = Number(digits[0]);
  if (!Number.isFinite(kwh) || kwh <= 0) return null;
  if (kwh > 12000) return 'Mehr als 12000';
  const stepped = Math.min(12000, Math.max(1000, Math.round(kwh / 500) * 500));
  return String(stepped);
}

const DACHFLAECHE_STEPS = [40, 45, 50, 55, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 220, 240, 260, 280, 300, 350, 400, 500, 600, 700, 800];

/** Allowed Dachfläche values: "Bis 30qm" or one of the m² steps (nearest step, rounded down). */
export function leadnodesDachflaeche(raw: string): string | null {
  const m = raw.replace(',', '.').match(/\d+(\.\d+)?/);
  if (!m) return null;
  const qm = Number(m[0]);
  if (!Number.isFinite(qm) || qm <= 0) return null;
  if (qm <= 30) return 'Bis 30qm';
  if (qm < 40) return '30 bis 100 qm';
  let best = DACHFLAECHE_STEPS[0];
  for (const step of DACHFLAECHE_STEPS) if (step <= qm) best = step;
  return String(best);
}

export function leadnodesHausart(raw: string): string | null {
  const v = raw.toLowerCase();
  if (v.includes('einfam') || v.includes('zweifam') || v.includes('efh') || v.includes('zfh')) return 'Ein-Zweifamilienhaus';
  if (v.includes('mehrfam') || v.includes('mfh')) return 'Mehrfamilienhaus';
  if (v.includes('gewerbe') || v.includes('halle') || v.includes('firma')) return 'Firmengebäude';
  if (v.includes('frei')) return 'Freilandfläche';
  return raw ? 'Sonstiges' : null;
}

export function leadnodesDachart(raw: string): string | null {
  const v = raw.toLowerCase();
  if (v.includes('sattel')) return 'Satteldach';
  if (v.includes('pult')) return 'Pultdach';
  if (v.includes('flach')) return 'Flachdach';
  return raw ? 'Sonstiges' : null;
}

export function leadnodesDacheindeckung(raw: string): string | null {
  const v = raw.toLowerCase();
  if (v.includes('ziegel') || v.includes('pfanne')) return 'Ziegel';
  if (v.includes('schiefer')) return 'Schiefer';
  if (v.includes('blech') || v.includes('metall')) return 'Blech';
  if (v.includes('kies')) return 'Kies';
  if (v.includes('pappe') || v.includes('bitumen')) return 'Dachpappe';
  return raw ? 'Sonstiges' : null;
}

export function leadnodesUmsetzung(raw: string): string | null {
  const v = raw.toLowerCase();
  if (v.includes('umgehend') || v.includes('sofort')) return 'Umgehend';
  if (v.includes('1-3') || v.includes('1 - 3') || v.includes('1 bis 3')) return 'In 1 - 3 Monaten';
  if (v.includes('3-6') || v.includes('3 - 6') || v.includes('3 bis 6')) return 'In 3 - 6 Monaten';
  if (v.includes('6-12') || v.includes('6 - 12') || v.includes('länger') || v.includes('12')) return 'Länger als 6 Monate';
  return null;
}

export function leadnodesJaNein(raw: string, allowUnknown = false): string | null {
  const v = raw.toLowerCase();
  if (v.startsWith('ja')) return 'Ja';
  if (v.startsWith('nein')) return 'Nein';
  if (allowUnknown && (v.includes('weiß nicht') || v.includes('weiss nicht') || v.includes('unklar'))) return 'Weiß nicht';
  return null;
}

/** Answers marked "(Ausschluss)" in the PV questionnaire: these leads are not sent. */
const EXCLUSIONS: [string, RegExp, string][] = [
  ['pvIsOwner', /mieter/i, 'Interessent ist Mieter (kein Eigentümer)'],
  ['pvRoofCover', /reet|stroh/i, 'Reet-/Strohdach'],
  ['pvRoofCover', /asbest|eternit/i, 'Asbest-/Welleternitdach'],
];

/** Questionnaire answers by question code: extra_data.answers first, then formattedAnswers. */
function collectAnswers(extra: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(extra.formattedAnswers)) {
    for (const a of extra.formattedAnswers) {
      if (a?.question_code && s(a.value_raw)) out[a.question_code] = s(a.value_raw);
    }
  }
  if (extra.answers && typeof extra.answers === 'object') {
    for (const [k, v] of Object.entries(extra.answers)) if (s(v)) out[k] = s(v);
  }
  return out;
}

export function isPhotovoltaikLead(lead: any): boolean {
  return s(lead?.project_slug) === 'photovoltaik' || s(lead?.project_id) === PV_PROJECT_ID;
}

export function buildLeadnodesPayload(
  lead: any,
): { payload: LeadnodesPayload | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const extra = (lead?.extra_data || {}) as Record<string, any>;

  if (!isPhotovoltaikLead(lead)) {
    errors.product = `Leadnodes nimmt nur Photovoltaik-Leads an (Projekt: ${lead?.project_name || '?'})`;
  }

  const first = s(lead?.first_name);
  const last = s(lead?.last_name);
  const phone = s(lead?.phone_e164 || lead?.phone_raw);
  const zip = s(lead?.postal_code);
  const city = s(lead?.city);
  const street = [s(lead?.street), s(lead?.house_number)].filter(Boolean).join(' ');
  if (!first) errors.first_name = 'Vorname fehlt';
  if (!last) errors.last_name = 'Nachname fehlt';
  if ((phone.match(/\d/g) || []).length < 6) errors.phone = 'Telefonnummer fehlt';
  if (!/^\d{5}$/.test(zip)) errors.zip = 'PLZ fehlt oder ist ungültig';
  if (!city) errors.city = 'Ort fehlt';
  if (!street) errors.street = 'Straße fehlt';
  if (lead?.consent_verified !== true) errors.consent = 'Keine nachgewiesene Einwilligung';
  if (lead?.dnc_flag === true) errors.dnc = 'Kunde steht auf der Sperrliste (DNC)';

  const a = collectAnswers(extra);
  for (const [key, re, why] of EXCLUSIONS) {
    if (a[key] && re.test(a[key])) errors[key] = `Ausschlusskriterium: ${why}`;
  }

  if (Object.keys(errors).length > 0) return { payload: null, errors };

  const custom: Record<string, string> = {};
  const info: string[] = [];
  const put = (field: string, value: string | null, source?: string, label?: string) => {
    if (value) custom[field] = value;
    // keep the exact answer when the Leadnodes value is only an approximation
    if (source && label && value && value !== source && !['Ja', 'Nein'].includes(value)) info.push(`${label}: ${source}`);
  };

  if (a.pvInstallLocation) put('hausart', leadnodesHausart(a.pvInstallLocation), a.pvInstallLocation, 'Objekt');
  if (a.pvRoofShape) put('dachart', leadnodesDachart(a.pvRoofShape), a.pvRoofShape, 'Dachform');
  if (a.pvRoofArea) put('dachfläche', leadnodesDachflaeche(a.pvRoofArea), a.pvRoofArea, 'Dachfläche');
  if (a.pvRoofCover) put('dacheindeckung', leadnodesDacheindeckung(a.pvRoofCover), a.pvRoofCover, 'Dacheindeckung');
  if (a.pvPowerConsumption) put('stromverbrauch', leadnodesStromverbrauch(a.pvPowerConsumption), a.pvPowerConsumption, 'Stromverbrauch');
  if (a.pvInstallTime) {
    const u = leadnodesUmsetzung(a.pvInstallTime);
    if (u) custom.umsetzung = u;
    else info.push(`Umsetzung: ${a.pvInstallTime}`);
  }
  if (a.pvBatteryStorage) {
    const v = a.pvBatteryStorage.toLowerCase().includes('beratung') ? 'Weiß nicht' : leadnodesJaNein(a.pvBatteryStorage, true);
    put('stromspeicher', v, a.pvBatteryStorage, 'Stromspeicher');
  }
  if (a.pvRoofAge) {
    custom['dach_älter_als_30_jahre'] = /über 30|ueber 30|> ?30/i.test(a.pvRoofAge) ? 'Ja' : 'Nein';
    info.push(`Dachalter: ${a.pvRoofAge}`);
  }
  if (a.pvRoofOrientation) custom.dachausrichtung = a.pvRoofOrientation;
  if (a.pvIsOwner) custom['eigentümer'] = a.pvIsOwner;
  if (a.pvAvailability) custom.erreichbarkeit = a.pvAvailability;
  if (a.pvFinancing) info.push(`Finanzierung: ${a.pvFinancing}`);

  const notes = s(extra.notes || extra.notiz);
  if (notes) info.push(notes);
  if (info.length) custom.info = info.join(' | ').slice(0, 2000);

  const recordingUrl = s(extra.recordingUrl || lead?.audio_recording_url);
  if (/^https?:\/\//i.test(recordingUrl)) custom.record_file = recordingUrl;

  const anrede = s(extra.anrede || extra.hyperion?.anrede).toLowerCase();
  const payload: LeadnodesPayload = {
    lead_type_id: LEADNODES_PV_LEAD_TYPE_ID,
    ...(anrede.startsWith('herr') ? { gender: 'm' as const } : anrede.startsWith('frau') ? { gender: 'f' as const } : {}),
    first_name: first,
    last_name: last,
    street_no: street,
    zip_code: zip,
    city,
    country_code: 'DE',
    phone,
    ...(s(lead?.email) ? { email: s(lead.email) } : {}),
    uuid: s(lead.id),
    custom_data: custom,
  };
  return { payload, errors: {} };
}
