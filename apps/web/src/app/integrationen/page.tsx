'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { useAuth } from '@/context/AuthContext';
import { KeyRound, Send, PhoneCall, ShieldCheck, Copy, Check, Trash2, AlertCircle, Plug } from 'lucide-react';

type Provider = 'vipcall' | 'leadnodes' | 'sip' | 'telnyx';
interface ProviderState {
  configured: boolean;
  settings: Record<string, any>;
  secrets: Record<string, string | null>;
  updatedAt: string | null;
  platformFallback?: boolean;
}

const mapToText = (m: Record<string, number> | undefined) =>
  m && Object.keys(m).length ? Object.entries(m).map(([k, v]) => `${k}:${v}`).join(', ') : '';

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secretHint?: string | null;
  type?: string;
  help?: string;
}) {
  const isSecret = props.secretHint !== undefined;
  return (
    <label className="block text-xs font-semibold text-slate-600 space-y-1">
      <span>
        {props.label}
        {isSecret && props.secretHint && <span className="ml-2 font-normal text-emerald-700">hinterlegt ({props.secretHint})</span>}
      </span>
      <input
        type={isSecret ? 'password' : props.type || 'text'}
        autoComplete={isSecret ? 'new-password' : 'off'}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={isSecret && props.secretHint ? 'leer lassen = unverändert' : props.placeholder}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal font-mono"
      />
      {props.help && <span className="block font-normal text-[11px] text-slate-400">{props.help}</span>}
    </label>
  );
}

