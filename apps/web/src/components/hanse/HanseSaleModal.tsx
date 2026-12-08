'use client';

import React, { useEffect, useState } from 'react';

interface Model {
  id: string;
  name: string;
  listPrice: number | null;
}

export interface HanseSale {
  modelId: string;
  priceGross: number;
  payment: 'EINMAL' | 'RATEN';
  installments?: number;
}

/** Sale details (model, price, payment) for the revenue report. */
export function HanseSaleModal(props: {
  title: string;
  withNote?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (sale: HanseSale, note: string) => void;
}) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [modelId, setModelId] = useState('');
  const [price, setPrice] = useState('');
  const [payment, setPayment] = useState<'EINMAL' | 'RATEN'>('EINMAL');
  const [installments, setInstallments] = useState('24');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/hanse/models', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setModels(Array.isArray(d) ? d : []))
      .catch(() => setModels([]));
  }, []);

  const pick = (id: string) => {
    setModelId(id);
    const m = models?.find((x) => x.id === id);
    if (m?.listPrice && !price) setPrice(String(m.listPrice).replace('.', ','));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(price.replace(/\./g, '').replace(',', '.'));
    if (!modelId) return setError('Bitte ein Filtermodell wählen.');
    if (!Number.isFinite(p) || p <= 0) return setError('Bitte den Verkaufspreis angeben.');
    const n = Number(installments);
    if (payment === 'RATEN' && (!Number.isFinite(n) || n < 2)) return setError('Bitte die Anzahl der Raten angeben.');
    props.onSubmit({ modelId, priceGross: p, payment, ...(payment === 'RATEN' ? { installments: n } : {}) }, note);
  };

  const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm';
  return (
    <div className="modal-overlay fixed inset-0 z-[150] bg-slate-950/50 flex items-center justify-center p-4" onClick={props.onCancel}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3 text-slate-800">
        <div className="text-base font-bold">{props.title}</div>
        {models && models.length === 0 && (
          <p className="text-xs text-amber-700">Noch keine Filtermodelle angelegt (Hanse Wasserfilter → Filtermodelle).</p>
        )}
        <label className="block text-xs font-semibold text-slate-600 space-y-1">
          <span>Filtermodell</span>
          <select value={modelId} onChange={(e) => pick(e.target.value)} className={input}>
            <option value="">– wählen –</option>
            {(models || []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.listPrice ? ` (Liste ${m.listPrice.toLocaleString('de-DE')} €)` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-600 space-y-1">
          <span>Verkaufspreis brutto (€)</span>
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="z. B. 2.490" className={input} />
        </label>
        <div className="flex gap-3 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={payment === 'EINMAL'} onChange={() => setPayment('EINMAL')} /> Einmalzahlung
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" checked={payment === 'RATEN'} onChange={() => setPayment('RATEN')} /> Ratenzahlung
          </label>
          {payment === 'RATEN' && (
            <input value={installments} onChange={(e) => setInstallments(e.target.value)} inputMode="numeric" className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-sm" title="Anzahl Raten" />
          )}
        </div>
        {props.withNote && (
          <label className="block text-xs font-semibold text-slate-600 space-y-1">
            <span>Notiz (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className={input} />
          </label>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={props.onCancel} className="px-3 py-2 text-sm text-slate-500">
            Abbrechen
          </button>
          <button disabled={props.busy} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white">
            Speichern
          </button>
        </div>
      </form>
    </div>
  );
}
