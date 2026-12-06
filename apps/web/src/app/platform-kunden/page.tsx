'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { MfaRequiredNotice } from '@/components/shell/MfaRequiredNotice';
import { Network, PlusCircle, Copy, Check, RefreshCw, Link2, Power, AlertCircle } from 'lucide-react';

interface Customer {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  users: number;
  activeUsers: number;
  leads: number;
  admin: { name: string; email: string; accepted: boolean; inviteExpiresAt: string | null } | null;
  directDeliveryAllowed?: boolean;
}

const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '—');

/** Companies that use Linkora for their own call center. Only for administrators of the platform company. */
export default function PlatformCustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', adminName: '', adminEmail: '' });
  const [saving, setSaving] = useState(false);
  const [invite, setInvite] = useState<{ company: string; email: string; url: string; expires: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [legal, setLegal] = useState<Record<string, { AGB: string | null; AVV: string | null }>>({});
  const [accessLog, setAccessLog] = useState<{ id: string; company: string; label: string; lead: string | null; by: string | null; ip: string | null; at: string }[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform/customers', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
      setCustomers(Array.isArray(data) ? data : []);
      setError('');
    } catch (e: any) {
      setError(e.message || 'Fehler beim Laden');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    fetch('/api/platform/legal', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: any) => setLegal(d && typeof d === 'object' ? d : {}))
      .catch(() => undefined);
    fetch('/api/platform/access-log', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setAccessLog(Array.isArray(d) ? d.slice(0, 100) : []))
      .catch(() => undefined);
  }, []);

  const showInvite = (company: string, email: string, path: string, expires: string) => {
    setCopied(false);
    setInvite({ company, email, url: `${window.location.origin}${path}`, expires });
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/platform/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(Array.isArray(data?.message) ? data.message.join(', ') : data?.message || `HTTP ${res.status}`);
      showInvite(form.name, data.adminEmail, data.invitePath, data.inviteExpiresAt);
      setForm({ name: '', adminName: '', adminEmail: '' });
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // applications from the "Partner werden" page
  const [applications, setApplications] = useState<any[]>([]);
  const loadApplications = () =>
    fetch('/api/platform/partner-applications', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setApplications(Array.isArray(d) ? d : []))
      .catch(() => undefined);
  useEffect(() => {
    loadApplications();
  }, []);
  const decide = async (a: any, accept: boolean) => {
    if (!window.confirm(accept ? `„${a.company}“ annehmen und Firma mit Einladungslink anlegen?` : `Bewerbung von „${a.company}“ ablehnen?`)) return;
    const res = await fetch(`/api/platform/partner-applications/${a.id}/${accept ? 'accept' : 'reject'}`, { method: 'POST' });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setError(d?.message || `HTTP ${res.status}`);
      return;
    }
    if (accept) {
      showInvite(a.company, d.adminEmail, d.invitePath, d.inviteExpiresAt);
      await load();
    }
    await loadApplications();
  };

  const reinvite = async (c: Customer) => {
    setError('');
    const res = await fetch(`/api/platform/customers/${c.id}/invite`, { method: 'POST' });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setError(data?.message || `HTTP ${res.status}`);
    showInvite(c.name, c.admin?.email || '', data.invitePath, data.inviteExpiresAt);
    await load();
  };

  const toggleActive = async (c: Customer) => {
    if (c.isActive && !window.confirm(`„${c.name}“ deaktivieren? Alle Benutzer dieser Firma können sich dann nicht mehr anmelden.`)) return;
    const res = await fetch(`/api/platform/customers/${c.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !c.isActive }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.message || `HTTP ${res.status}`);
    }
    await load();
  };

  const toggleDirect = async (c: Customer) => {
    const allow = !c.directDeliveryAllowed;
    const text = allow
      ? `„${c.name}“ darf dann selbst an Aroundhome / Leadnodes senden und den Lead-Status selbst festlegen. Fortfahren?`
      : `Leads von „${c.name}“ gehen dann wieder zuerst an Sie; Sie leiten weiter und legen den Status fest. Fortfahren?`;
    if (!window.confirm(text)) return;
    const res = await fetch(`/api/platform/customers/${c.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directDeliveryAllowed: allow }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.message || `HTTP ${res.status}`);
    }
    await load();
  };

  const copy = async () => {
    if (!invite) return;
    await navigator.clipboard.writeText(invite.url).catch(() => {});
    setCopied(true);
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <MfaRequiredNotice />
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Network className="w-7 h-7 text-sky-700" />
              Firmen auf der Plattform
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Callcenter, die Linkora für ihr eigenes Geschäft nutzen. Jede Firma sieht nur ihre eigenen Daten. Ihre Leads sehen Sie als
              Plattform-Betreiber unter „Leads aller Firmen“.
            </p>
          </div>
          <button
            onClick={load}
            className="self-start flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Aktualisieren
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
          </div>
        )}

        {invite && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-2">
            <div className="text-sm font-semibold text-sky-900">
              Einladungslink für {invite.email} ({invite.company})
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input readOnly value={invite.url} className="flex-1 rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-mono text-slate-700" />
              <button
                onClick={copy}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Kopiert' : 'Link kopieren'}
              </button>
            </div>
            <p className="text-xs text-sky-800">
              Gültig bis {fmtDate(invite.expires)}, nur einmal verwendbar. Schicken Sie den Link persönlich an den Firmen-Admin (z. B. per E-Mail). Er
              wird hier nicht noch einmal angezeigt – bei Bedarf einen neuen Link erzeugen.
            </p>
          </div>
        )}

        <form onSubmit={create} className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-emerald-600" /> Neue Firma einladen
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs font-semibold text-slate-600 space-y-1">
              <span>Firmenname</span>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="z. B. Muster Callcenter GmbH"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600 space-y-1">
              <span>Name Firmen-Admin</span>
              <input
                required
                value={form.adminName}
                onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                placeholder="Vorname Nachname"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600 space-y-1">
              <span>E-Mail Firmen-Admin</span>
              <input
                required
                type="email"
                value={form.adminEmail}
                onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
                placeholder="admin@firma.de"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Die Firma startet mit den Standardprodukten (Photovoltaik, Treppenlift …). Eigene Zugänge zu Abnehmern hinterlegt sie später selbst.
            </p>
            <button
              type="submit"
              disabled={saving}
              className="shrink-0 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? 'Wird angelegt…' : 'Firma anlegen & Link erzeugen'}
            </button>
          </div>
        </form>

        {applications.length > 0 && (
          <div className="bg-white rounded-xl border border-sky-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b bg-sky-50/60">
              <h2 className="font-bold text-slate-900">Bewerbungen („Partner werden“)</h2>
              <p className="text-xs text-slate-500">Annehmen legt die Firma an und erzeugt den Einladungslink für den Ansprechpartner.</p>
            </div>
            <div className="divide-y divide-slate-100">
              {applications.map((a) => (
                <div key={a.id} className={`px-4 py-3 flex flex-wrap items-start gap-3 text-sm ${a.status === 'NEU' ? '' : 'text-slate-400'}`}>
                  <div className="flex-1 min-w-[240px]">
                    <div className="font-semibold text-slate-900">
                      {a.company} <span className="font-normal text-xs text-slate-400">· {fmtDate(a.createdAt)}</span>
                    </div>
                    <div className="text-xs">
                      {a.contactName} · {a.email}
                      {a.phone ? ` · ${a.phone}` : ''}
                      {a.agents ? ` · ${a.agents} Agenten` : ''}
                    </div>
                    {a.message && <div className="text-xs text-slate-500 mt-1 whitespace-pre-line">{a.message}</div>}
                  </div>
                  {a.status === 'NEU' ? (
                    <div className="flex gap-2">
                      <button onClick={() => decide(a, true)} className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold">
                        Annehmen
                      </button>
                      <button onClick={() => decide(a, false)} className="px-2.5 py-1 rounded-md border border-slate-300 text-xs font-semibold text-slate-600">
                        Ablehnen
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-semibold">{a.status === 'ANGENOMMEN' ? `Angenommen${a.tenantName ? ` → ${a.tenantName}` : ''}` : 'Abgelehnt'}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b">
                <tr>
                  <th className="py-3 px-4">Firma</th>
                  <th className="py-3 px-4">Firmen-Admin</th>
                  <th className="py-3 px-4">Benutzer</th>
                  <th className="py-3 px-4">Leads</th>
                  <th className="py-3 px-4">Weiterleitung</th>
                  <th className="py-3 px-4">AGB / AVV</th>
                  <th className="py-3 px-4">Seit</th>
                  <th className="py-3 px-4 text-right">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id} className={c.isActive ? '' : 'bg-slate-50 text-slate-400'}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{c.slug}</div>
                      {!c.isActive && <span className="text-[10px] font-bold text-rose-600">DEAKTIVIERT</span>}
                    </td>
                    <td className="py-3 px-4">
                      {c.admin ? (
                        <>
                          <div>{c.admin.name}</div>
                          <div className="text-xs text-slate-500">{c.admin.email}</div>
                          {c.admin.accepted ? (
                            <span className="text-[10px] font-bold text-emerald-700">Einladung angenommen</span>
                          ) : (
                            <span className="text-[10px] font-bold text-amber-700">
                              Eingeladen{c.admin.inviteExpiresAt ? ` · Link gültig bis ${fmtDate(c.admin.inviteExpiresAt)}` : ' · Link abgelaufen'}
                            </span>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      {c.activeUsers} / {c.users}
                    </td>
                    <td className="py-3 px-4 tabular-nums">{c.leads}</td>
                    <td className="py-3 px-4 text-xs">
                      <button
                        onClick={() => toggleDirect(c)}
                        className={`rounded-full px-2 py-0.5 font-semibold border ${
                          c.directDeliveryAllowed ? 'border-slate-300 text-slate-700 bg-white' : 'border-sky-200 text-sky-800 bg-sky-50'
                        }`}
                        title="Klicken zum Umschalten"
                      >
                        {c.directDeliveryAllowed ? 'Firma sendet selbst' : 'Über Calendra'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[11px] whitespace-nowrap">
                      {(['AGB', 'AVV'] as const).map((d) => (
                        <div key={d} className={legal[c.id]?.[d] ? 'text-emerald-700' : 'text-amber-700'}>
                          {d}: {legal[c.id]?.[d] ? fmtDate(legal[c.id]?.[d]) : 'offen'}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4 text-xs">{fmtDate(c.createdAt)}</td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-2">
                        {c.admin && !c.admin.accepted && c.isActive && (
                          <button
                            onClick={() => reinvite(c)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Link2 className="w-3.5 h-3.5" /> Neuer Link
                          </button>
                        )}
                        <button
                          onClick={() => toggleActive(c)}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-semibold ${
                            c.isActive ? 'border-rose-200 text-rose-700 hover:bg-rose-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" /> {c.isActive ? 'Deaktivieren' : 'Aktivieren'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && customers.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      Noch keine Firmen eingeladen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b">
            <h2 className="font-bold text-slate-900">Zugriffsprotokoll</h2>
            <p className="text-xs text-slate-500">Wer hat wann Leads welcher Firma angesehen, exportiert, bewertet oder weitergeleitet. Die Firmen sehen ihre Einträge ebenfalls.</p>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b sticky top-0">
                <tr>
                  <th className="py-2 px-4">Zeitpunkt</th>
                  <th className="py-2 px-4">Person</th>
                  <th className="py-2 px-4">Firma</th>
                  <th className="py-2 px-4">Aktion</th>
                  <th className="py-2 px-4">Lead</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accessLog.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-4 text-xs whitespace-nowrap">{new Date(a.at).toLocaleString('de-DE')}</td>
                    <td className="py-2 px-4 text-xs">{a.by || '—'}</td>
                    <td className="py-2 px-4">{a.company}</td>
                    <td className="py-2 px-4">{a.label}</td>
                    <td className="py-2 px-4">{a.lead || '—'}</td>
                  </tr>
                ))}
                {accessLog.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                      Noch keine Zugriffe protokolliert.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
