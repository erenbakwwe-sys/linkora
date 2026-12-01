'use client';

import React, { useState } from 'react';
import { Save, X } from 'lucide-react';

/** Same codes as the API (apps/api/src/modules/leads/lead-edit.ts). */
const OPTIONS: Record<string, { value: string; label: string }[]> = {
  anrede: [
    { value: 'HERR', label: 'Herr' },
    { value: 'FRAU', label: 'Frau' },
  ],
  liftTyp: [
    { value: 'SITZLIFT', label: 'Sitzlift' },
    { value: 'PLATTFORMLIFT', label: 'Plattformlift' },
    { value: 'HUBLIFT', label: 'Hublift' },
    { value: 'UNBEKANNT', label: 'Weiß nicht' },
  ],
  zeitrahmen: [
    { value: 'SOFORT', label: 'Sofort' },
    { value: 'M1_3', label: '1 bis 3 Monate' },
    { value: 'M3_6', label: '4 bis 6 Monate' },
    { value: 'M7_12', label: '7 bis 12 Monate' },
    { value: 'M12_PLUS', label: 'Später als 12 Monate' },
    { value: 'SPAETER', label: 'Später (ungenau)' },
    { value: 'UNKLAR', label: 'Unklar' },
  ],
  eigentuemer: [
    { value: 'EIGENTUM', label: 'Eigentümer' },
    { value: 'MIETE', label: 'Mieter' },
  ],
  haustyp: [
    { value: 'Einfamilienhaus', label: 'Einfamilienhaus' },
    { value: 'Zweifamilienhaus', label: 'Zweifamilienhaus' },
    { value: 'Mehrfamilienhaus', label: 'Mehrfamilienhaus' },
    { value: 'Wohnung', label: 'Wohnung' },
  ],
  treppenform: [
    { value: 'GERADE', label: 'Gerade' },
    { value: 'KURVIG', label: 'Kurvig' },
    { value: 'MEHRERE_ETAGEN', label: 'Über mehrere Etagen' },
    { value: 'WENDELTREPPE', label: 'Wendeltreppe' },
    { value: 'UNKLAR', label: 'Unklar' },
  ],
  innenAussen: [
    { value: 'INNEN', label: 'Innen' },
    { value: 'AUSSEN', label: 'Außen' },
    { value: 'INNEN_UND_AUSSEN', label: 'Innen und außen' },
  ],
  nutzer: [
    { value: 'SELBST', label: 'Für sich selbst' },
    { value: 'ANGEHOERIGER', label: 'Für einen Angehörigen' },
  ],
  pflegegrad: [
    { value: 'KEIN', label: 'Kein Pflegegrad' },
    { value: 'PG1', label: 'Pflegegrad 1' },
    { value: 'PG2', label: 'Pflegegrad 2' },
    { value: 'PG3', label: 'Pflegegrad 3' },
    { value: 'PG4', label: 'Pflegegrad 4' },
    { value: 'PG5', label: 'Pflegegrad 5' },
    { value: 'BEANTRAGT', label: 'Beantragt' },
  ],
};

const ANSWER_LABELS: Record<string, string> = {
  anrede: 'Anrede',
  liftTyp: 'Lift-Typ',
  zeitrahmen: 'Wann wird der Lift benötigt?',
  eigentuemer: 'Eigentümer / Mieter',
  haustyp: 'Gebäudetyp',
  treppenform: 'Treppenform',
  innenAussen: 'Innen / außen',
  nutzer: 'Für wen?',
  pflegegrad: 'Pflegegrad',
};

const CONTACT: { key: string; column: string; label: string; type?: string }[] = [
  { key: 'firstName', column: 'first_name', label: 'Vorname' },
  { key: 'lastName', column: 'last_name', label: 'Nachname' },
  { key: 'email', column: 'email', label: 'E-Mail', type: 'email' },
  { key: 'phone', column: 'phone_e164', label: 'Telefon', type: 'tel' },
  { key: 'street', column: 'street', label: 'Straße' },
  { key: 'houseNumber', column: 'house_number', label: 'Hausnummer' },
  { key: 'postalCode', column: 'postal_code', label: 'PLZ' },
  { key: 'city', column: 'city', label: 'Ort' },
];

const inputCls =
  'w-full px-2.5 py-2 text-base sm:text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500';

interface Props {
  lead: any;
  showTreppenlift: boolean;
  alreadyDelivered: boolean;
  onCancel: () => void;
  onSaved: (message: string) => void;
}

