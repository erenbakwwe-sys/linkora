'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { MfaRequiredNotice } from '@/components/shell/MfaRequiredNotice';
import { Inbox, RefreshCw, Search, X, Building2, ShieldCheck, ShieldAlert, Send, Download, Copy } from 'lucide-react';

interface CompanyLead {
  id: string;
  tenant_id: string;
  tenant_name: string;
  first_name: string;
  last_name: string;
  phone_e164: string;
  email: string | null;
  postal_code: string | null;
  city: string | null;
  street: string | null;
  house_number: string | null;
  status: string;
  consent_verified: boolean;
  dnc_flag: boolean;
  created_at: string;
  project_name: string | null;
  sent_aroundhome: boolean;
  sent_leadnodes: boolean;
  platform_aroundhome: any;
  platform_leadnodes: any;
  duplicates: number;
  platform_review: { decision: string; label: string; reason?: string | null; at: string; by?: string | null } | null;
  hanse: any;
  project_slug?: string | null;
}
interface Company {
  id: string;
  name: string;
  leads: number;
  today: number;
  month: number;
  with_consent: number;
  forwarded: number;
  sold: number;
  storno: number;
  revenue_eur: number;
  duplicates: number;
  open_review: number;
  direct_delivery_allowed: boolean;
}

const DECISION_STYLE: Record<string, string> = {
  CONFIRMED: 'bg-sky-100 text-sky-800',
  SOLD: 'bg-emerald-100 text-emerald-800',
  STORNO: 'bg-rose-100 text-rose-800',
  RETURNED: 'bg-amber-100 text-amber-800',
};
const eur = (n: number) => (Number(n) || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)} %` : '—');

const STATUS_LABEL: Record<string, string> = {
  NEW: 'Neu',
  QC_PENDING: 'In QC-Prüfung',
  IN_REVIEW: 'In Prüfung',
  CONFIRMED: 'Bestätigt',
  ROUTED: 'Geroutet',
  SOLD: 'Verkauft',
  STORNO: 'Storno',
  RETURNED: 'Rückfrage',
};
const fmt = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** Leads uploaded by the companies on the platform. Read-only view for the platform operator. */
export default function PlatformLeadsPage() {
  const [rows, setRows] = useState<CompanyLead[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [tenantId, setTenantId] = useState('');
  const [status, setStatus] = useState('ALL');
  const [review, setReview] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hanseRows, setHanseRows] = useState<any[]>([]);
  const loadHanse = () =>
    fetch('/api/hanse/platform/commissions', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setHanseRows(Array.isArray(d) ? d : []))
      .catch(() => {});
  useEffect(() => {
    loadHanse();
  }, []);
  const payout = async (c: any) => {
    if (!window.confirm(`Fällige Provisionen von „${c.name}“ über ${eur(c.due_eur)} € (netto) auszahlen und Gutschrift erstellen? Provisionen in der 14-tägigen Widerrufsfrist bleiben offen.`)) return;
    const res = await fetch(`/api/hanse/platform/commissions/${c.id}/payout`, { method: 'POST' });
    const d = await res.json().catch(() => null);
    if (!res.ok) setError(d?.message || `HTTP ${res.status}`);
    else if (!d?.creditNote && d?.note) window.alert(d.note);
    else if (d?.creditNote) window.alert(`Gutschrift ${d.creditNote.number} erstellt: ${eur(d.creditNote.gross)} € (netto ${eur(d.creditNote.net)} € + USt ${eur(d.creditNote.vat)} €). PDF unter „Hanse Wasserfilter → Gutschriften“.`);
    await loadHanse();
  };
  const [forwarding, setForwarding] = useState<string>('');
  const [forwardResult, setForwardResult] = useState<any>(null);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Sends the selected company leads with the platform's own contract. */
  const forward = async (target: 'aroundhome' | 'leadnodes') => {
    const ids = Array.from(selected);
    if (!ids.length) return;
    const name = target === 'aroundhome' ? 'Aroundhome (VIP Call)' : 'Leadnodes';
    if (!window.confirm(`${ids.length} Lead(s) mit dem Calendra-Vertrag an ${name} senden? Doppelte Kunden werden übersprungen.`)) return;
    setForwarding(name);
    setForwardResult(null);
    try {
      const res = await fetch('/api/platform/leads/forward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: ids, target }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || `HTTP ${res.status}`);
      setForwardResult({ ...d, target: name });
      setSelected(new Set());
      await load();
    } catch (e: any) {
      setForwardResult({ error: e.message, target: name });
    } finally {
      setForwarding('');
    }
  };

  /** The platform decides the status the company sees. */
  const decide = async (ids: string[], decision: string, label: string) => {
    if (!ids.length) return;
    let reason = '';
    if (decision === 'STORNO' || decision === 'RETURNED') {
      reason = window.prompt(`Begründung für „${label}“ (sieht die Firma):`) || '';
      if (reason.trim().length < 3) return;
    } else if (!window.confirm(`${ids.length} Lead(s) auf „${label}“ setzen? Die Firma sieht diesen Status.`)) {
      return;
    }
    const res = await fetch('/api/platform/leads/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadIds: ids, decision, reason }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) return setError(d?.message || `HTTP ${res.status}`);
    setError('');
    setSelected(new Set());
    await load();
    loadHanse();
    if (detail?.lead?.id && ids.includes(detail.lead.id)) open(detail.lead.id);
  };

  const DecisionButtons = ({ ids, small }: { ids: string[]; small?: boolean }) => (
    <>
      {[
        ['CONFIRMED', 'Bestätigen', 'bg-sky-600 hover:bg-sky-500'],
        ['SOLD', 'Verkauft', 'bg-emerald-600 hover:bg-emerald-500'],
        ['STORNO', 'Storno …', 'bg-rose-600 hover:bg-rose-500'],
        ['RETURNED', 'Rückfrage …', 'bg-amber-500 hover:bg-amber-400'],
      ].map(([d, label, cls]) => (
        <button
          key={d}
          disabled={!ids.length}
          onClick={() => decide(ids, d, label.replace(' …', ''))}
          className={`${cls} disabled:opacity-40 text-white font-semibold rounded-lg ${small ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'}`}
        >
          {label}
        </button>
      ))}
    </>
  );

  const exportCsv = async () => {
    const qs = new URLSearchParams();
    if (tenantId) qs.set('tenantId', tenantId);
    if (status !== 'ALL') qs.set('status', status);
    if (search.trim()) qs.set('search', search.trim());
    const res = await fetch(`/api/platform/leads/export?${qs}`, { cache: 'no-store' });
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.csv) return setError(d?.message || `HTTP ${res.status}`);
    const url = URL.createObjectURL(new Blob([d.csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = d.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const load = async (p = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(p), limit: '50' });
      if (tenantId) qs.set('tenantId', tenantId);
      if (status !== 'ALL') qs.set('status', status);
      if (review !== 'ALL') qs.set('review', review);
      if (search.trim()) qs.set('search', search.trim());
      const res = await fetch(`/api/platform/leads?${qs}`, { cache: 'no-store' });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || `HTTP ${res.status}`);
      setRows(d.data || []);
      setCompanies(d.companies || []);
      setTotal(d.meta?.total || 0);
      setPages(d.meta?.totalPages || 1);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const open = async (id: string) => {
    setDetail({ loading: true });
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/platform/leads/${id}`, { cache: 'no-store' });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || `HTTP ${res.status}`);
      setDetail(d);
    } catch (e: any) {
      setDetail({ error: e.message });
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, status, review]);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('lead');
    if (fromUrl) open(fromUrl);
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const todayTotal = companies.reduce((s, c) => s + (c.today || 0), 0);
  const lead = detail?.lead;

  return (
    <AppShell>
      <div className="space-y-5">
        <MfaRequiredNotice />
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 border-b pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Inbox className="w-7 h-7 text-sky-700" /> Leads aller Firmen
            </h1>
            <p className="text-sm text-slate-500 mt-1">Alle Leads, die die Firmen auf der Plattform erfassen oder hochladen – neueste zuerst.</p>
          </div>
          <div className="flex gap-3">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-2">
              <div className="text-[11px] font-semibold uppercase text-slate-500">Gesamt</div>
              <div className="text-2xl font-extrabold tabular-nums">{companies.reduce((s, c) => s + c.leads, 0)}</div>
            </div>
            <button
              onClick={() => setReview(review === 'open' ? 'ALL' : 'open')}
              className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-left"
            >
              <div className="text-[11px] font-semibold uppercase text-amber-700">Zu prüfen</div>
              <div className="text-2xl font-extrabold tabular-nums text-amber-800">{companies.reduce((s, c) => s + (c.open_review || 0), 0)}</div>
            </button>
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2">
              <div className="text-[11px] font-semibold uppercase text-sky-700">Heute</div>
              <div className="text-2xl font-extrabold tabular-nums text-sky-800">{todayTotal}</div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col md:flex-row gap-2">
          <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="">Alle Firmen</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.leads})
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="ALL">Alle Status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={review} onChange={(e) => setReview(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="ALL">Alle Entscheidungen</option>
            <option value="open">Zu prüfen</option>
            <option value="decided">Entschieden</option>
          </select>
          <form
            className="flex-1 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              load(1);
            }}
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, Telefon, E-Mail, Ort, Firma …"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200"
              />
            </div>
            <button className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold">Suchen</button>
          </form>
          <button onClick={() => load()} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-sm">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}

        {companies.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b bg-slate-50/60 text-sm font-bold text-slate-900">Leistung der Firmen</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500 uppercase text-[11px] font-semibold border-b">
                  <tr>
                    <th className="py-2.5 px-4">Firma</th>
                    <th className="py-2.5 px-4 text-right">Leads</th>
                    <th className="py-2.5 px-4 text-right">Zu prüfen</th>
                    <th className="py-2.5 px-4 text-right">Diesen Monat</th>
                    <th className="py-2.5 px-4 text-right">Mit Einwilligung</th>
                    <th className="py-2.5 px-4 text-right">Doppelt</th>
                    <th className="py-2.5 px-4 text-right">Über uns gesendet</th>
                    <th className="py-2.5 px-4 text-right">Verkauft</th>
                    <th className="py-2.5 px-4 text-right">Storno</th>
                    <th className="py-2.5 px-4 text-right">Vergütung</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {companies.map((c) => (
                    <tr key={c.id} className={tenantId === c.id ? 'bg-sky-50/60' : ''}>
                      <td className="py-2.5 px-4 font-semibold">
                        <button onClick={() => setTenantId(tenantId === c.id ? '' : c.id)} className="hover:underline text-left">
                          {c.name}
                        </button>
                        {c.direct_delivery_allowed && (
                          <span className="ml-2 text-[10px] font-bold text-slate-500" title="Darf selbst an Abnehmer senden und Status setzen">
                            DIREKT
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">{c.leads}</td>
                      <td className={`py-2.5 px-4 text-right ${c.open_review ? 'text-amber-700 font-semibold' : ''}`}>{c.open_review}</td>
                      <td className="py-2.5 px-4 text-right">{c.month}</td>
                      <td className="py-2.5 px-4 text-right">{pct(c.with_consent, c.leads)}</td>
                      <td className={`py-2.5 px-4 text-right ${c.duplicates ? 'text-amber-700 font-semibold' : ''}`}>{c.duplicates}</td>
                      <td className="py-2.5 px-4 text-right">{c.forwarded}</td>
                      <td className="py-2.5 px-4 text-right text-emerald-700">
                        {c.sold} <span className="text-slate-400 text-xs">({pct(c.sold, c.forwarded)})</span>
                      </td>
                      <td className="py-2.5 px-4 text-right text-rose-700">{c.storno}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{eur(c.revenue_eur)} €</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {hanseRows.some((c) => c.handed_over || c.self_calling || c.open_eur || c.paid_eur) && (
          <div className="bg-white rounded-xl border border-sky-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b bg-sky-50/60 text-sm font-bold text-slate-900">Hanse Wasserfilter – Provisionen an Firmen</div>
            <table className="w-full text-left text-sm">
              <thead className="text-slate-500 uppercase text-[11px] font-semibold border-b">
                <tr>
                  <th className="py-2.5 px-4">Firma</th>
                  <th className="py-2.5 px-4 text-right">An uns übergeben</th>
                  <th className="py-2.5 px-4 text-right">Ruft selbst</th>
                  <th className="py-2.5 px-4 text-right">Offen</th>
                  <th className="py-2.5 px-4 text-right">Ausgezahlt</th>
                  <th className="py-2.5 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {hanseRows.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-4 font-semibold">{c.name}</td>
                    <td className="py-2.5 px-4 text-right">{c.handed_over}</td>
                    <td className="py-2.5 px-4 text-right">{c.self_calling}</td>
                    <td className="py-2.5 px-4 text-right font-semibold text-amber-700">
                      {eur(c.open_eur)} € <span className="text-xs text-slate-400">({c.open_count})</span>
                      {Number(c.open_eur) > Number(c.due_eur || 0) && (
                        <div className="text-[11px] font-normal text-slate-500">davon fällig {eur(c.due_eur)} € · Rest in Widerrufsfrist</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right text-emerald-700">{eur(c.paid_eur)} €</td>
                    <td className="py-2.5 px-4 text-right">
                      {Number(c.due_eur) > 0 && (
                        <button onClick={() => payout(c)} className="px-2.5 py-1 rounded-md border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-50">
                          Auszahlen + Gutschrift
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">{selected.size} ausgewählt</span>
          <DecisionButtons ids={Array.from(selected)} />
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <button
            disabled={!selected.size || !!forwarding}
            onClick={() => forward('aroundhome')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" /> Über Calendra an Aroundhome senden
          </button>
          <button
            disabled={!selected.size || !!forwarding}
            onClick={() => forward('leadnodes')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" /> Über Calendra an Leadnodes senden
          </button>
          {forwarding && <span className="text-xs text-slate-500">Sende an {forwarding} …</span>}
          <button onClick={exportCsv} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold">
            <Download className="w-3.5 h-3.5" /> Excel (CSV)
          </button>
        </div>

        {forwardResult && (
          <div className={`rounded-xl border p-3 text-xs ${forwardResult.error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white'}`}>
            {forwardResult.error ? (
              <>{forwardResult.target}: {forwardResult.error}</>
            ) : (
              <>
                <div className="font-semibold text-slate-800">
                  {forwardResult.target}: {forwardResult.sent} gesendet · {forwardResult.skipped} übersprungen · {forwardResult.failed} fehlgeschlagen
                </div>
                <ul className="mt-1 max-h-40 overflow-y-auto space-y-0.5">
                  {(forwardResult.results || [])
                    .filter((r: any) => !r.ok || r.skipped)
                    .map((r: any) => (
                      <li key={r.leadId} className={r.skipped ? 'text-amber-700' : 'text-rose-700'}>
                        {(rows.find((x) => x.id === r.leadId)?.first_name || '') + ' ' + (rows.find((x) => x.id === r.leadId)?.last_name || r.leadId)}: {r.message}
                      </li>
                    ))}
                </ul>
              </>
            )}
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b">
                <tr>
                  <th className="py-3 pl-4 pr-0 w-8">
                    <input
                      type="checkbox"
                      aria-label="Alle angezeigten Leads auswählen"
                      checked={rows.length > 0 && rows.every((r) => selected.has(r.id))}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
                      className="w-4 h-4 accent-slate-900"
                    />
                  </th>
                  <th className="py-3 px-4">Eingang</th>
                  <th className="py-3 px-4">Firma</th>
                  <th className="py-3 px-4">Kunde</th>
                  <th className="py-3 px-4">Projekt</th>
                  <th className="py-3 px-4">Telefon</th>
                  <th className="py-3 px-4">Ort</th>
                  <th className="py-3 px-4">Unsere Entscheidung</th>
                  <th className="py-3 px-4">Weitergeleitet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => open(r.id)} className="hover:bg-sky-50/50 cursor-pointer">
                    <td className="py-3 pl-4 pr-0 w-8" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label="Lead auswählen" checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="w-4 h-4 accent-slate-900" />
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{fmt(r.created_at)}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">{r.tenant_name}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        {r.first_name} {r.last_name}
                        {r.duplicates > 0 && (
                          <span
                            title="Derselbe Kunde (Telefon oder E-Mail) existiert noch in einem anderen Lead"
                            className="inline-flex items-center gap-0.5 rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold"
                          >
                            <Copy className="w-3 h-3" /> Doppelt ({r.duplicates})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{r.email || '—'}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {r.project_name || '—'}
                      {r.hanse?.mode && (
                        <div className="mt-1 text-[10px] font-bold text-sky-800">
                          {r.hanse.mode === 'HANDOVER' ? 'An uns übergeben' : 'Firma ruft selbst'}
                          {r.hanse.saleReported && !r.hanse.commission ? ' · Verkauf gemeldet' : ''}
                          {r.hanse.commission ? ` · Provision ${eur(r.hanse.commission.amount)} €` : ''}
                          {r.hanse.sale ? ` · ${r.hanse.sale.model} ${eur(r.hanse.sale.priceGross)} €` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs">{r.phone_e164}</td>
                    <td className="py-3 px-4 text-xs">{[r.postal_code, r.city].filter(Boolean).join(' ') || '—'}</td>
                    <td className="py-3 px-4 text-xs">
                      {r.platform_review ? (
                        <span
                          title={r.platform_review.reason || ''}
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${DECISION_STYLE[r.platform_review.decision] || 'bg-slate-100 text-slate-700'}`}
                        >
                          {r.platform_review.label}
                        </span>
                      ) : (
                        <span className="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">Zu prüfen</span>
                      )}
                      {r.platform_review?.reason && <div className="text-[11px] text-slate-500 mt-0.5 max-w-[180px] truncate">{r.platform_review.reason}</div>}
                    </td>
                    <td className="py-3 px-4 text-[11px] space-y-1">
                      {r.platform_aroundhome?.ok && (
                        <div className="rounded bg-cyan-700 text-white px-1.5 py-0.5 w-fit">
                          Calendra → Aroundhome
                          {r.platform_aroundhome.partner?.label ? `: ${r.platform_aroundhome.partner.label}` : ''}
                          {Number(r.platform_aroundhome.partner?.money?.amount) > 0 ? ` · ${eur(r.platform_aroundhome.partner.money.amount)} €` : ''}
                        </div>
                      )}
                      {r.platform_aroundhome && !r.platform_aroundhome.ok && (
                        <div className="rounded bg-rose-50 text-rose-700 px-1.5 py-0.5 w-fit" title={r.platform_aroundhome.message}>
                          Aroundhome fehlgeschlagen
                        </div>
                      )}
                      {r.platform_leadnodes?.ok && <div className="rounded bg-violet-600 text-white px-1.5 py-0.5 w-fit">Calendra → Leadnodes</div>}
                      {r.sent_aroundhome && <div className="rounded bg-cyan-50 text-cyan-800 px-1.5 py-0.5 w-fit">Firma → Aroundhome</div>}
                      {r.sent_leadnodes && <div className="rounded bg-violet-50 text-violet-800 px-1.5 py-0.5 w-fit">Firma → Leadnodes</div>}
                      {!r.sent_aroundhome && !r.sent_leadnodes && !r.platform_aroundhome && !r.platform_leadnodes?.ok && <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                      Noch keine Leads von Firmen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-4 py-3 border-t text-xs text-slate-500">
            <span>{total} Leads</span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                  load(page - 1);
                }}
                className="px-2 py-1 rounded border disabled:opacity-40"
              >
                Zurück
              </button>
              <span>
                Seite {page} / {pages}
              </span>
              <button
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                  load(page + 1);
                }}
                className="px-2 py-1 rounded border disabled:opacity-40"
              >
                Weiter
              </button>
            </div>
          </div>
        </div>
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={() => setDetail(null)}>
          <div className="w-full max-w-xl h-full overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-slate-900 text-white px-5 py-4 flex items-start justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5" /> {detail.company?.name || 'Firma'}
                </div>
                <div className="text-lg font-bold">{lead ? `${lead.first_name} ${lead.last_name}` : detailLoading ? 'Lädt …' : 'Lead'}</div>
              </div>
              <button onClick={() => setDetail(null)} aria-label="Schließen">
                <X className="w-5 h-5" />
              </button>
            </div>
            {detail.error && <div className="p-5 text-sm text-rose-700">{detail.error}</div>}
            {lead && (
              <div className="p-5 space-y-4 text-sm">
                <div className="rounded-xl border border-slate-200 p-4 space-y-1">
                  <div className="text-[11px] font-bold uppercase text-slate-500">Kontakt</div>
                  <div className="font-mono">{lead.phone_e164}</div>
                  <div>{lead.email || '—'}</div>
                  <div>
                    {[lead.street, lead.house_number].filter(Boolean).join(' ')} {lead.postal_code} {lead.city}
                  </div>
                  <div className="text-xs text-slate-500">
                    Projekt: {lead.project_name || '—'} · Status: {STATUS_LABEL[lead.status] || lead.status} · Eingang: {fmt(lead.created_at)}
                  </div>
                </div>
                <div className="rounded-xl border-2 border-slate-900 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Unsere Entscheidung (sieht die Firma)</div>
                    {lead.extra_data?.platformReview ? (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${DECISION_STYLE[lead.extra_data.platformReview.decision] || 'bg-slate-100'}`}>
                        {lead.extra_data.platformReview.label}
                      </span>
                    ) : (
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-amber-50 text-amber-700">Zu prüfen</span>
                    )}
                  </div>
                  {lead.extra_data?.platformReview?.reason && <p className="text-xs text-slate-600">Begründung: {lead.extra_data.platformReview.reason}</p>}
                  <div className="flex flex-wrap gap-2">
                    <DecisionButtons ids={[lead.id]} small />
                  </div>
                  {lead.extra_data?.platformAroundhome && (
                    <p className="text-xs text-slate-500">
                      Aroundhome (nur intern): {lead.extra_data.platformAroundhome.ok ? lead.extra_data.platformAroundhome.partner?.label || 'gesendet' : 'fehlgeschlagen'}
                      {Number(lead.extra_data.platformAroundhome.partner?.money?.amount) > 0
                        ? ` · ${eur(lead.extra_data.platformAroundhome.partner.money.amount)} €`
                        : ''}
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
                    {lead.consent_verified ? <ShieldCheck className="w-4 h-4 text-emerald-600" /> : <ShieldAlert className="w-4 h-4 text-rose-600" />}
                    Einwilligung {lead.consent_verified ? 'nachgewiesen' : 'fehlt'}
                    {lead.dnc_flag && <span className="ml-2 rounded bg-red-600 text-white px-1.5">DNC</span>}
                  </div>
                  {(detail.provenance || []).map((p: any, i: number) => (
                    <div key={i} className="text-xs text-slate-600">
                      {p.source} · {p.consent_channel} · {p.opt_in_timestamp ? fmt(p.opt_in_timestamp) : ''}
                      {p.consent_text && <div className="italic text-slate-500">„{p.consent_text}“</div>}
                    </div>
                  ))}
                </div>
                {Array.isArray(detail.answers) && detail.answers.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Fragebogen</div>
                    <dl className="space-y-1">
                      {detail.answers.map((a: any, i: number) => (
                        <div key={i} className="flex justify-between gap-3 text-xs">
                          <dt className="text-slate-500">{a.question_label || a.question_code}</dt>
                          <dd className="font-semibold text-right">{a.value_raw}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                {(lead.extra_data?.notes || lead.extra_data?.hyperion?.notizen) && (
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-[11px] font-bold uppercase text-slate-500 mb-1">Notiz</div>
                    <p className="text-xs whitespace-pre-wrap">{lead.extra_data?.notes || lead.extra_data?.hyperion?.notizen}</p>
                  </div>
                )}
                {Array.isArray(detail.events) && detail.events.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-[11px] font-bold uppercase text-slate-500 mb-2">Verlauf</div>
                    <ul className="space-y-1 text-xs">
                      {detail.events.slice(0, 20).map((e: any, i: number) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span className="font-semibold">{e.event_type || e.eventType}</span>
                          <span className="text-slate-500">{e.created_at || e.createdAt ? fmt(e.created_at || e.createdAt) : ''}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-[11px] text-slate-400">
                  Kontaktdaten bearbeitet die Firma. Weiterleiten an Aroundhome / Leadnodes: Lead in der Liste auswählen. Ergebnisse und Vergütung der
                  Abnehmer sieht die Firma nicht – nur Ihre Entscheidung und Begründung.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
