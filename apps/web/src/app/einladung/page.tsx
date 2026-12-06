'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';

type InviteInfo = { valid: true; email: string; name: string; tenantName: string } | { valid: false; reason: string };

/** Accepting an invitation: the invited administrator sets a password and is signed in. */
function InviteForm() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const router = useRouter();
  const { login } = useAuth();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [acceptAgb, setAcceptAgb] = useState(false);
  const [acceptAvv, setAcceptAvv] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) {
      setInfo({ valid: false, reason: 'Einladungslink unvollständig.' });
      return;
    }
    fetch(`/api/platform/invite?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setInfo(d?.valid ? d : { valid: false, reason: d?.reason || 'Einladungslink ungültig.' }))
      .catch(() => setInfo({ valid: false, reason: 'Server nicht erreichbar. Bitte später erneut versuchen.' }));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 10) return setError('Das Passwort muss mindestens 10 Zeichen lang sein.');
    if (password !== repeat) return setError('Die Passwörter stimmen nicht überein.');
    if (!acceptAgb || !acceptAvv) return setError('Bitte AGB und Auftragsverarbeitungsvertrag (AVV) akzeptieren.');
    if (!info || !info.valid) return;
    setSaving(true);
    try {
      const res = await fetch('/api/platform/invite/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, acceptAgb, acceptAvv }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
      await login(info.email, password);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Fehler');
      setSaving(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#070c16] flex flex-col justify-center py-12 px-4 text-slate-100">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/linkora-logo-white.png" alt="Linkora" className="mx-auto h-12 w-auto" width={188} height={48} />
        <h1 className="mt-5 text-2xl font-black tracking-tight text-white">Einladung annehmen</h1>
      </div>
      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-[#0b1220]/90 py-8 px-6 sm:px-10 rounded-3xl border border-slate-700/60 shadow-2xl">
          {!info && <p className="text-sm text-slate-400 text-center">Einladung wird geprüft…</p>}
          {info && !info.valid && (
            <div className="space-y-4 text-center">
              <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
              <p className="text-sm text-slate-200">{info.reason}</p>
              <a href="/login" className="inline-block text-sm font-semibold text-sky-300 hover:text-sky-200">
                Zur Anmeldung
              </a>
            </div>
          )}
          {info && info.valid && (
            <form onSubmit={submit} className="space-y-4">
              <div className="rounded-2xl bg-slate-900/70 border border-slate-700 px-4 py-3 text-sm">
                <div className="flex items-center gap-2 font-semibold text-white">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {info.tenantName}
                </div>
                <div className="text-slate-400 mt-1">
                  {info.name} · {info.email}
                </div>
              </div>
              <label className="block text-xs font-semibold text-slate-300 space-y-1">
                <span>Neues Passwort (mind. 10 Zeichen)</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-300 space-y-1">
                <span>Passwort wiederholen</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <div className="space-y-2 rounded-2xl bg-slate-900/50 border border-slate-700 px-4 py-3 text-xs text-slate-300">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={acceptAgb} onChange={(e) => setAcceptAgb(e.target.checked)} className="mt-0.5" />
                  <span>
                    Ich akzeptiere im Namen von <b>{info.tenantName}</b> die{' '}
                    <a href="/rechtliches/agb" target="_blank" rel="noopener" className="text-sky-300 underline">
                      Allgemeinen Geschäftsbedingungen (AGB)
                    </a>
                    .
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={acceptAvv} onChange={(e) => setAcceptAvv(e.target.checked)} className="mt-0.5" />
                  <span>
                    Ich schließe im Namen von <b>{info.tenantName}</b> den{' '}
                    <a href="/rechtliches/avv" target="_blank" rel="noopener" className="text-sky-300 underline">
                      Auftragsverarbeitungsvertrag (AVV, Art. 28 DSGVO)
                    </a>{' '}
                    ab. Der Plattformbetreiber kann die Leads unserer Firma einsehen und bearbeiten.
                  </span>
                </label>
                <p className="text-[11px] text-slate-500">Zeitpunkt, IP-Adresse und Browser der Zustimmung werden gespeichert.</p>
              </div>
              {error && <p className="text-sm text-rose-300">{error}</p>}
              <button
                type="submit"
                disabled={saving || !acceptAgb || !acceptAvv}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 py-2.5 text-sm font-bold text-white"
              >
                <Lock className="w-4 h-4" /> {saving ? 'Wird gespeichert…' : 'Passwort festlegen & anmelden'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <InviteForm />
    </Suspense>
  );
}
