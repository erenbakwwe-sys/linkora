'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { Inbox, RefreshCw, Search, X, Building2, ShieldCheck, ShieldAlert } from 'lucide-react';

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
}
interface Company {
  id: string;
  name: string;
  leads: number;
  today: number;
}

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
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(p), limit: '50' });
      if (tenantId) qs.set('tenantId', tenantId);
      if (status !== 'ALL') qs.set('status', status);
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
  }, [tenantId, status]);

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

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b">
                <tr>
                  <th className="py-3 px-4">Eingang</th>
                  <th className="py-3 px-4">Firma</th>
                  <th className="py-3 px-4">Kunde</th>
                  <th className="py-3 px-4">Projekt</th>
                  <th className="py-3 px-4">Telefon</th>
                  <th className="py-3 px-4">Ort</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Weitergeleitet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => open(r.id)} className="hover:bg-sky-50/50 cursor-pointer">
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{fmt(r.created_at)}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">{r.tenant_name}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {r.first_name} {r.last_name}
                      </div>
                      <div className="text-xs text-slate-500">{r.email || '—'}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">{r.project_name || '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs">{r.phone_e164}</td>
                    <td className="py-3 px-4 text-xs">{[r.postal_code, r.city].filter(Boolean).join(' ') || '—'}</td>
                    <td className="py-3 px-4 text-xs">{STATUS_LABEL[r.status] || r.status}</td>
                    <td className="py-3 px-4 text-[11px]">
                      {r.sent_aroundhome && <span className="mr-1 rounded bg-cyan-50 text-cyan-800 px-1.5 py-0.5">Aroundhome</span>}
                      {r.sent_leadnodes && <span className="rounded bg-violet-50 text-violet-800 px-1.5 py-0.5">Leadnodes</span>}
                      {!r.sent_aroundhome && !r.sent_leadnodes && <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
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
                <p className="text-[11px] text-slate-400">Nur Ansicht. Bearbeiten und Weiterleiten erfolgt durch die jeweilige Firma.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
