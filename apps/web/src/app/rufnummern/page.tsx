'use client';

import { SkeletonCard, SkeletonRows } from '@/components/ui/Skeleton';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { MfaRequiredNotice } from '@/components/shell/MfaRequiredNotice';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';
import { Kind, REQ_TEXT, UI } from './requirementTexts';
import { SipCard } from './SipCard';
import { AlertCircle, PhoneCall, Save, Search, ShoppingCart, Trash2, X } from 'lucide-react';

const eur = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined ? '–' : new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: 4 }).format(Number(n));
const ct = (n: number | null | undefined) => (n === null || n === undefined ? '–' : `${(Number(n) * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} ct`);
const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '–');
const pretty = (e164: string) => e164.replace(/^\+49(\d{2,4}?)(\d+)$/, (_, a, b) => `+49 ${a} ${b}`);

async function api(url: string, method = 'GET', body?: any) {
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error((Array.isArray(d?.message) ? d.message[0] : d?.message) || `HTTP ${res.status}`);
  return d;
}

/** Area codes of the larger German cities (national destination codes without the 0). */
const CITIES: [string, string][] = [
  ['30', 'Berlin'],
  ['40', 'Hamburg'],
  ['89', 'München'],
  ['221', 'Köln'],
  ['69', 'Frankfurt am Main'],
  ['711', 'Stuttgart'],
  ['211', 'Düsseldorf'],
  ['231', 'Dortmund'],
  ['201', 'Essen'],
  ['341', 'Leipzig'],
  ['421', 'Bremen'],
  ['351', 'Dresden'],
  ['511', 'Hannover'],
  ['911', 'Nürnberg'],
];
const TYPE_LABEL: Record<string, string> = { local: 'Ortsnetz', national: 'National (032)', mobile: 'Mobil' };
const STATUS: Record<string, [string, string]> = {
  PENDING: ['in Bearbeitung', 'bg-amber-100 text-amber-800'],
  ACTIVE: ['aktiv', 'bg-emerald-100 text-emerald-800'],
  FAILED: ['fehlgeschlagen', 'bg-rose-100 text-rose-700'],
  RELEASED: ['gekündigt', 'bg-slate-100 text-slate-500'],
};
const card = 'bg-white rounded-xl border border-slate-200 shadow-sm';
const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm';

// ------------------------------------------------------------------ purchase dialog

