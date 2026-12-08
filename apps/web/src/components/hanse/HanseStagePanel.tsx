'use client';

import { Check, Clock } from 'lucide-react';

/** Steps of a filter sale on the phone (same keys as the API). */
const STEPS: [string, string][] = [
  ['ANALYSE_VEREINBART', 'Analyse vereinbart'],
  ['ERGEBNIS_DA', 'Ergebnis liegt vor'],
  ['ANGEBOT', 'Angebot gemacht'],
  ['KLARNA_BEANTRAGT', 'Ratenkauf beantragt'],
  ['VERKAUFT', 'Verkauft'],
];

/** Buttons: stage, label, default days until the next call, question for the days. */
const ACTIONS: [string, string, string, string][] = [
  ['ANALYSE_VEREINBART', 'Analyse vereinbart', '7', 'Wasseranalyse vereinbart. In wie vielen Tagen nach dem Ergebnis fragen? (leer = kein Rückruf)'],
  ['ERGEBNIS_DA', 'Ergebnis liegt vor', '1', 'Ergebnis liegt vor. Filterangebot in wie vielen Tagen anrufen? (leer = kein Rückruf)'],
  ['ANGEBOT', 'Angebot gemacht – Kunde überlegt', '2', 'Kunde überlegt. Erneut anrufen in wie vielen Tagen? (leer = kein Rückruf)'],
  ['KLARNA_BEANTRAGT', 'Ratenkauf beantragt', '1', 'Ratenkauf beantragt. Entscheidung nachfragen in wie vielen Tagen? (leer = kein Rückruf)'],
  ['KLARNA_ABGELEHNT', 'Ratenkauf abgelehnt', '1', 'Ratenkauf abgelehnt. Andere Zahlungsart besprechen in wie vielen Tagen? (leer = kein Rückruf)'],
];

const WIDERRUF_DAYS = 14;
const fmt = (s?: string) => (s ? new Date(s).toLocaleDateString('de-DE') : '');

export function HanseStagePanel({
  lead,
  busy,
  call,
}: {
  lead: any;
  busy: boolean;
  call: (url: string, body: any, okText: string) => Promise<void>;
}) {
  const h = lead?.extra_data?.hanse || {};
  const history: any[] = Array.isArray(h.stages) ? h.stages : [];
  const at = (k: string) => history.filter((x) => x.stage === k).slice(-1)[0]?.at as string | undefined;
  const reached = new Set(history.map((x) => x.stage));
  if (h.appointment) reached.add('ANALYSE_VEREINBART');
  if (h.analysisDoneAt) reached.add('ERGEBNIS_DA');
  const sold = lead?.status === 'SOLD' || reached.has('VERKAUFT') || reached.has('WIDERRUF');
  if (sold) reached.add('VERKAUFT');
  const pending = !!h.saleReported && !sold;
  const widerruf = reached.has('WIDERRUF');
  const closed = sold || widerruf || h.stage === 'KEIN_INTERESSE' || pending;
  const soldAt = h.sale?.soldAt || h.saleReported?.at || at('VERKAUFT') || h.commission?.bookedAt;
  const periodEnd = soldAt ? new Date(Date.parse(soldAt) + WIDERRUF_DAYS * 86400000) : null;
  const inPeriod = !!periodEnd && periodEnd.getTime() > Date.now();
  const last = Math.max(-1, ...STEPS.map(([k], i) => (reached.has(k) ? i : -1)));

  const setStage = (stage: string, label: string, def: string, question: string) => {
    const days = window.prompt(question, def);
    if (days === null) return;
    call(`/api/hanse/leads/${lead.id}/stage`, { stage, followUpDays: Number(days) || 0 }, `${label} – gespeichert.`);
  };

  return (
    <div className="rounded-lg bg-white/70 border border-sky-200 p-3 space-y-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-sky-800">Verkaufsweg</div>
      <ol className="flex flex-wrap items-center gap-1 text-[11px]">
        {STEPS.map(([k, label], i) => {
          const done = i <= last;
          return (
            <li key={k} className="flex items-center gap-1">
              <span
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
                  done ? (k === 'VERKAUFT' && widerruf ? 'bg-rose-100 text-rose-800 line-through' : 'bg-sky-600 text-white') : 'bg-slate-100 text-slate-400'
                }`}
                title={at(k) ? new Date(at(k) as string).toLocaleString('de-DE') : ''}
              >
                {done && <Check className="w-3 h-3" />}
                {label}
                {at(k) && <span className="font-normal opacity-80">{fmt(at(k))}</span>}
              </span>
              {i < STEPS.length - 1 && <span className="text-slate-300">›</span>}
            </li>
          );
        })}
      </ol>
      {reached.has('KLARNA_ABGELEHNT') && !sold && <p className="text-[11px] text-amber-700">Ratenkauf wurde abgelehnt ({fmt(at('KLARNA_ABGELEHNT'))}).</p>}
      {h.followUpAt && !closed && (
        <p className="text-[11px] text-sky-900 flex items-center gap-1">
          <Clock className="w-3 h-3" /> Nächster Anruf: {new Date(h.followUpAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' })}
        </p>
      )}
      {pending && <p className="text-[11px] text-slate-600">Verkauf gemeldet – wartet auf Bestätigung durch Calendra.</p>}
      {widerruf ? (
        <p className="text-[11px] text-rose-700 font-semibold">
          Widerrufen am {fmt(h.widerruf?.at || at('WIDERRUF'))}
          {h.widerruf?.note ? ` – ${h.widerruf.note}` : ''}
          {h.widerruf?.commissionAlreadyPaid ? ' · Provision war bereits ausgezahlt und wird verrechnet.' : ''}
        </p>
      ) : (
        (sold || pending) &&
        periodEnd && (
          <p className={`text-[11px] font-semibold ${inPeriod ? 'text-amber-700' : 'text-emerald-700'}`}>
            {inPeriod ? `Widerrufsfrist läuft bis ${periodEnd.toLocaleDateString('de-DE')}` : `Widerrufsfrist abgelaufen am ${periodEnd.toLocaleDateString('de-DE')} – Verkauf sicher`}
          </p>
        )
      )}
      <div className="flex flex-wrap gap-1.5">
        {!closed &&
          ACTIONS.filter(([k]) => k === 'KLARNA_ABGELEHNT' ? reached.has('KLARNA_BEANTRAGT') && !reached.has('KLARNA_ABGELEHNT') : !reached.has(k) || k === 'ANGEBOT').map(([k, label, def, q]) => (
            <button
              key={k}
              type="button"
              disabled={busy}
              onClick={() => setStage(k, label, def, q)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-sky-300 bg-white text-sky-800 hover:bg-sky-50 disabled:opacity-50"
            >
              {label}
            </button>
          ))}
        {(sold || pending) && !widerruf && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const note = window.prompt('Widerruf des Kunden – Grund:', 'Widerruf durch den Kunden');
              if (note === null) return;
              call(`/api/hanse/leads/${lead.id}/widerruf`, { note }, 'Widerruf erfasst.');
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            Widerruf erfassen
          </button>
        )}
      </div>
    </div>
  );
}