export function LeadEditForm({ lead, showTreppenlift, alreadyDelivered, onCancel, onSaved }: Props) {
  const h = (lead?.extra_data?.hyperion || {}) as Record<string, any>;
  const [contact, setContact] = useState<Record<string, string>>(() =>
    Object.fromEntries(CONTACT.map((f) => [f.key, lead?.[f.column] ? String(lead[f.column]) : ''])),
  );
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(Object.keys(OPTIONS).map((k) => [k, h[k] ? String(h[k]) : ''])),
    etagen: h.etagen != null ? String(h.etagen) : '',
    nutzergewicht: h.nutzergewicht != null ? String(h.nutzergewicht) : '',
    besteErreichbarkeit: h.besteErreichbarkeit || '',
    notizen: h.notizen || '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const body: any = { ...contact };
      if (showTreppenlift) body.answers = answers;
      const res = await fetch(`/api/v1/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.errors) setErrors(data.errors);
        const msg = Array.isArray(data?.message) ? data.message[0] : data?.message;
        setFormError(res.status === 403 ? 'Keine Berechtigung zum Bearbeiten.' : msg || 'Speichern fehlgeschlagen.');
        return;
      }
      const n = data?.changes ? Object.keys(data.changes).length : 0;
      onSaved(data?.changed ? `${n} Änderung(en) gespeichert.` : 'Keine Änderungen.');
    } catch {
      setFormError('Speichern fehlgeschlagen (Netzwerk).');
    } finally {
      setSaving(false);
    }
  };

  const err = (k: string) => (errors[k] ? <p className="text-[11px] text-rose-600 mt-0.5">{errors[k]}</p> : null);

  return (
    <form onSubmit={save} className="bg-sky-50/60 rounded-xl p-4 border border-sky-200 space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-bold text-sky-700 uppercase tracking-wider">Lead bearbeiten</div>
        <button type="button" onClick={onCancel} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Abbrechen">
          <X className="w-4 h-4" />
        </button>
      </div>

      {alreadyDelivered && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
          Dieser Lead wurde bereits an Aroundhome übermittelt. Änderungen werden nur hier gespeichert und nicht
          automatisch nachgesendet.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {CONTACT.map((f) => (
          <label key={f.key} className="block">
            <span className="text-[11px] font-semibold text-slate-600">{f.label}</span>
            <input
              type={f.type || 'text'}
              value={contact[f.key]}
              onChange={(e) => setContact((c) => ({ ...c, [f.key]: e.target.value }))}
              className={inputCls}
              inputMode={f.key === 'postalCode' ? 'numeric' : undefined}
            />
            {err(f.key)}
          </label>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        Nur Angaben eintragen, die der Kunde selbst gemacht hat. Jede Änderung wird mit Benutzer und Zeit protokolliert.
      </p>

      {showTreppenlift && (
        <div className="space-y-3 pt-1">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Treppenlift-Angaben</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Object.keys(OPTIONS).map((k) => (
              <label key={k} className="block">
                <span className="text-[11px] font-semibold text-slate-600">{ANSWER_LABELS[k]}</span>
                <select
                  value={answers[k]}
                  onChange={(e) => setAnswers((a) => ({ ...a, [k]: e.target.value }))}
                  className={inputCls}
                >
                  <option value="">— nicht angegeben —</option>
                  {OPTIONS[k].map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {err(`answers.${k}`)}
              </label>
            ))}
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Gewicht des Nutzers (kg)</span>
              <input
                inputMode="numeric"
                placeholder="z. B. 85"
                value={answers.nutzergewicht}
                onChange={(e) => setAnswers((a) => ({ ...a, nutzergewicht: e.target.value }))}
                className={inputCls}
              />
              {err('answers.nutzergewicht')}
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Anzahl Etagen</span>
              <input
                inputMode="numeric"
                value={answers.etagen}
                onChange={(e) => setAnswers((a) => ({ ...a, etagen: e.target.value }))}
                className={inputCls}
              />
              {err('answers.etagen')}
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-slate-600">Beste Erreichbarkeit</span>
              <input
                value={answers.besteErreichbarkeit}
                onChange={(e) => setAnswers((a) => ({ ...a, besteErreichbarkeit: e.target.value }))}
                className={inputCls}
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Notizen</span>
            <textarea
              rows={3}
              value={answers.notizen}
              onChange={(e) => setAnswers((a) => ({ ...a, notizen: e.target.value }))}
              className={inputCls}
            />
            {err('answers.notizen')}
          </label>
        </div>
      )}

      {formError && <p className="text-xs font-semibold text-rose-600">{formError}</p>}

      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100">
          Abbrechen
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Speichert…' : 'Speichern'}
        </button>
      </div>
    </form>
  );
}
