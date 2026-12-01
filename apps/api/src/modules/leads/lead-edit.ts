import { normalizePhoneNumber } from '@linkora/shared';

/**
 * Manual lead editing ("Bearbeiten"): which fields may be changed and how they are validated.
 * Pure functions – the service applies the result to the database.
 */

/** Allowed values of the Treppenlift questionnaire (same codes the partner API uses). */
export const LEAD_ANSWER_OPTIONS: Record<string, string[]> = {
  anrede: ['HERR', 'FRAU'],
  liftTyp: ['SITZLIFT', 'PLATTFORMLIFT', 'HUBLIFT', 'UNBEKANNT'],
  zeitrahmen: ['SOFORT', 'M1_3', 'M3_6', 'M7_12', 'M12_PLUS', 'SPAETER', 'UNKLAR'],
  eigentuemer: ['EIGENTUM', 'MIETE'],
  haustyp: ['Einfamilienhaus', 'Zweifamilienhaus', 'Mehrfamilienhaus', 'Wohnung'],
  treppenform: ['GERADE', 'KURVIG', 'MEHRERE_ETAGEN', 'WENDELTREPPE', 'UNKLAR'],
  innenAussen: ['INNEN', 'AUSSEN', 'INNEN_UND_AUSSEN'],
  nutzer: ['SELBST', 'ANGEHOERIGER'],
  pflegegrad: ['KEIN', 'PG1', 'PG2', 'PG3', 'PG4', 'PG5', 'BEANTRAGT'],
};

/** Free-text answers (trimmed, length-limited). */
const FREE_TEXT_ANSWERS: Record<string, number> = { notizen: 2000, besteErreichbarkeit: 200 };

const CONTACT_FIELDS: Record<string, { column: string; max: number }> = {
  firstName: { column: 'first_name', max: 100 },
  lastName: { column: 'last_name', max: 100 },
  email: { column: 'email', max: 254 },
  street: { column: 'street', max: 200 },
  houseNumber: { column: 'house_number', max: 20 },
  postalCode: { column: 'postal_code', max: 5 },
  city: { column: 'city', max: 100 },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface LeadEditPlan {
  /** column -> new value */
  columns: Record<string, string | null>;
  /** questionnaire answers to merge into extra_data.hyperion (null removes) */
  answers: Record<string, string | number | null>;
  /** field -> { from, to } for the audit trail */
  changes: Record<string, { from: unknown; to: unknown }>;
  errors: Record<string, string>;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

export function planLeadEdit(current: any, body: any): LeadEditPlan {
  const plan: LeadEditPlan = { columns: {}, answers: {}, changes: {}, errors: {} };
  const input = body && typeof body === 'object' ? body : {};

  for (const [field, { column, max }] of Object.entries(CONTACT_FIELDS)) {
    if (!(field in input)) continue;
    const value = str(input[field]);
    if (value.length > max) {
      plan.errors[field] = `Höchstens ${max} Zeichen`;
      continue;
    }
    if ((field === 'firstName' || field === 'lastName') && !value) {
      plan.errors[field] = 'Darf nicht leer sein';
      continue;
    }
    if (field === 'email' && value && !EMAIL_RE.test(value)) {
      plan.errors.email = 'Keine gültige E-Mail-Adresse';
      continue;
    }
    if (field === 'postalCode' && value && !/^\d{5}$/.test(value)) {
      plan.errors.postalCode = 'PLZ muss 5 Ziffern haben';
      continue;
    }
    const next = field === 'email' ? value.toLowerCase() : value;
    const prev = current?.[column] ?? '';
    if (str(prev) !== next) {
      plan.columns[column] = next || null;
      plan.changes[field] = { from: prev || null, to: next || null };
    }
  }

  if ('phone' in input) {
    const raw = str(input.phone);
    const res = normalizePhoneNumber(raw, 'DE');
    if (!raw || !res.isValid) {
      plan.errors.phone = 'Keine gültige Telefonnummer';
    } else if (res.e164 !== current?.phone_e164) {
      plan.columns.phone_raw = raw;
      plan.columns.phone_e164 = res.e164;
      plan.columns.line_type = res.lineType;
      plan.changes.phone = { from: current?.phone_e164 || null, to: res.e164 };
    }
  }

  const currentAnswers = (current?.extra_data?.hyperion || {}) as Record<string, any>;
  const answersIn = input.answers && typeof input.answers === 'object' ? input.answers : {};
  for (const [key, raw] of Object.entries(answersIn)) {
    let next: string | number | null;
    if (key in LEAD_ANSWER_OPTIONS) {
      const v = str(raw);
      if (v && !LEAD_ANSWER_OPTIONS[key].includes(v)) {
        plan.errors[`answers.${key}`] = 'Ungültiger Wert';
        continue;
      }
      next = v || null;
    } else if (key === 'nutzergewicht') {
      // body weight of the person using the lift, in kg (needed for the lift's load class)
      const v = str(raw).replace(',', '.');
      const n = v ? Number(v) : NaN;
      if (v && (!Number.isFinite(n) || n < 20 || n > 300)) {
        plan.errors['answers.nutzergewicht'] = 'Gewicht in kg (20–300)';
        continue;
      }
      next = v ? Math.round(n) : null;
    } else if (key === 'etagen') {
      const v = str(raw);
      if (v && !/^\d{1,2}$/.test(v)) {
        plan.errors['answers.etagen'] = 'Anzahl Etagen als Zahl';
        continue;
      }
      next = v ? Number(v) : null;
    } else if (key in FREE_TEXT_ANSWERS) {
      const v = str(raw);
      if (v.length > FREE_TEXT_ANSWERS[key]) {
        plan.errors[`answers.${key}`] = `Höchstens ${FREE_TEXT_ANSWERS[key]} Zeichen`;
        continue;
      }
      next = v || null;
    } else {
      plan.errors[`answers.${key}`] = 'Unbekanntes Feld';
      continue;
    }
    const prev = currentAnswers[key] ?? null;
    if (str(prev) !== str(next)) {
      plan.answers[key] = next;
      plan.changes[`answers.${key}`] = { from: prev, to: next };
    }
  }

  return plan;
}
