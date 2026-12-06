'use client';

import React, { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';

interface Slots {
  advisors: { advisor: { id: string; name: string }; inArea: boolean; slots: string[] }[];
  smsConfigured: boolean;
}
interface Appointment {
  id: string;
  advisor: string;
  startsAt: string;
  status: string;
  smsStatus: string | null;
  smsError: string | null;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const dayTime = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
const STATUS: Record<string, string> = { BOOKED: 'gebucht', DONE: 'erledigt', NO_SHOW: 'nicht angetroffen', CANCELLED: 'abgesagt' };
const SMS: Record<string, string> = { GESENDET: 'SMS gesendet', FEHLER: 'SMS fehlgeschlagen', NICHT_EINGERICHTET: 'SMS nicht eingerichtet' };

const tomorrow = () => {
  const d = new Date(Date.now() + 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d);
};

/** Book the free water analysis for a lead (platform company). */
export function HanseBookingPanel({ leadId, postalCode, onChanged }: { leadId: string; postalCode?: string | null; onChanged?: (msg: string, ok: boolean) => void }) {
  const [list, setList] = useState<Appointment[]>([]);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(tomorrow());
  const [slots, setSlots] = useState<Slots | null>(null);
  const [sendSms, setSendSms] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch(`/api/hanse/leads/${leadId}/appointments`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setList(Array.isArray(d) ? d : []))
      .catch(() => undefined);
  useEffect(() => {
    load();
  }, [leadId]);
  useEffect(() => {
    if (!open) return;
    setSlots(null);
    fetch(`/api/hanse/calendar/slots?date=${date}${postalCode ? `&postalCode=${encodeURIComponent(postalCode)}` : ''}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSlots(d))
      .catch(() => setSlots(null));
  }, [open, date, postalCode]);

  const call = async (url: string, method: string, body: any, okText: (d: any) => string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => null);
      onChanged?.(res.ok ? okText(d) : d?.message || `HTTP ${res.status}`, res.ok);
      if (res.ok) {
        setOpen(false);
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const book = (advisorId: string, startsAt: string) =>
    call(`/api/hanse/leads/${leadId}/appointments`, 'POST', { advisorId, startsAt, sendSms: sendSms && slots?.smsConfigured }, (d) =>
      `Wasseranalyse gebucht: ${dayTime(startsAt)} (${d?.advisor || ''})${d?.sms?.status === 'GESENDET' ? ' – SMS gesendet' : d?.sms?.status === 'FEHLER' ? ` – SMS fehlgeschlagen: ${d.sms.error}` : ''}`,
    );

  const finish = (a: Appointment, status: string) => {
    let followUpDays: number | undefined;
    if (status === 'DONE') {
      const d = window.prompt('Analyse erledigt. Nachfass-Anruf für das Filterangebot in wie vielen Tagen?', '2');
      if (d === null) return;
      followUpDays = Number(d) || 2;
    } else if (!window.confirm(status === 'NO_SHOW' ? 'Kunde nicht angetroffen?' : 'Termin absagen?')) return;
    call(`/api/hanse/appointments/${a.id}`, 'PATCH', { status, followUpDays }, () => (status === 'DONE' ? 'Erledigt – Nachfass-Anruf angelegt.' : 'Gespeichert.'));
  };

  return (
    <div className="space-y-2">
      {list.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs rounded-lg bg-white border border-sky-200 px-3 py-2">
          <CalendarClock className="w-4 h-4 text-sky-700" />
          <span className="font-semibold">{dayTime(a.startsAt)}</span>
          <span>{a.advisor}</span>
          <span className={a.status === 'BOOKED' ? 'text-sky-700' : 'text-slate-500'}>{STATUS[a.status] || a.status}</span>
          {a.smsStatus && <span className={a.smsStatus === 'GESENDET' ? 'text-emerald-700' : 'text-amber-700'} title={a.smsError || ''}>{SMS[a.smsStatus] || a.smsStatus}</span>}
          {a.status === 'BOOKED' && (
            <span className="ml-auto flex gap-1">
              <button disabled={busy} onClick={() => finish(a, 'DONE')} className="px-2 py-0.5 rounded bg-sky-700 text-white">Erledigt</button>
              <button disabled={busy} onClick={() => finish(a, 'NO_SHOW')} className="px-2 py-0.5 rounded border border-slate-300">Nicht angetroffen</button>
              <button disabled={busy} onClick={() => finish(a, 'CANCELLED')} className="px-2 py-0.5 rounded border border-slate-300">Absagen</button>
            </span>
          )}
        </div>
      ))}
      {!open ? (
        <button onClick={() => setOpen(true)} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500">
          {list.some((a) => a.status === 'BOOKED') ? 'Termin verschieben' : 'Wasseranalyse-Termin buchen'}
        </button>
      ) : (
        <div className="rounded-lg bg-white border border-indigo-200 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded border border-slate-200 px-2 py-1" />
            {slots?.smsConfigured ? (
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={sendSms} onChange={(e) => setSendSms(e.target.checked)} /> SMS-Bestätigung an den Kunden
              </label>
            ) : (
              <span className="text-slate-400">SMS-Versand nicht eingerichtet</span>
            )}
            <button onClick={() => setOpen(false)} className="ml-auto text-slate-500">
              Schließen
            </button>
          </div>
          {!slots && <p className="text-slate-400">Freie Termine werden geladen…</p>}
          {slots && slots.advisors.length === 0 && <p className="text-slate-500">An diesem Tag arbeitet kein Berater (Berater unter „Hanse Wasserfilter“ anlegen).</p>}
          {slots?.advisors.map((a) => (
            <div key={a.advisor.id}>
              <div className="font-semibold text-slate-700">
                {a.advisor.name} {!a.inArea && <span className="font-normal text-amber-700">(außerhalb seines PLZ-Gebiets)</span>}
              </div>
              <div className="flex flex-wrap gap-1 mt-1">
                {a.slots.length === 0 && <span className="text-slate-400">ausgebucht</span>}
                {a.slots.map((s) => (
                  <button key={s} disabled={busy} onClick={() => book(a.advisor.id, s)} className="px-2 py-1 rounded border border-indigo-300 text-indigo-800 hover:bg-indigo-50">
                    {time(s)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
