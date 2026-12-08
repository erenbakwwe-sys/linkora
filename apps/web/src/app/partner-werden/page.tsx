'use client';

import React, { useState } from 'react';
import { CheckCircle2, Droplets, Handshake, PhoneCall, Send, Wallet } from 'lucide-react';

/** Call centers apply to join the Hanse Wasserfilter partner programme. */
export default function PartnerPage() {
  const [form, setForm] = useState({ company: '', contactName: '', email: '', phone: '', agents: '', message: '', website: '' });
  const [privacy, setPrivacy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!privacy) return setError('Bitte der Verarbeitung Ihrer Angaben zustimmen.');
    setBusy(true);
    try {
      const res = await fetch('/api/platform/partner-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, agents: form.agents ? Number(form.agents) : undefined, privacy }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error((Array.isArray(d?.message) ? d.message[0] : d?.message) || `HTTP ${res.status}`);
      setSent(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const f = (k: keyof typeof form, label: string, type = 'text', required = false) => (
    <label className="block text-xs font-semibold text-slate-300 space-y-1">
      <span>
        {label}
        {required && ' *'}
      </span>
      <input
        type={type}
        required={required}
        value={form[k]}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
        className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
      />
    </label>
  );

  return (
    <div className="relative min-h-screen bg-[#070c16] text-slate-100 py-12 px-4 overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="orb-drift absolute -top-24 -left-24 w-[28rem] h-[28rem] rounded-full bg-sky-500/15 blur-3xl" />
        <div className="orb-drift absolute top-1/3 -right-32 w-[26rem] h-[26rem] rounded-full bg-cyan-400/10 blur-3xl" style={{ animationDelay: '-5s' }} />
        <div className="orb-drift absolute -bottom-32 left-1/3 w-[30rem] h-[22rem] rounded-full bg-indigo-600/10 blur-3xl" style={{ animationDelay: '-9s' }} />
      </div>
      <div className="relative max-w-2xl mx-auto space-y-8 stagger-items">
        <div className="text-center space-y-3">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shadow-lg shadow-sky-500/10">
            <Droplets className="w-8 h-8 text-sky-300" />
          </div>
          <h1 className="text-3xl font-black tracking-tight">Partner werden – Hanse Wasserfilter</h1>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            Für Callcenter: Vereinbaren Sie kostenlose Wasseranalysen und verdienen Sie an jedem verkauften Wasserfilter – entweder Sie übergeben
            den Kontakt an uns, oder Sie führen das Filterangebot selbst. Die Plattform zur Erfassung der Leads stellen wir bereit.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger-items">
          {[
            [PhoneCall, 'Wasseranalyse vereinbaren', 'Ihre Agenten bieten Haushalten eine kostenlose Wasseranalyse an.'],
            [Handshake, 'Übergeben oder selbst anbieten', 'Wir übernehmen Analyse und Filterangebot – oder Sie telefonieren selbst nach.'],
            [Wallet, 'Provision je Verkauf', 'Für jeden verkauften Wasserfilter erhalten Sie eine feste Provision mit Gutschrift.'],
          ].map(([Icon, title, text]: any) => (
            <div key={title} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 backdrop-blur-sm transition hover:bg-white/[0.07] hover:-translate-y-0.5">
              <Icon className="w-5 h-5 text-sky-300" />
              <div className="mt-2 text-sm font-bold text-white">{title}</div>
              <div className="mt-1 text-xs text-slate-400 leading-relaxed">{text}</div>
            </div>
          ))}
        </div>
        <div className="bg-[#0b1220]/90 backdrop-blur-xl rounded-3xl border border-slate-700/60 p-6 sm:p-8 shadow-2xl shadow-black/40">
          {sent ? (
            <div className="notice-in text-center space-y-3 py-6">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <p className="text-lg font-bold">Vielen Dank für Ihre Bewerbung!</p>
              <p className="text-sm text-slate-400">Wir prüfen Ihre Angaben und melden uns mit Ihrem Zugang.</p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {f('company', 'Firmenname', 'text', true)}
                {f('contactName', 'Ansprechpartner', 'text', true)}
                {f('email', 'E-Mail', 'email', true)}
                {f('phone', 'Telefon', 'tel')}
                {f('agents', 'Anzahl Agenten', 'number')}
              </div>
              <label className="block text-xs font-semibold text-slate-300 space-y-1">
                <span>Nachricht</span>
                <textarea
                  rows={4}
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              {/* hidden from people; bots fill it */}
              <input
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="absolute -left-[9999px] w-px h-px opacity-0"
                name="website"
              />
              <label className="flex items-start gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-0.5" />
                <span>
                  Ich stimme zu, dass meine Angaben zur Bearbeitung der Bewerbung gespeichert werden (
                  <a href="/de/datenschutz" className="underline text-sky-300" target="_blank" rel="noopener">
                    Datenschutz
                  </a>
                  ).
                </span>
              </label>
              {error && <p className="text-sm text-rose-300">{error}</p>}
              <button
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 py-3 text-sm font-bold text-white"
              >
                <Send className="w-4 h-4" /> {busy ? 'Wird gesendet…' : 'Bewerbung senden'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
