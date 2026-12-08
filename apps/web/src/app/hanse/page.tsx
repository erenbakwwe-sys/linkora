'use client';

import { SkeletonCard, SkeletonRows } from '@/components/ui/Skeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { MfaRequiredNotice } from '@/components/shell/MfaRequiredNotice';
import { useAuth } from '@/context/AuthContext';
import { AlertCircle, CalendarDays, Check, ChevronLeft, ChevronRight, Droplets, FileText, Plus, Save } from 'lucide-react';

const eur = (n: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }) : '–');
const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d);
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

async function api(url: string, method = 'GET', body?: any) {
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error((Array.isArray(d?.message) ? d.message[0] : d?.message) || `HTTP ${res.status}`);
  return d;
}

/** Downloads a credit note (the request needs the sign-in token, so no plain link). */
async function downloadPdf(id: string, number: string) {
  const res = await fetch(`/api/hanse/payouts/${id}/pdf`);
  if (!res.ok) {
    const d = await res.json().catch(() => null);
    alert(d?.message || `HTTP ${res.status}`);
    return;
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${number}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm';
const card = 'bg-white rounded-xl border border-slate-200 shadow-sm';

// ------------------------------------------------------------------ billing data form

function BillingForm({ url, title, hint, canEdit = true }: { url: string; title: string; hint: string; canEdit?: boolean }) {
  const [b, setB] = useState<any>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api(url)
      .then((d) => {
        setB(d.billing || {});
        setMissing(d.missing || []);
      })
      .catch((e) => setMsg({ ok: false, text: e.message }));
  }, [url]);
  if (!b) return msg ? <div className={`${card} p-5 text-sm text-rose-600`}>{msg.text}</div> : <SkeletonCard lines={5} />;
  const f = (k: string, label: string, ph = '') => (
    <label className="text-xs font-semibold text-slate-600 space-y-1">
      <span>{label}</span>
      <input disabled={!canEdit} value={b[k] || ''} placeholder={ph} onChange={(e) => setB({ ...b, [k]: e.target.value })} className={input} />
    </label>
  );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const d = await api(url, 'PUT', b);
      setB(d.billing);
      setMissing(d.missing || []);
      setMsg({ ok: true, text: 'Gespeichert.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  return (
    <form onSubmit={save} className={`${card} p-5 space-y-4`}>
      <div>
        <h2 className="font-bold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      {missing.length > 0 && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Für Gutschriften fehlt noch: {missing.join(', ')}</div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {f('legalName', 'Firmenname (vollständig)')}
        {f('street', 'Straße und Hausnummer')}
        {f('postalCode', 'PLZ')}
        {f('city', 'Ort')}
        {f('taxNumber', 'Steuernummer')}
        {f('vatId', 'USt-IdNr.', 'DE…')}
        {f('iban', 'IBAN')}
        {f('accountHolder', 'Kontoinhaber')}
        {f('email', 'E-Mail für die Abrechnung')}
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" disabled={!canEdit} checked={!!b.smallBusiness} onChange={(e) => setB({ ...b, smallBusiness: e.target.checked })} />
        Kleinunternehmer nach § 19 UStG (keine Umsatzsteuer)
      </label>
      <div className="flex items-center gap-3">
        {canEdit && (
          <button className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
            <Save className="w-4 h-4" /> Speichern
          </button>
        )}
        {msg && <span className={`notice-in text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</span>}
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ credit notes

function Payouts({ url, showCompany }: { url: string; showCompany?: boolean }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api(url)
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch((e) => setErr(e.message));
  }, [url]);
  return (
    <div className={`${card} overflow-x-auto`}>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
          <tr>
            <th className="px-4 py-2">Nr.</th>
            {showCompany && <th className="px-4 py-2">Firma</th>}
            <th className="px-4 py-2">Datum</th>
            <th className="px-4 py-2">Verkäufe</th>
            <th className="px-4 py-2 text-right">Netto</th>
            <th className="px-4 py-2 text-right">USt</th>
            <th className="px-4 py-2 text-right">Auszahlung</th>
            <th className="px-4 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {err && (
            <tr>
              <td colSpan={8} className="px-4 py-4 text-rose-600">{err}</td>
            </tr>
          )}
          {!rows && !err && <SkeletonRows rows={3} cols={showCompany ? 8 : 7} />}
          {rows?.length === 0 && (
            <tr>
              <td colSpan={8} className="px-4 py-6 text-center text-slate-400">Noch keine Gutschriften.</td>
            </tr>
          )}
          {rows?.map((p) => (
            <tr key={p.id} className="border-t border-slate-100">
              <td className="px-4 py-2 font-mono text-xs">{p.number}</td>
              {showCompany && <td className="px-4 py-2">{p.company}</td>}
              <td className="px-4 py-2">{fmtDate(p.paidAt)}</td>
              <td className="px-4 py-2">{p.count}</td>
              <td className="px-4 py-2 text-right tabular-nums">{eur(p.net)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{eur(p.vat)}</td>
              <td className="px-4 py-2 text-right tabular-nums font-semibold">{eur(p.gross)}</td>
              <td className="px-4 py-2 text-right">
                <button onClick={() => downloadPdf(p.id, p.number)} className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline">
                  <FileText className="w-3.5 h-3.5" /> PDF
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ calendar

function Calendar() {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    const wd = (d.getDay() + 6) % 7;
    return berlinDay(new Date(d.getTime() - wd * 86400000));
  });
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setData(null);
    api(`/api/hanse/calendar?from=${from}&days=7`)
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [from]);
  const shift = (days: number) => {
    const [y, m, d] = from.split('-').map(Number);
    setFrom(berlinDay(new Date(Date.UTC(y, m - 1, d + days, 12))));
  };
  const days = useMemo(() => {
    const [y, m, d] = from.split('-').map(Number);
    return Array.from({ length: 7 }, (_, i) => berlinDay(new Date(Date.UTC(y, m - 1, d + i, 12))));
  }, [from]);
  const STATUS_CLS: Record<string, string> = {
    BOOKED: 'bg-sky-50 border-sky-200 text-sky-900',
    DONE: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    NO_SHOW: 'bg-amber-50 border-amber-200 text-amber-900',
    CANCELLED: 'bg-slate-50 border-slate-200 text-slate-400 line-through',
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button onClick={() => shift(-7)} className="p-1.5 rounded border border-slate-200 bg-white">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-sm font-semibold text-slate-700">
          {fmtDate(`${days[0]}T12:00:00Z`)} – {fmtDate(`${days[6]}T12:00:00Z`)}
        </span>
        <button onClick={() => shift(7)} className="p-1.5 rounded border border-slate-200 bg-white">
          <ChevronRight className="w-4 h-4" />
        </button>
        {data && !data.smsConfigured && <span className="ml-auto text-xs text-slate-400">SMS-Versand nicht eingerichtet</span>}
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {!data && !err && <SkeletonCard lines={4} />}
      {data && data.advisors.length === 0 && <p className="text-sm text-slate-500">Noch keine Berater angelegt (Reiter „Berater“).</p>}
      {data && data.advisors.length > 0 && (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left w-40">Berater</th>
                {days.map((d, i) => (
                  <th key={d} className="px-2 py-2 text-left min-w-[110px]">
                    {DAYS[i]} {d.slice(8, 10)}.{d.slice(5, 7)}.
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.advisors.map((a: any) => (
                <tr key={a.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <div className={`font-semibold ${a.isActive ? 'text-slate-800' : 'text-slate-400'}`}>{a.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {a.workStart}–{a.workEnd} Uhr{a.postalPrefixes ? ` · PLZ ${a.postalPrefixes}` : ''}
                    </div>
                  </td>
                  {days.map((d, i) => {
                    const works = a.workdays.includes(i + 1);
                    const appts = data.appointments.filter(
                      (x: any) => x.advisorId === a.id && berlinDay(new Date(x.startsAt)) === d,
                    );
                    return (
                      <td key={d} className={`px-2 py-2 space-y-1 ${works ? '' : 'bg-slate-50/80'}`}>
                        {appts.map((x: any) => (
                          <a
                            key={x.id}
                            href={`/leads?lead=${x.leadId}`}
                            className={`block rounded border px-1.5 py-1 ${STATUS_CLS[x.status] || ''}`}
                            title={x.note || ''}
                          >
                            <div className="font-semibold">{hhmm(x.startsAt)}</div>
                            <div className="truncate">{x.customer}</div>
                            <div className="text-[10px] opacity-70">{[x.postalCode, x.city].filter(Boolean).join(' ')}</div>
                          </a>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">Termine bucht man in der Lead-Akte (Hanse-Wasserfilter-Lead → „Wasseranalyse-Termin buchen“).</p>
    </div>
  );
}

// ------------------------------------------------------------------ advisors

function Advisors({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ name: '', phone: '', postalPrefixes: '', workStart: 9, workEnd: 18, workdays: [1, 2, 3, 4, 5], slotMinutes: 60 });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => api('/api/hanse/advisors').then(setRows).catch((e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    load();
  }, []);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/hanse/advisors', 'POST', { ...form, workStart: Number(form.workStart), workEnd: Number(form.workEnd), slotMinutes: Number(form.slotMinutes) });
      setForm({ ...form, name: '', phone: '', postalPrefixes: '' });
      setMsg({ ok: true, text: 'Berater angelegt.' });
      load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  const toggle = async (a: any) => {
    try {
      await api(`/api/hanse/advisors/${a.id}`, 'PATCH', { isActive: !a.isActive });
      load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  return (
    <div className="space-y-4">
      {isAdmin && (
        <form onSubmit={create} className={`${card} p-5 space-y-3`}>
          <h2 className="font-bold text-slate-900">Berater anlegen</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input className={input} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className={input} placeholder="Telefon (optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <input className={input} placeholder="PLZ-Gebiet, z. B. 20, 21, 22 (leer = überall)" value={form.postalPrefixes} onChange={(e) => setForm({ ...form, postalPrefixes: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1">
              von <input type="number" min={0} max={23} value={form.workStart} onChange={(e) => setForm({ ...form, workStart: e.target.value })} className="w-16 rounded border border-slate-200 px-2 py-1" />
            </label>
            <label className="flex items-center gap-1">
              bis <input type="number" min={1} max={24} value={form.workEnd} onChange={(e) => setForm({ ...form, workEnd: e.target.value })} className="w-16 rounded border border-slate-200 px-2 py-1" /> Uhr
            </label>
            <label className="flex items-center gap-1">
              Termindauer
              <select value={form.slotMinutes} onChange={(e) => setForm({ ...form, slotMinutes: e.target.value })} className="rounded border border-slate-200 px-2 py-1">
                {[30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} Min.
                  </option>
                ))}
              </select>
            </label>
            <span className="flex gap-1">
              {DAYS.map((d, i) => (
                <label key={d} className={`px-2 py-1 rounded border cursor-pointer ${form.workdays.includes(i + 1) ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-200'}`}>
                  <input
                    type="checkbox"
                    className="hidden"
                    checked={form.workdays.includes(i + 1)}
                    onChange={() =>
                      setForm({ ...form, workdays: form.workdays.includes(i + 1) ? form.workdays.filter((x: number) => x !== i + 1) : [...form.workdays, i + 1] })
                    }
                  />
                  {d}
                </label>
              ))}
            </span>
            <button className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">
              <Plus className="w-4 h-4" /> Anlegen
            </button>
          </div>
          {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</p>}
        </form>
      )}
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Telefon</th>
              <th className="px-4 py-2">PLZ-Gebiet</th>
              <th className="px-4 py-2">Arbeitszeit</th>
              <th className="px-4 py-2">Termin</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">Noch keine Berater.</td>
              </tr>
            )}
            {rows.map((a) => (
              <tr key={a.id} className={`border-t border-slate-100 ${a.isActive ? '' : 'text-slate-400'}`}>
                <td className="px-4 py-2 font-semibold">{a.name}</td>
                <td className="px-4 py-2">{a.phone || '–'}</td>
                <td className="px-4 py-2">{a.postalPrefixes || 'überall'}</td>
                <td className="px-4 py-2">
                  {a.workdays.map((d: number) => DAYS[d - 1]).join(', ')} · {a.workStart}–{a.workEnd} Uhr
                </td>
                <td className="px-4 py-2">{a.slotMinutes} Min.</td>
                <td className="px-4 py-2 text-right">
                  {isAdmin && (
                    <button onClick={() => toggle(a)} className="text-xs font-semibold text-sky-700 hover:underline">
                      {a.isActive ? 'Deaktivieren' : 'Aktivieren'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ filter models

function Models() {
  const [rows, setRows] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => api('/api/hanse/platform/models').then(setRows).catch((e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    load();
  }, []);
  const parse = (v: string) => (v.trim() ? Number(v.replace(/\./g, '').replace(',', '.')) : null);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/hanse/platform/models', 'POST', { name, listPrice: parse(price) });
      setName('');
      setPrice('');
      setMsg({ ok: true, text: 'Filtermodell angelegt.' });
      load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  const update = async (m: any, patch: any) => {
    try {
      await api(`/api/hanse/platform/models/${m.id}`, 'PATCH', patch);
      load();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };
  return (
    <div className="space-y-4">
      <form onSubmit={create} className={`${card} p-5 flex flex-wrap items-end gap-3`}>
        <label className="text-xs font-semibold text-slate-600 space-y-1 flex-1 min-w-[200px]">
          <span>Filtermodell</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-xs font-semibold text-slate-600 space-y-1 w-40">
          <span>Listenpreis brutto (€)</span>
          <input className={input} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
        </label>
        <button className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          <Plus className="w-4 h-4" /> Anlegen
        </button>
        {msg && <p className={`w-full text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</p>}
      </form>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Modell</th>
              <th className="px-4 py-2">Listenpreis</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-slate-400">Noch keine Filtermodelle.</td>
              </tr>
            )}
            {rows.map((m) => (
              <tr key={m.id} className={`border-t border-slate-100 ${m.isActive ? '' : 'text-slate-400'}`}>
                <td className="px-4 py-2 font-semibold">{m.name}</td>
                <td className="px-4 py-2">
                  {m.listPrice !== null ? eur(m.listPrice) : '–'}
                  <button
                    onClick={() => {
                      const v = window.prompt('Neuer Listenpreis brutto (€), leer = keiner:', m.listPrice !== null ? String(m.listPrice).replace('.', ',') : '');
                      if (v !== null) update(m, { listPrice: parse(v) });
                    }}
                    className="ml-2 text-xs text-sky-700 hover:underline"
                  >
                    ändern
                  </button>
                </td>
                <td className="px-4 py-2 text-right">
                  <button onClick={() => update(m, { isActive: !m.isActive })} className="text-xs font-semibold text-sky-700 hover:underline">
                    {m.isActive ? 'Deaktivieren' : 'Aktivieren'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ revenue

function Revenue() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setErr('');
    api(`/api/hanse/platform/revenue?from=${from}&to=${to}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  }, [from, to]);
  const Group = ({ title, rows }: { title: string; rows: any[] }) => (
    <div className={`${card} overflow-hidden`}>
      <div className="px-4 py-2 border-b text-sm font-bold text-slate-800">{title}</div>
      <table className="w-full text-sm">
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="px-4 py-3 text-slate-400">–</td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-slate-100">
              <td className="px-4 py-1.5">{r.key}</td>
              <td className="px-4 py-1.5 text-right tabular-nums">{r.count}×</td>
              <td className="px-4 py-1.5 text-right tabular-nums font-semibold">{eur(r.revenue)}</td>
              <td className="px-4 py-1.5 text-right tabular-nums text-slate-500">Ø {eur(r.avg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        Zeitraum
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-slate-200 px-2 py-1" />
        bis
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-slate-200 px-2 py-1" />
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {!d && !err && <SkeletonCard lines={3} />}
      {d && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger-items">
            {[
              ['Verkäufe', String(d.totals.count)],
              ['Umsatz brutto', eur(d.totals.revenue)],
              ['Ø Verkaufspreis', eur(d.totals.avg)],
            ].map(([k, v]) => (
              <div key={k} className={`${card} card-hover p-4`}>
                <div className="text-xs text-slate-500">{k}</div>
                <div className="text-2xl font-black text-slate-900 tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          {d.withoutDetails > 0 && <p className="text-xs text-amber-700">{d.withoutDetails} Verkäufe ohne Modell/Preis (vor dieser Funktion erfasst) sind nur in der Anzahl enthalten.</p>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 stagger-items">
            <Group title="Je Monat" rows={d.byMonth} />
            <Group title="Je Filtermodell" rows={d.byModel} />
            <Group title="Je Quelle" rows={d.bySource} />
            <Group title="Zahlungsart" rows={d.byPayment} />
          </div>
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Datum</th>
                  <th className="px-4 py-2">Kunde</th>
                  <th className="px-4 py-2">Quelle</th>
                  <th className="px-4 py-2">Modell</th>
                  <th className="px-4 py-2">Zahlung</th>
                  <th className="px-4 py-2 text-right">Preis</th>
                </tr>
              </thead>
              <tbody>
                {d.sales.map((s: any) => (
                  <tr key={s.leadId} className="border-t border-slate-100">
                    <td className="px-4 py-1.5">{fmtDate(s.soldAt)}</td>
                    <td className="px-4 py-1.5">{s.customer}</td>
                    <td className="px-4 py-1.5">{s.source}</td>
                    <td className="px-4 py-1.5">{s.model || '–'}</td>
                    <td className="px-4 py-1.5">{s.payment === 'RATEN' ? `${s.installments} Raten` : s.payment ? 'Einmal' : '–'}</td>
                    <td className="px-4 py-1.5 text-right tabular-nums">{s.priceGross !== null ? eur(s.priceGross) : '–'}</td>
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

// ------------------------------------------------------------------ page

const PLATFORM_TENANT_ID = process.env.NEXT_PUBLIC_PLATFORM_TENANT_ID || '11111111-1111-1111-1111-111111111111';

// ------------------------------------------------------------------ sales funnel

function Funnel({ isPlatform }: { isPlatform: boolean }) {
  const [days, setDays] = useState(90);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setD(null);
    api(`/api/hanse/funnel?days=${days}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  }, [days]);
  if (err) return <p className="text-sm text-rose-600">{err}</p>;
  if (!d) return <SkeletonCard />;
  const max = Math.max(1, ...d.steps.map((s: any) => s.count));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10} %` : '–');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {[30, 90, 365].map((n) => (
          <button
            key={n}
            onClick={() => setDays(n)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold ${days === n ? 'bg-sky-700 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
          >
            Letzte {n} Tage
          </button>
        ))}
        <span className="text-xs text-slate-400">
          {isPlatform ? 'Eigene Leads, übergebene Leads und Firmen, die selbst nachtelefonieren.' : 'Leads, bei denen Sie selbst nachtelefonieren.'}
        </span>
      </div>
      <div className={`${card} p-5`}>
        <h2 className="font-bold text-slate-900 mb-3">Verkaufsweg</h2>
        {d.total === 0 ? (
          <p className="text-sm text-slate-500">Noch keine Hanse-Leads in diesem Zeitraum.</p>
        ) : (
          <div className="space-y-2">
            {d.steps.map((s: any, i: number) => (
              <div key={s.key} className="grid grid-cols-[170px_1fr_110px] items-center gap-3 text-sm">
                <span className="text-slate-600">{s.label}</span>
                <div className="h-6 rounded-md bg-slate-100 overflow-hidden">
                  <div className="h-full bg-sky-600 rounded-md transition-all" style={{ width: `${(s.count / max) * 100}%` }} />
                </div>
                <span className="font-semibold text-slate-900 text-right">
                  {s.count}
                  {i > 0 && s.rate !== null && <span className="ml-1.5 text-xs font-normal text-slate-400">{s.rate} %</span>}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Verkauft', d.sold, 'text-slate-900'],
          ['In Widerrufsfrist', d.inPeriod, 'text-amber-600'],
          ['Widerrufen', `${d.widerruf} (${pct(d.widerruf, d.sold)})`, 'text-rose-600'],
          ['Sicher verkauft', d.kept, 'text-emerald-600'],
          ['Ratenkauf beantragt', d.klarna.requested, 'text-slate-900'],
          ['Ratenkauf abgelehnt', `${d.klarna.declined} (${pct(d.klarna.declined, d.klarna.requested)})`, 'text-amber-600'],
          ['Kein Interesse', d.noInterest, 'text-slate-500'],
          ['In Bearbeitung', d.open, 'text-sky-700'],
        ].map(([label, v, cls]) => (
          <div key={label as string} className={`${card} p-4`}>
            <div className="text-xs text-slate-500">{label}</div>
            <div className={`text-2xl font-bold ${cls}`}>{v}</div>
          </div>
        ))}
      </div>
      {d.handedOver && d.handedOver.count > 0 && (
        <p className="text-sm text-slate-600">
          An Calendra übergeben: <strong>{d.handedOver.count}</strong> Leads, davon verkauft: <strong>{d.handedOver.sold}</strong>.
        </p>
      )}
      {isPlatform && d.bySource?.length > 0 && (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="text-left px-4 py-2">Quelle</th>
                <th className="text-right px-4 py-2">Leads</th>
                <th className="text-right px-4 py-2">Verkauft</th>
                <th className="text-right px-4 py-2">Quote</th>
                <th className="text-right px-4 py-2">Widerrufen</th>
                <th className="text-right px-4 py-2">Sicher</th>
              </tr>
            </thead>
            <tbody>
              {d.bySource.map((r: any) => (
                <tr key={r.source} className="border-t border-slate-100">
                  <td className="px-4 py-2">{r.source}</td>
                  <td className="px-4 py-2 text-right">{r.total}</td>
                  <td className="px-4 py-2 text-right font-semibold">{r.sold}</td>
                  <td className="px-4 py-2 text-right">{pct(r.sold, r.total)}</td>
                  <td className="px-4 py-2 text-right text-rose-600">{r.widerruf}</td>
                  <td className="px-4 py-2 text-right text-emerald-700">{r.kept}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">
        Provisionen werden nach Ablauf der 14-tägigen Widerrufsfrist fällig. Ein späterer Schritt zählt die früheren mit (z. B. ein Verkauf ohne erfasste Analyse).
      </p>
    </div>
  );
}

export default function HansePage() {
  const { user, tenant } = useAuth();
  const isPlatform = (tenant?.id || user?.tenantId) === PLATFORM_TENANT_ID;
  const isAdmin = ['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(user?.role || ''));
  const tabs: [string, string][] = isPlatform
    ? [
        ['funnel', 'Verkaufsweg'],
        ['calendar', 'Kalender'],
        ['advisors', 'Berater'],
        ...(isAdmin
          ? ([
              ['models', 'Filtermodelle'],
              ['revenue', 'Umsatz'],
              ['payouts', 'Gutschriften'],
              ['issuer', 'Absenderdaten'],
            ] as [string, string][])
          : []),
      ]
    : [
        ['funnel', 'Verkaufsweg'],
        ['payouts', 'Gutschriften'],
        ['billing', 'Rechnungsdaten'],
      ];
  const [picked, setTab] = useState<string | null>(null);
  // the user is loaded after the first render: fall back to the first tab of the current view
  const tab = tabs.some(([k]) => k === picked) ? (picked as string) : tabs[0][0];
  const needsMfa = isPlatform && ['revenue', 'payouts'].includes(tab);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="border-b pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Droplets className="w-7 h-7 text-sky-600" /> Hanse Wasserfilter
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isPlatform
              ? 'Verkaufsweg, Termine der kostenlosen Wasseranalyse, Berater, Filtermodelle, Umsatz und Gutschriften an die Partnerfirmen.'
              : 'Ihr Verkaufsweg, Gutschriften für Ihre Provisionen und die Rechnungsdaten Ihrer Firma.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}
            >
              {k === 'calendar' && <CalendarDays className="inline w-4 h-4 mr-1 -mt-0.5" />}
              {label}
            </button>
          ))}
        </div>
        {needsMfa && <MfaRequiredNotice />}
        <div key={tab} className="tab-in space-y-5">
        {tab === 'funnel' && <Funnel isPlatform={isPlatform} />}
        {tab === 'calendar' && <Calendar />}
        {tab === 'advisors' && <Advisors isAdmin={isAdmin} />}
        {tab === 'models' && <Models />}
        {tab === 'revenue' && <Revenue />}
        {tab === 'payouts' && <Payouts url={isPlatform ? '/api/hanse/platform/payouts' : '/api/hanse/payouts'} showCompany={isPlatform} />}
        {tab === 'issuer' && (
          <BillingForm
            url="/api/hanse/billing"
            title="Absenderdaten für Gutschriften"
            hint="Erscheinen als Aussteller auf jeder Gutschrift. Ohne diese Angaben ist keine Auszahlung möglich."
          />
        )}
        {tab === 'billing' && (
          <>
            {!isAdmin && (
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <AlertCircle className="w-4 h-4" /> Nur Administratoren können die Rechnungsdaten ändern.
              </p>
            )}
            <BillingForm
              url="/api/hanse/billing"
              title="Rechnungsdaten Ihrer Firma"
              hint="Calendra erstellt mit diesen Angaben die Gutschrift, wenn Ihre Provisionen ausgezahlt werden."
              canEdit={isAdmin}
            />
          </>
        )}
        {tab === 'payouts' && !isPlatform && (
          <p className="text-xs text-slate-400 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> Offene Provisionen sehen Sie unter „Kasa / Einnahmen“.
          </p>
        )}
        </div>
      </div>
    </AppShell>
  );
}
