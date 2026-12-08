'use client';

import React, { useEffect, useState } from 'react';
import { Copy, Eye, KeyRound, Lock, PhoneCall } from 'lucide-react';
import { useI18n } from '@/context/I18nContext';

const T = {
  de: {
    title: 'SIP-Zugang für Ihre Softphones',
    intro: 'Ihre Agenten telefonieren mit MicroSIP oder Zoiper über diesen Zugang. Jedes Gespräch wird automatisch nach Minuten vom Guthaben abgebucht.',
    create: 'SIP-Zugang einrichten',
    creating: 'Wird eingerichtet…',
    server: 'SIP-Server',
    user: 'Benutzername',
    password: 'Passwort',
    show: 'Anzeigen',
    active: 'aktiv',
    blocked: 'gesperrt',
    blockedHint: 'Das Guthaben ist aufgebraucht – nach der Aufladung wird der Zugang automatisch wieder freigeschaltet.',
    topup: 'Guthaben aufladen',
    steps: 'Einrichtung in MicroSIP: Konto hinzufügen → SIP-Server, Benutzername und Passwort eintragen → Domain = SIP-Server → Speichern. Als Anrufer-ID erscheint Ihre Rufnummer.',
    copied: 'Kopiert',
  },
  tr: {
    title: 'Softphone\'larınız için SIP erişimi',
    intro: 'Agent\'larınız MicroSIP veya Zoiper ile bu hesap üzerinden arar. Her görüşme dakika olarak otomatik bakiyeden düşülür.',
    create: 'SIP erişimini kur',
    creating: 'Kuruluyor…',
    server: 'SIP sunucusu',
    user: 'Kullanıcı adı',
    password: 'Şifre',
    show: 'Göster',
    active: 'aktif',
    blocked: 'kapalı',
    blockedHint: 'Bakiye bitti – yükleme onaylanınca erişim otomatik açılır.',
    topup: 'Bakiye yükle',
    steps: 'MicroSIP kurulumu: Hesap ekle → SIP sunucusu, kullanıcı adı ve şifreyi gir → Domain = SIP sunucusu → Kaydet. Arayan numara olarak numaranız görünür.',
    copied: 'Kopyalandı',
  },
  en: {
    title: 'SIP access for your softphones',
    intro: 'Your agents call with MicroSIP or Zoiper over this access. Every call is charged per minute from your balance automatically.',
    create: 'Set up SIP access',
    creating: 'Setting up…',
    server: 'SIP server',
    user: 'Username',
    password: 'Password',
    show: 'Show',
    active: 'active',
    blocked: 'blocked',
    blockedHint: 'Your balance is used up – the access is switched on again automatically after the top-up.',
    topup: 'Top up balance',
    steps: 'MicroSIP: Add account → enter SIP server, username and password → Domain = SIP server → Save. Your number is shown as caller ID.',
    copied: 'Copied',
  },
};

/** The company's SIP access (softphones), created on the platform's carrier account. */
export function SipCard() {
  const { locale } = useI18n();
  const t = T[(['de', 'tr', 'en'].includes(locale) ? locale : 'de') as 'de' | 'tr' | 'en'];
  const [acc, setAcc] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  const load = () =>
    fetch('/api/telephony/sip', { cache: 'no-store' })
      .then((r) => r.json())
      .then(setAcc)
      .catch(() => undefined);
  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    setBusy(true);
    setErr('');
    const res = await fetch('/api/telephony/sip', { method: 'POST' });
    const d = await res.json().catch(() => null);
    if (!res.ok) setErr(d?.message || `HTTP ${res.status}`);
    else setAcc(d);
    setBusy(false);
  };
  const reveal = async () => {
    const res = await fetch('/api/telephony/sip/password', { cache: 'no-store' });
    const d = await res.json().catch(() => null);
    if (res.ok) setPw(d.password);
  };
  const copy = (k: string, v: string) => {
    navigator.clipboard?.writeText(v).catch(() => undefined);
    setCopied(k);
    setTimeout(() => setCopied(''), 1500);
  };

  if (!acc) return null;
  const row = (k: string, label: string, value: string, secret = false) => (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
      <div>
        <div className="text-[11px] text-slate-500">{label}</div>
        <div className="font-mono text-sm text-slate-900">{secret && !value ? '••••••••••••' : value}</div>
      </div>
      <div className="flex items-center gap-2">
        {secret && !value && (
          <button onClick={reveal} className="text-xs font-semibold text-sky-700 hover:underline inline-flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" /> {t.show}
          </button>
        )}
        {value && (
          <button onClick={() => copy(k, value)} className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1">
            <Copy className="w-3.5 h-3.5" /> {copied === k ? t.copied : ''}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3">
      <div className="flex items-center justify-between">
        <div className="font-bold text-slate-900 flex items-center gap-2">
          <PhoneCall className="w-4 h-4 text-emerald-600" /> {t.title}
        </div>
        {acc.exists && (
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${acc.active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
            {acc.active ? t.active : t.blocked}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-500">{t.intro}</p>
      {!acc.exists ? (
        <button onClick={create} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          <KeyRound className="w-4 h-4" /> {busy ? t.creating : t.create}
        </button>
      ) : (
        <>
          {!acc.active && (
            <div className="notice-in flex flex-wrap items-center gap-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              <Lock className="w-4 h-4" /> {t.blockedHint}
              <a href="/balance-costs" className="ml-auto font-semibold underline">
                {t.topup}
              </a>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {row('server', t.server, acc.server)}
            {row('user', t.user, acc.userName)}
            {row('pw', t.password, pw, true)}
          </div>
          <p className="text-[11px] text-slate-400">{t.steps}</p>
        </>
      )}
      {err && <p className="text-sm text-rose-600">{err}</p>}
    </div>
  );
}