function PurchaseDialog({ number, type, areaCode, onClose, onDone }: { number: any; type: string; areaCode: string; onClose: () => void; onDone: (msg: string) => void }) {
  const { locale } = useI18n();
  const lang = (['de', 'tr', 'en'].includes(locale) ? locale : 'de') as 'de' | 'tr' | 'en';
  const ui = UI[lang];
  const [req, setReq] = useState<any>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/telephony/shop/requirements?type=${type}`)
      .then((d) => {
        setReq(d);
        const a: Record<string, any> = {};
        for (const f of d.fields) {
          if (f.type === 'address') a[f.id] = { ...d.saved.address };
          if (f.kind === 'contact') {
            const prev = String(d.saved.textual?.[f.id] || '');
            const m = prev.match(/Contact: (.*?) \| Business: (.*?) \| Phone: (.*)$/);
            a[f.id] = m
              ? { name: m[1], business: m[2] === 'N/A' ? '' : m[2], phone: m[3] }
              : { name: '', business: d.saved.address?.business_name || '', phone: '' };
          } else if (f.type === 'textual') a[f.id] = d.saved.textual?.[f.id] || '';
        }
        setAnswers(a);
      })
      .catch((e) => setError(e.message));
  }, [type]);

  const file = (id: string, f?: File | null) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return setError(ui.tooBig);
    const r = new FileReader();
    r.onload = () => setAnswers((a) => ({ ...a, [id]: { filename: f.name, base64: String(r.result).split(',')[1] || '' } }));
    r.readAsDataURL(f);
  };

  const template = async () => {
    const res = await fetch(`/api/telephony/shop/declaration?ndc=${encodeURIComponent(areaCode)}&number=${encodeURIComponent(number.phoneNumber)}`);
    if (!res.ok) return setError(`HTTP ${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Erklaerung-Ortsbezug.pdf';
    a.click();
    URL.revokeObjectURL(url);
  };

  const buy = async () => {
    setBusy(true);
    setError('');
    // contact details go to the carrier in its expected format
    const payload: Record<string, any> = { ...answers };
    for (const f of req?.fields || []) {
      if (f.kind === 'contact') {
        const c = answers[f.id] || {};
        payload[f.id] = c.name && c.phone ? `Contact: ${c.name} | Business: ${c.business || 'N/A'} | Phone: ${c.phone}` : '';
      }
    }
    try {
      const d = await api('/api/telephony/shop/purchase', 'POST', { phoneNumber: number.phoneNumber, type, answers: payload });
      onDone(
        d.status === 'ACTIVE'
          ? `${pretty(d.phoneNumber)} ist aktiv.`
          : `${pretty(d.phoneNumber)} ist bestellt – die Angaben werden geprüft (meist 1–3 Werktage).`,
      );
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  const total = Number(number.monthlyPriceEur || 0) + Number(number.setupPriceEur || 0);
  const text = (f: any) => REQ_TEXT[(f.kind as Kind) || 'other']?.[lang] || REQ_TEXT.other[lang];
  return (
    <div className="modal-overlay fixed inset-0 z-[150] bg-slate-950/50 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-lg font-black text-slate-900">{pretty(number.phoneNumber)}</div>
            <div className="text-xs text-slate-500">
              {TYPE_LABEL[type] || type}
              {number.locality ? ` · ${number.locality}` : ''}
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 text-sm space-y-1">
          <div className="flex justify-between">
            <span>{ui.monthly}</span>
            <b>{eur(number.monthlyPriceEur)}</b>
          </div>
          {Number(number.setupPriceEur) > 0 && (
            <div className="flex justify-between">
              <span>{ui.setup}</span>
              <b>{eur(number.setupPriceEur)}</b>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-1">
            <span>{ui.now}</span>
            <b>{eur(total)}</b>
          </div>
        </div>
        <p className="text-xs text-slate-500">{ui.intro}</p>
        {!req && !error && <p className="text-sm text-slate-400">{ui.loading}</p>}
        {req?.fields.map((f: any) => (
          <div key={f.id} className="space-y-1.5 rounded-xl border border-slate-100 p-3">
            <div className="text-sm font-semibold text-slate-800">{text(f).title}</div>
            <div className="text-[11px] text-slate-500 leading-relaxed">{text(f).help}</div>
            {f.kind === 'contact' && (
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['name', ui.name, 2],
                  ['business', ui.business, 1],
                  ['phone', ui.phone, 1],
                ].map(([k, label, span]) => (
                  <input
                    key={k as string}
                    placeholder={label as string}
                    value={answers[f.id]?.[k as string] || ''}
                    onChange={(e) => setAnswers({ ...answers, [f.id]: { ...answers[f.id], [k as string]: e.target.value } })}
                    className={`${input} ${span === 2 ? 'col-span-2' : ''}`}
                  />
                ))}
              </div>
            )}
            {f.type === 'address' && (
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['business_name', ui.company, 2],
                  ['first_name', ui.first, 1],
                  ['last_name', ui.last, 1],
                  ['street_address', ui.street, 2],
                  ['postal_code', ui.zip, 1],
                  ['locality', ui.city, 1],
                ].map(([k, label, span]) => (
                  <input
                    key={k as string}
                    placeholder={label as string}
                    value={answers[f.id]?.[k as string] || ''}
                    onChange={(e) => setAnswers({ ...answers, [f.id]: { ...answers[f.id], [k as string]: e.target.value } })}
                    className={`${input} ${span === 2 ? 'col-span-2' : ''}`}
                  />
                ))}
                {type === 'local' && <div className="col-span-2 text-[11px] text-amber-700">{ui.localHint}</div>}
              </div>
            )}
            {f.type === 'document' && (
              <div className="space-y-1">
                {f.kind === 'local_form' && (
                  <button type="button" onClick={template} className="text-xs font-semibold text-sky-700 hover:underline">
                    ↓ {ui.template}
                  </button>
                )}
                <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => file(f.id, e.target.files?.[0])} className="block text-sm" />
                {answers[f.id]?.filename && <div className="text-[11px] text-emerald-700">✓ {answers[f.id].filename}</div>}
                {text(f).example && (
                  <div className="text-[11px] text-slate-400">
                    {ui.example} {text(f).example}
                  </div>
                )}
              </div>
            )}
            {f.type === 'textual' && f.kind !== 'contact' && (
              <input value={answers[f.id] || ''} placeholder={text(f).example || ''} onChange={(e) => setAnswers({ ...answers, [f.id]: e.target.value })} className={input} />
            )}
          </div>
        ))}
        {error && (
          <div className="flex items-start gap-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-2 text-sm text-slate-500">
            {ui.cancel}
          </button>
          <button disabled={busy || !req} onClick={buy} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white">
            <ShoppingCart className="w-4 h-4" /> {busy ? ui.ordering : `${ui.order} (${eur(total)})`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ company view: own numbers + shop

function Shop({ isPlatformView = false }: { isPlatformView?: boolean }) {
  const [prices, setPrices] = useState<any>(null);
  const [numbers, setNumbers] = useState<any[] | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [type, setType] = useState('local');
  const [ndc, setNdc] = useState('30');
  const [customNdc, setCustomNdc] = useState('');
  const [contains, setContains] = useState('');
  const [results, setResults] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [buying, setBuying] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () => {
    api('/api/telephony/numbers').then(setNumbers).catch((e) => setMsg({ ok: false, text: e.message }));
  };
  useEffect(() => {
    api('/api/telephony/prices')
      .then((p) => {
        setPrices(p);
        if (p.numberTypes?.length && !p.numberTypes.includes('local')) setType(p.numberTypes[0]);
      })
      .catch(() => undefined);
    api('/api/users')
      .then((u) => setUsers((Array.isArray(u) ? u : []).filter((x: any) => x.isActive)))
      .catch(() => undefined);
    load();
  }, []);

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSearching(true);
    setMsg(null);
    try {
      const code = customNdc.trim() || ndc;
      const d = await api(`/api/telephony/shop/search?type=${type}&ndc=${type === 'local' ? code : ''}&contains=${encodeURIComponent(contains)}`);
      setResults(d.numbers);
    } catch (err: any) {
      setResults(null);
      setMsg({ ok: false, text: err.message });
    } finally {
      setSearching(false);
    }
  };

  const assign = async (n: any, userId: string) => {
    try {
      await api(`/api/telephony/numbers/${n.id}/assign`, 'PATCH', { userId: userId || null });
      load();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };
  const release = async (n: any) => {
    if (!window.confirm(`${pretty(n.phoneNumber)} kündigen? Die Nummer geht an den Anbieter zurück; der laufende Monat wird nicht erstattet.`)) return;
    try {
      await api(`/api/telephony/numbers/${n.id}`, 'DELETE');
      setMsg({ ok: true, text: 'Nummer gekündigt.' });
      load();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  return (
    <div className="space-y-5">
      {prices && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 stagger-items">
          {[
            ['Rufnummer / Monat', prices.numberMonthlyEur === null ? 'noch kein Preis' : eur(prices.numberMonthlyEur)],
            ['Einrichtung', eur(prices.numberSetupEur)],
            ['Minute Festnetz', ct(prices.minute?.landline)],
            ['Minute Mobilfunk', ct(prices.minute?.mobile)],
          ].map(([k, v]) => (
            <div key={k} className={`${card} card-hover p-4`}>
              <div className="text-xs text-slate-500">{k}</div>
              <div className="text-xl font-black text-slate-900">{v}</div>
            </div>
          ))}
        </div>
      )}
      {msg && (
        <div className={`notice-in text-sm rounded-lg px-3 py-2 border ${msg.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-200' : 'text-rose-700 bg-rose-50 border-rose-200'}`}>{msg.text}</div>
      )}

      {!isPlatformView && <SipCard />}

      <div className={`${card} overflow-x-auto`}>
        <div className="px-4 py-3 border-b font-bold text-slate-900">Ihre Rufnummern</div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Nummer</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Agent (Anrufer-ID)</th>
              <th className="px-4 py-2">Monatlich</th>
              <th className="px-4 py-2">Nächste Abbuchung</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {numbers === null && <SkeletonRows rows={2} cols={6} />}
            {numbers?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">Noch keine eigenen Nummern – unten eine aussuchen.</td>
              </tr>
            )}
            {numbers?.map((n) => (
              <tr key={n.id} className="border-t border-slate-100">
                <td className="px-4 py-2">
                  <div className="font-semibold font-mono">{pretty(n.phoneNumber)}</div>
                  <div className="text-[11px] text-slate-400">
                    {TYPE_LABEL[n.type] || n.type}
                    {n.locality ? ` · ${n.locality}` : ''}
                  </div>
                </td>
                <td className="px-4 py-2">
                  <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS[n.status]?.[1] || ''}`}>
                    {n.status === 'PENDING' && <span className="soft-ping w-1.5 h-1.5 rounded-full bg-amber-500" />}
                    {STATUS[n.status]?.[0] || n.status}
                  </span>
                  {n.statusDetail && <div className="text-[11px] text-slate-500 mt-0.5">{n.statusDetail}</div>}
                </td>
                <td className="px-4 py-2">
                  {n.status === 'ACTIVE' ? (
                    <select value={n.assignedUserId || ''} onChange={(e) => assign(n, e.target.value)} className="rounded border border-slate-200 px-2 py-1 text-sm">
                      <option value="">– niemand –</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    '–'
                  )}
                </td>
                <td className="px-4 py-2 tabular-nums">{eur(n.monthlyPriceEur)}</td>
                <td className="px-4 py-2">{n.status === 'ACTIVE' ? fmtDate(n.nextBillingAt) : '–'}</td>
                <td className="px-4 py-2 text-right">
                  {n.status === 'ACTIVE' && (
                    <button onClick={() => release(n)} className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                      <Trash2 className="w-3.5 h-3.5" /> Kündigen
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={search} className={`${card} p-5 space-y-3`}>
        <div className="font-bold text-slate-900">Neue Nummer aussuchen</div>
        <div className="flex flex-wrap items-end gap-3">
          {(prices?.numberTypes || ['local']).length > 1 && (
            <label className="text-xs font-semibold text-slate-600 space-y-1">
              <span className="block">Art</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                {(prices?.numberTypes || ['local']).map((t: string) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t] || t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {type === 'local' && (
            <>
              <label className="text-xs font-semibold text-slate-600 space-y-1">
                <span className="block">Stadt</span>
                <select value={ndc} onChange={(e) => setNdc(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  {CITIES.map(([code, city]) => (
                    <option key={code} value={code}>
                      {city} (0{code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600 space-y-1">
                <span className="block">oder Vorwahl</span>
                <input value={customNdc} onChange={(e) => setCustomNdc(e.target.value)} placeholder="z. B. 0621" className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </label>
            </>
          )}
          <label className="text-xs font-semibold text-slate-600 space-y-1">
            <span className="block">enthält (optional)</span>
            <input value={contains} onChange={(e) => setContains(e.target.value)} placeholder="z. B. 777" className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          </label>
          <button disabled={searching} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            <Search className="w-4 h-4" /> {searching ? 'Sucht…' : 'Suchen'}
          </button>
        </div>
        {results && results.length === 0 && <p className="text-sm text-slate-500">Keine freien Nummern gefunden – andere Vorwahl versuchen.</p>}
        {results && results.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 stagger-items">
            {results.map((n) => (
              <div key={n.phoneNumber} className="card-hover flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2">
                <div>
                  <div className="font-mono font-semibold">{pretty(n.phoneNumber)}</div>
                  <div className="text-[11px] text-slate-500">
                    {eur(n.monthlyPriceEur)} / Monat{n.locality ? ` · ${n.locality}` : ''}
                    {n.cost && (
                      <span className="text-slate-400">
                        {' '}
                        · Einkauf {n.cost.monthly ?? '–'} {n.cost.currency || ''}
                      </span>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => setBuying(n)} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white">
                  Kaufen
                </button>
              </div>
            ))}
          </div>
        )}
      </form>
      {buying && (
        <PurchaseDialog
          number={buying}
          type={type}
          areaCode={(customNdc.trim() || ndc).replace(/\D/g, '').replace(/^0+/, '')}
          onClose={() => setBuying(null)}
          onDone={(text) => {
            setBuying(null);
            setResults(null);
            setMsg({ ok: true, text });
            load();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ platform: prices & margin

function Settings() {
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api('/api/telephony/platform/settings')
      .then(setS)
      .catch((e) => setMsg({ ok: false, text: e.message }));
  }, []);
  if (!s) return msg ? <div className={`${card} p-5 text-sm text-rose-600`}>{msg.text}</div> : <SkeletonCard lines={4} />;
  const num = (v: any) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
  const set = (path: string[], v: string) => {
    const next = JSON.parse(JSON.stringify(s));
    let o = next;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path[path.length - 1]] = v;
    setS(next);
  };
  const field = (label: string, path: string[], hint?: string) => {
    let v: any = s;
    for (const k of path) v = v?.[k];
    return (
      <label className="text-xs font-semibold text-slate-600 space-y-1">
        <span className="block">{label}</span>
        <input value={num(v)} onChange={(e) => set(path, e.target.value)} className={input} inputMode="decimal" />
        {hint && <span className="block font-normal text-[11px] text-slate-400">{hint}</span>}
      </label>
    );
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setS(await api('/api/telephony/platform/settings', 'PUT', s));
      setMsg({ ok: true, text: 'Gespeichert.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  return (
    <form onSubmit={save} className={`${card} p-5 space-y-5`}>
      <div>
        <div className="font-bold text-slate-900">Verkaufspreise (für die Firmen)</div>
        <p className="text-xs text-slate-500">Gelten für alle Firmen; für einzelne Firmen unten unter „Marge“ abweichend einstellbar.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {field('Rufnummer pro Monat (€)', ['numberMonthlyEur'], 'leer = Shop geschlossen')}
        {field('Einrichtung einmalig (€)', ['numberSetupEur'])}
        {field('Minute Festnetz (€)', ['minuteSell', 'landline'], 'z. B. 0,03')}
        {field('Minute Mobilfunk (€)', ['minuteSell', 'mobile'], 'z. B. 0,09')}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        Nummernarten im Shop:
        {['local', 'national', 'mobile'].map((t) => (
          <label key={t} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={(s.numberTypes || []).includes(t)}
              onChange={(e) => setS({ ...s, numberTypes: e.target.checked ? [...(s.numberTypes || []), t] : (s.numberTypes || []).filter((x: string) => x !== t) })}
            />
            {TYPE_LABEL[t]}
          </label>
        ))}
      </div>
      <div>
        <div className="font-bold text-slate-900">Einkaufspreise (für die Marge)</div>
        <p className="text-xs text-slate-500">Minutenpreise aus Ihrem Telnyx-Tarif. Nummern-Einkaufspreise kommen automatisch von Telnyx.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {field('Einkauf Minute Festnetz', ['minuteCost', 'landline'])}
        {field('Einkauf Minute Mobilfunk', ['minuteCost', 'mobile'])}
        {field('Kurs: EUR je USD', ['eurPerUsd'], 'Telnyx rechnet in USD ab')}
        {field('SIP sperren unter (€)', ['blockBelowEur'], 'Guthaben + Kreditlinie; 0 = bei leerem Guthaben')}
      </div>
      <div className="flex items-center gap-3">
        <button className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          <Save className="w-4 h-4" /> Speichern
        </button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</span>}
      </div>
    </form>
  );
}

function Margin() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const load = () =>
    api(`/api/telephony/platform/report?month=${month}`)
      .then((x) => {
        setD(x);
        setErr('');
      })
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, [month]);
  const editPrices = async (c: any) => {
    const p = await api(`/api/telephony/platform/companies/${c.tenantId}/prices`).catch(() => null);
    const ask = (label: string, v: any) => window.prompt(`${c.company}: ${label} (leer = Standard)`, v === null || v === undefined ? '' : String(v).replace('.', ','));
    const number = ask('Rufnummer pro Monat (€)', p?.numberMonthlyEur);
    if (number === null) return;
    const landline = ask('Minute Festnetz (€)', p?.minute?.landline);
    if (landline === null) return;
    const mobile = ask('Minute Mobilfunk (€)', p?.minute?.mobile);
    if (mobile === null) return;
    try {
      await api(`/api/telephony/platform/companies/${c.tenantId}/prices`, 'PATCH', { numberMonthly: number, minuteLandline: landline, minuteMobile: mobile });
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <div className="space-y-4">
      <MfaRequiredNotice />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        Monat <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded border border-slate-200 px-2 py-1" />
        <button
          onClick={async () => {
            try {
              const r = await api('/api/telephony/platform/calls/sync', 'POST');
              setErr('');
              window.alert(`${r.read} Gesprächsdatensätze gelesen, ${r.billed} neu abgerechnet.`);
              load();
            } catch (e: any) {
              setErr(e.message);
            }
          }}
          className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Gespräche jetzt abrufen
        </button>
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {!d && !err && <SkeletonCard lines={3} />}
      {d && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 stagger-items">
            {[
              ['Aktive Nummern', String(d.totals.activeNumbers)],
              ['Nummern: Umsatz / Einkauf (Monat)', `${eur(d.totals.numberRevenueMonthly)} / ${eur(d.totals.numberCostMonthly)}`],
              ['Minuten: Umsatz / Einkauf', `${eur(d.totals.minuteRevenue)} / ${eur(d.totals.minuteCost)}`],
              ['Marge', eur(d.totals.margin)],
            ].map(([k, v]) => (
              <div key={k} className={`${card} card-hover p-4`}>
                <div className="text-xs text-slate-500">{k}</div>
                <div className="text-lg font-black text-slate-900">{v}</div>
              </div>
            ))}
          </div>
          {d.warnings.map((w: string) => (
            <p key={w} className="text-xs text-amber-700">
              {w}
            </p>
          ))}
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Firma</th>
                  <th className="px-4 py-2 text-right">Nummern</th>
                  <th className="px-4 py-2 text-right">Min. Festnetz / Mobil</th>
                  <th className="px-4 py-2 text-right">Umsatz</th>
                  <th className="px-4 py-2 text-right">Einkauf</th>
                  <th className="px-4 py-2 text-right">Marge</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {d.companies.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-400">Noch keine Nummern oder Gespräche in diesem Monat.</td>
                  </tr>
                )}
                {d.companies.map((c: any) => (
                  <tr key={c.tenantId} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-semibold">{c.company}</td>
                    <td className="px-4 py-2 text-right">{c.numbers}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {c.minutes.landline} / {c.minutes.mobile}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{eur(c.numberRevenue + c.minuteRevenue)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{eur(c.numberCost + c.minuteCost)}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold">{eur(c.margin)}</td>
                    <td className="px-4 py-2 text-right">
                      <button onClick={() => editPrices(c)} className="text-xs font-semibold text-sky-700 hover:underline">
                        Preise
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

const PLATFORM_TENANT_ID = process.env.NEXT_PUBLIC_PLATFORM_TENANT_ID || '11111111-1111-1111-1111-111111111111';

export default function NumbersPage() {
  const { user, tenant } = useAuth();
  const isPlatform = (tenant?.id || user?.tenantId) === PLATFORM_TENANT_ID;
  const tabs: [string, string][] = isPlatform
    ? [
        ['shop', 'Eigene Nummern'],
        ['settings', 'Preise'],
        ['margin', 'Marge'],
      ]
    : [['shop', 'Rufnummern']];
  const [picked, setTab] = useState<string | null>(null);
  const tab = tabs.some(([k]) => k === picked) ? (picked as string) : tabs[0][0];
  return (
    <AppShell>
      <div className="space-y-5">
        <div className="border-b pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <PhoneCall className="w-7 h-7 text-emerald-600" /> Rufnummern
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isPlatform
              ? 'Deutsche Rufnummern, die die Firmen bei Ihnen kaufen, Ihre Verkaufs- und Einkaufspreise und die Marge.'
              : 'Eigene deutsche Rufnummern für Ihre Agenten aussuchen und kaufen. Die Kosten werden vom Guthaben abgebucht.'}
          </p>
        </div>
        {tabs.length > 1 && (
          <div className="flex gap-1">
            {tabs.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div key={tab} className="tab-in">
          {tab === 'shop' && <Shop isPlatformView={isPlatform} />}
          {tab === 'settings' && <Settings />}
          {tab === 'margin' && <Margin />}
        </div>
      </div>
    </AppShell>
  );
}