/** A company's own access data for buyers and its SIP line. Secrets are never shown again. */
export default function IntegrationsPage() {
  const { tenant } = useAuth();
  const [data, setData] = useState<Record<Provider, ProviderState> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState<Provider | null>(null);
  const [copied, setCopied] = useState(false);
  const [check, setCheck] = useState<string>('');
  const [vip, setVip] = useState({ apiKey: '', webhookSecret: '', apiUrl: '' });
  const [ln, setLn] = useState({ token: '', leadTypes: '', dailyCaps: '', apiUrl: '' });
  const [tx, setTx] = useState({ apiKey: '', connectionId: '', apiUrl: '' });
  const [sip, setSip] = useState({ sipServer: '', sipPort: '', username: '', password: '', realm: '', callerId: '', transport: '' });

  const load = async () => {
    const res = await fetch('/api/integrations', { cache: 'no-store' });
    const d = await res.json().catch(() => null);
    if (!res.ok) return setError(d?.message || `HTTP ${res.status}`);
    setData(d);
    setVip({ apiKey: '', webhookSecret: '', apiUrl: d.vipcall.settings.apiUrl || '' });
    setLn({
      token: '',
      leadTypes: mapToText(d.leadnodes.settings.leadTypes),
      dailyCaps: mapToText(d.leadnodes.settings.dailyCaps),
      apiUrl: d.leadnodes.settings.apiUrl || '',
    });
    if (d.telnyx) setTx({ apiKey: '', connectionId: d.telnyx.settings.connectionId || '', apiUrl: d.telnyx.settings.apiUrl || '' });
    const s = d.sip.settings || {};
    setSip({
      sipServer: s.sipServer || '',
      sipPort: s.sipPort ? String(s.sipPort) : '',
      username: s.username || '',
      password: '',
      realm: s.realm || '',
      callerId: s.callerId || '',
      transport: s.transport || '',
    });
  };

  const [viaPlatform, setViaPlatform] = useState(false);
  useEffect(() => {
    load();
    fetch('/api/marketplace/delivery-mode')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setViaPlatform(!!d?.viaPlatform))
      .catch(() => {});
  }, []);

  const save = async (provider: Provider, body: Record<string, any>) => {
    setSaving(provider);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/integrations/${provider}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(Array.isArray(d?.message) ? d.message.join(', ') : d?.message || `HTTP ${res.status}`);
      setNotice('Gespeichert. Geheime Werte werden verschlüsselt abgelegt und nicht mehr angezeigt.');
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(null);
    }
  };

  const remove = async (provider: Provider, label: string) => {
    if (!window.confirm(`Zugangsdaten für ${label} löschen?`)) return;
    await fetch(`/api/integrations/${provider}`, { method: 'DELETE' });
    setNotice(`${label}: Zugangsdaten gelöscht.`);
    await load();
  };

  const testLeadnodes = async () => {
    setCheck('Prüfe …');
    const res = await fetch('/api/marketplace/leadnodes/check', { cache: 'no-store' });
    const d = await res.json().catch(() => null);
    setCheck(d?.message || `HTTP ${res.status}`);
  };

  const webhookUrl = tenant?.id && typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/vipcall/firma/${tenant.id}` : '';

  const status = (p: ProviderState | undefined) =>
    p?.configured ? (
      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">Eigener Zugang aktiv</span>
    ) : p?.platformFallback ? (
      <span className="text-[11px] font-bold text-sky-700 bg-sky-50 border border-sky-200 rounded-full px-2 py-0.5">Plattform-Zugang (Server)</span>
    ) : (
      <span className="text-[11px] font-bold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">Nicht eingerichtet</span>
    );

  const card = 'bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4';
  const btn = 'px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold';

  return (
    <AppShell>
      <div className="space-y-6 max-w-5xl">
        <div className="border-b pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Plug className="w-7 h-7 text-indigo-600" /> Integrationen
          </h1>
          <p className="text-sm text-slate-500 mt-1 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Ihre eigenen Zugänge zu Abnehmern und Ihrer Telefonleitung. Schlüssel werden verschlüsselt gespeichert und nie wieder angezeigt.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
          </div>
        )}
        {viaPlatform && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            Ihre Leads werden über Calendra an Aroundhome und Leadnodes weitergeleitet. Eigene Zugänge zu Abnehmern werden derzeit nicht verwendet;
            die Telefonleitung (SIP) gilt weiterhin.
          </div>
        )}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>}

        {/* VIP Call / Aroundhome */}
        <section className={card}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Send className="w-4 h-4 text-cyan-600" /> Aroundhome über VIP Call
            </h2>
            {status(data?.vipcall)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="API-Key" value={vip.apiKey} onChange={(v) => setVip({ ...vip, apiKey: v })} secretHint={data?.vipcall.secrets.apiKey ?? null} placeholder="lk_live_…" />
            <Field
              label="Webhook-Secret"
              value={vip.webhookSecret}
              onChange={(v) => setVip({ ...vip, webhookSecret: v })}
              secretHint={data?.vipcall.secrets.webhookSecret ?? null}
              placeholder="whsec_…"
              help="Damit Statusmeldungen (genehmigt, Storno …) automatisch ankommen."
            />
            <Field label="API-URL (optional)" value={vip.apiUrl} onChange={(v) => setVip({ ...vip, apiUrl: v })} placeholder="https://vipcalldailer.com/api/v1/leads" />
          </div>
          {webhookUrl && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-slate-700">Ihre Webhook-Adresse (im VIP-Call-Portal eintragen):</div>
              <div className="flex gap-2">
                <code className="flex-1 break-all rounded bg-white border border-slate-200 px-2 py-1.5">{webhookUrl}</code>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(webhookUrl).catch(() => {});
                    setCopied(true);
                  }}
                  className="shrink-0 flex items-center gap-1 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-50"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}
          <div className="flex justify-between">
            {data?.vipcall.configured ? (
              <button onClick={() => remove('vipcall', 'VIP Call')} className="flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                <Trash2 className="w-3.5 h-3.5" /> Löschen
              </button>
            ) : (
              <span />
            )}
            <button disabled={saving === 'vipcall'} onClick={() => save('vipcall', vip)} className={btn}>
              {saving === 'vipcall' ? 'Speichert…' : 'Speichern'}
            </button>
          </div>
        </section>

        {/* Leadnodes */}
        <section className={card}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-violet-600" /> Leadnodes
            </h2>
            {status(data?.leadnodes)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Persönlicher API-Token" value={ln.token} onChange={(v) => setLn({ ...ln, token: v })} secretHint={data?.leadnodes.secrets.token ?? null} placeholder="1234|…" />
            <Field
              label="Lead-Typen (Projekt:ID)"
              value={ln.leadTypes}
              onChange={(v) => setLn({ ...ln, leadTypes: v })}
              placeholder="photovoltaik:668, treppenlift:669"
              help="Die IDs stehen in Ihrem Leadnodes-Konto bei den freigeschalteten Lead-Typen."
            />
            <Field
              label="Tageslimit je Projekt (optional)"
              value={ln.dailyCaps}
              onChange={(v) => setLn({ ...ln, dailyCaps: v })}
              placeholder="treppenlift:5"
              help="Wie mit Leadnodes vereinbart; darüber wird nicht gesendet."
            />
            <Field label="API-URL (optional)" value={ln.apiUrl} onChange={(v) => setLn({ ...ln, apiUrl: v })} placeholder="https://app.leadnodes.com/api/v2/lead" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              {data?.leadnodes.configured && (
                <button onClick={() => remove('leadnodes', 'Leadnodes')} className="flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                  <Trash2 className="w-3.5 h-3.5" /> Löschen
                </button>
              )}
              {(data?.leadnodes.configured || data?.leadnodes.platformFallback) && (
                <button onClick={testLeadnodes} className="text-xs font-semibold text-violet-700 hover:underline">
                  Verbindung testen
                </button>
              )}
              {check && <span className="text-xs text-slate-600">{check}</span>}
            </div>
            <button disabled={saving === 'leadnodes'} onClick={() => save('leadnodes', ln)} className={btn}>
              {saving === 'leadnodes' ? 'Speichert…' : 'Speichern'}
            </button>
          </div>
        </section>

        {/* SIP line */}
        <section className={card}>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-emerald-600" /> Eigene Telefonleitung (SIP)
            </h2>
            {status(data?.sip)}
          </div>
          <p className="text-xs text-slate-500">
            Für die Softphones Ihrer Agenten (z. B. MicroSIP, Zoiper). Die Anrufer-ID ist die Nummer, die Ihre Kunden sehen; einzelnen Agenten können Sie
            unter „Benutzer“ eigene Nummern geben.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="SIP-Server" value={sip.sipServer} onChange={(v) => setSip({ ...sip, sipServer: v })} placeholder="sip.anbieter.de" />
            <Field label="Port" value={sip.sipPort} onChange={(v) => setSip({ ...sip, sipPort: v })} placeholder="5060" />
            <Field label="Transport" value={sip.transport} onChange={(v) => setSip({ ...sip, transport: v })} placeholder="UDP / TLS" />
            <Field label="Benutzername" value={sip.username} onChange={(v) => setSip({ ...sip, username: v })} />
            <Field label="Passwort" value={sip.password} onChange={(v) => setSip({ ...sip, password: v })} secretHint={data?.sip.secrets.password ?? null} />
            <Field label="Realm (optional)" value={sip.realm} onChange={(v) => setSip({ ...sip, realm: v })} />
            <Field label="Anrufer-ID" value={sip.callerId} onChange={(v) => setSip({ ...sip, callerId: v })} placeholder="+49 30 1234567" />
          </div>
          <div className="flex justify-between">
            {data?.sip.configured ? (
              <button onClick={() => remove('sip', 'SIP-Leitung')} className="flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                <Trash2 className="w-3.5 h-3.5" /> Löschen
              </button>
            ) : (
              <span />
            )}
            <button disabled={saving === 'sip'} onClick={() => save('sip', { ...sip, sipPort: sip.sipPort ? Number(sip.sipPort) : undefined })} className={btn}>
              {saving === 'sip' ? 'Speichert…' : 'Speichern'}
            </button>
          </div>
        </section>

        {/* Telnyx – phone numbers sold to the companies (platform only) */}
        {data?.telnyx && (
          <section className={card}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-600" /> Telnyx (Rufnummern-Shop)
              </h2>
              {status(data.telnyx)}
            </div>
            <p className="text-xs text-slate-500">
              Mit diesem Zugang kaufen die Firmen unter „Rufnummern“ deutsche Nummern. Der API-Key wird verschlüsselt gespeichert und nie wieder angezeigt.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="API-Key" value={tx.apiKey} onChange={(v) => setTx({ ...tx, apiKey: v })} secretHint={data.telnyx.secrets.apiKey ?? null} />
              <Field label="Connection-ID (für Anrufe über die Nummern)" value={tx.connectionId} onChange={(v) => setTx({ ...tx, connectionId: v })} />
            </div>
            <div className="flex justify-between">
              {data.telnyx.configured ? (
                <button onClick={() => remove('telnyx', 'Telnyx-Zugang')} className="flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline">
                  <Trash2 className="w-3.5 h-3.5" /> Löschen
                </button>
              ) : (
                <span />
              )}
              <button disabled={saving === 'telnyx'} onClick={() => save('telnyx', tx)} className={btn}>
                {saving === 'telnyx' ? 'Speichert…' : 'Speichern'}
              </button>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
