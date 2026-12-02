'use client';

import React, { useState, useEffect } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import {
  Banknote,
  TrendingUp,
  Clock,
  ArrowUpRight,
  Download,
  Calendar,
  CreditCard,
  Building,
} from 'lucide-react';

const eur = (n?: number) =>
  (Number(n) || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STATUS: Record<string, { label: string; cls: string }> = {
  PAID: { label: 'Bezahlt', cls: 'bg-emerald-100 text-emerald-800' },
  APPROVED: { label: 'Bestätigt – offen', cls: 'bg-amber-100 text-amber-800' },
};

export default function CashIncomePage() {
  const [data, setData] = useState<any>(null);

  const exportCsv = () => {
    const rows = [['Quelle', 'Datum', 'Betrag EUR', 'Status', 'Fällig'], ...(data?.incomeEntries || []).map((e: any) => [
      e.source, e.date, Number(e.amount).toFixed(2).replace('.', ','), STATUS[e.status]?.label || e.status, e.dueMonth || '',
    ])];
    const csv = rows.map((r: any[]) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `kasa-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    fetch('/api/finances/kasa')
      .then((res) => res.json())
      .then((d) => setData(d))
      .catch((err) => console.error('Failed to load kasa income:', err));
  }, []);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Banknote className="w-7 h-7 text-emerald-600" />
            Kasa / Einnahmen & Abrechnungen
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Umsatzerlöse aus Lead-Verkäufen, Minutenabrechnungen, offene fällige Beträge und Prognosen für den nächsten
            Monat.
          </p>
        </div>

        <button
          onClick={exportCsv}
          disabled={!data?.incomeEntries?.length}
          className="px-3.5 py-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold rounded-lg flex items-center gap-1.5 shadow-sm disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          Export (CSV)
        </button>
      </div>

      {/* KPI Tiles matching Screenshot */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-items">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500 uppercase">Realisierte Einnahmen</span>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {eur(data?.totalRealizedIncomeEur)} €
          </div>
          <span className="text-[11px] text-emerald-600 font-semibold mt-1 block">Zahlungseingänge gesamt</span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500 uppercase">Offen (fällig) €</span>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">
            {eur(data?.offenFälligEur)} €
          </div>
          <span className="text-[11px] text-amber-700 mt-1 block">Bestätigt, noch nicht bezahlt</span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500 uppercase">Nächster Monat €</span>
          <div className="text-2xl font-extrabold text-teal-600 mt-1">
            {eur(data?.naechsterMonatEur)} €
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Im nächsten Monat fällig</span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500 uppercase">Partner-Provisionen</span>
          <div className="text-2xl font-extrabold text-indigo-600 mt-1">
            {eur(data?.totalCommissionsPaidEur)} €
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Ausbezahlte Vermittlungsvergütung</span>
        </div>
      </div>

      {/* Average commission per provisioned sale */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-900">Durchschnitt pro Verkauf</h2>
        </div>
        {data?.salesCount > 0 ? (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 sm:gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase">Provision gesamt</div>
              <div className="text-3xl font-extrabold text-slate-900 tabular-nums">{eur(data.salesTotalEur)} €</div>
            </div>
            <div className="hidden sm:block text-3xl text-slate-400 font-semibold">÷</div>
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase">Provisionierte Verkäufe</div>
              <div className="text-3xl font-extrabold text-slate-900 tabular-nums">{data.salesCount}</div>
            </div>
            <div className="hidden sm:block text-3xl text-slate-400 font-semibold">=</div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-4 py-3">
              <div className="text-xs font-semibold text-emerald-800 uppercase">Ø pro Kunde</div>
              <div className="text-3xl font-extrabold text-emerald-700 tabular-nums">{eur(data.averagePerSaleEur)} €</div>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Noch keine provisionierten Verkäufe.</p>
        )}
        <p className="mt-3 text-[11px] text-slate-400">
          Bestätigte und bezahlte Vergütungen (Aroundhome über VIP Call und Lead-Verkäufe), geteilt durch die Anzahl der Verkäufe.
        </p>
      </div>

      {/* Income Entries Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-slate-50/50 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Letzte Einnahmen & Zahlungseingänge</h2>
          <span className="text-xs text-slate-500">GoBD-konforme Erfassung</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b">
              <tr>
                <th className="py-3 px-4">Buchungsquelle / Abnehmer</th>
                <th className="py-3 px-4">Datum</th>
                <th className="py-3 px-4">Betrag</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans stagger-items">
              {data?.incomeEntries?.map((entry: any) => (
                <tr key={entry.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4 font-bold text-slate-900">{entry.source}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-500">{entry.date}</td>
                  <td className="py-3.5 px-4 text-emerald-700 font-mono font-bold">
                    +{eur(entry.amount)} €
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${STATUS[entry.status]?.cls || 'bg-slate-100 text-slate-700'}`}>
                      {STATUS[entry.status]?.label || entry.status}
                    </span>
                    {entry.dueMonth && entry.status !== 'PAID' && (
                      <span className="ml-2 text-[11px] text-slate-500">fällig {entry.dueMonth}</span>
                    )}
                  </td>
                </tr>
              ))}
              {data && !data.incomeEntries?.length && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-400">Noch keine Einnahmen.</td>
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
