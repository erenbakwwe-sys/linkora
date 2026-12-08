'use client';

import { Skeleton } from '@/components/ui/Skeleton';
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AppShell } from '@/components/shell/AppShell';
import { useAuth } from '@/context/AuthContext';
import { AlertCircle, Check, Copy, KeyRound, LogOut, ShieldCheck, ShieldOff } from 'lucide-react';

interface Status {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

const errorText = async (res: Response) => {
  const d = await res.json().catch(() => null);
  const m = d?.message;
  return (Array.isArray(m) ? m[0] : m) || `HTTP ${res.status}`;
};

/** Two-factor sign-in with an authenticator app (required for the platform administration). */
export default function SecurityPage() {
  const { user, logout } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    const res = await fetch('/api/security/2fa', { cache: 'no-store' });
    if (res.ok) setStatus(await res.json());
    else setError(await errorText(res));
  };
  useEffect(() => {
    load();
  }, []);

  const start = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/security/2fa/setup', { method: 'POST' });
      if (!res.ok) throw new Error(await errorText(res));
      const d = await res.json();
      const qr = await QRCode.toDataURL(d.otpauthUrl, { margin: 1, width: 220 });
      setSetup({ ...d, qr });
      setCode('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/security/2fa/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      if (!res.ok) throw new Error(await errorText(res));
      const d = await res.json();
      setRecovery(d.recoveryCodes || []);
      setSetup(null);
      setCode('');
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/security/2fa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      if (!res.ok) throw new Error(await errorText(res));
      setCode('');
      setRecovery(null);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    if (!recovery) return;
    await navigator.clipboard?.writeText(recovery.join('\n')).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <AppShell>
      <div className="max-w-2xl space-y-5">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" /> Sicherheit
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Zwei-Faktor-Anmeldung mit einer Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator, 1Password). Für die
            Plattform-Verwaltung ist sie Pflicht.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
          </div>
        )}

        {recovery && (
          <div className="notice-in rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
            <div className="font-bold text-amber-900">Wiederherstellungscodes – jetzt sicher aufbewahren</div>
            <p className="text-xs text-amber-800">
              Jeder Code funktioniert genau einmal, falls das Telefon verloren geht. Sie werden nicht noch einmal angezeigt.
            </p>
            <div className="grid grid-cols-2 gap-2 font-mono text-sm">
              {recovery.map((c) => (
                <div key={c} className="rounded-lg bg-white border border-amber-200 px-3 py-1.5 text-center">
                  {c}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={copyCodes} className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900">
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Kopieren
              </button>
              {!user?.mfa && (
                <button onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
                  <LogOut className="w-3.5 h-3.5" /> Abmelden und mit Code neu anmelden
                </button>
              )}
            </div>
            {!user?.mfa && (
              <p className="text-xs text-amber-800">
                Die aktuelle Sitzung wurde noch ohne zweiten Faktor gestartet. Für die Plattform-Verwaltung bitte einmal neu anmelden.
              </p>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          {!status && (
            <div className="space-y-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-64" />
            </div>
          )}

          {status && status.enabled && (
            <>
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <ShieldCheck className="w-4 h-4" /> Aktiv
                {status.enabledAt && <span className="font-normal text-slate-500">seit {new Date(status.enabledAt).toLocaleString('de-DE')}</span>}
              </div>
              <p className="text-xs text-slate-500">Verbleibende Wiederherstellungscodes: {status.recoveryCodesLeft}</p>
              <form onSubmit={disable} className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100">
                <label className="text-xs font-semibold text-slate-600 space-y-1">
                  <span className="block">Zum Abschalten aktuellen Code eingeben</span>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="one-time-code"
                    className="w-44 rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </label>
                <button disabled={busy || code.trim().length < 6} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">
                  <ShieldOff className="w-3.5 h-3.5" /> Abschalten
                </button>
              </form>
            </>
          )}

          {status && !status.enabled && !setup && (
            <>
              <p className="text-sm text-slate-600">Die Zwei-Faktor-Anmeldung ist nicht aktiv.</p>
              <button onClick={start} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                <KeyRound className="w-4 h-4" /> Einrichten
              </button>
            </>
          )}

          {status && !status.enabled && setup && (
            <form onSubmit={enable} className="space-y-4">
              <ol className="text-sm text-slate-600 list-decimal pl-5 space-y-1">
                <li>QR-Code mit der Authenticator-App scannen.</li>
                <li>Den 6-stelligen Code aus der App eingeben.</li>
              </ol>
              <div className="flex flex-wrap items-start gap-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qr} alt="QR-Code für die Authenticator-App" width={220} height={220} className="rounded-lg border border-slate-200" />
                <div className="text-xs text-slate-500 space-y-1 max-w-xs">
                  <div>Scannen nicht möglich? Schlüssel manuell eingeben:</div>
                  <div className="font-mono text-sm text-slate-800 break-all select-all">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  className="w-40 rounded-lg border border-slate-200 px-3 py-2 text-lg tracking-widest font-mono"
                />
                <button disabled={busy || code.trim().length < 6} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  Aktivieren
                </button>
                <button type="button" onClick={() => setSetup(null)} className="px-3 py-2.5 text-sm text-slate-500">
                  Abbrechen
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </AppShell>
  );
}
