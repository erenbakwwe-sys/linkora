'use client';

import React, { useState } from 'react';
import { CheckCircle2, Droplets, Send } from 'lucide-react';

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
    <div className="min-h-screen bg-[#070c16] text-slate-100 py-12 px-4">
      <div className="max-w-2xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <Droplets className="w-10 h-10 text-sky-400 mx-auto" />
          <h1 className="text-3xl font-black tracking-tight">Partner werden – Hanse Wasserfilter</h1>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            Für Callcenter: Vereinbaren Sie kostenlose Wasseranalysen und verdienen Sie an jedem verkauften Wasserfilter – entweder Sie übergeben
            den Kontakt an uns, oder Sie führen das Filterangebot selbst. Die Plattform zur Erfassung der Leads stellen wir bereit.
          </p>
        </div>
        <div className="bg-[#0b1220]/90 rounded-3xl border border-slate-700/60 p-6 sm:p-8">
          {sent ? (
            <div className="text-center space-y-3 py-6">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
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
