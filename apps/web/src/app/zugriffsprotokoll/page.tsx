'use client';

import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { Eye } from 'lucide-react';

interface Entry {
  id: string;
  label: string;
  lead: string | null;
  by: string | null;
  details: Record<string, any>;
  at: string;
}

const detailText = (d: Record<string, any>) => {
  const parts: string[] = [];
  if (d.count) parts.push(`${d.count} Leads`);
  if (d.target) parts.push(`an ${d.target}`);
  if (d.decision) parts.push(String(d.decision));
  if (d.reason) parts.push(String(d.reason));
  return parts.join(' · ');
};

/** What the platform operator did with this company's leads (who, what, when). */
export default function AccessLogPage() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/access-log', { cache: 'no-store' })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch((e) => setError(e.message));
  }, []);

  return (
    <AppShell>
      <div className="space-y-5 max-w-5xl">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Eye className="w-5 h-5 text-sky-600" /> Zugriffsprotokoll
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Jeder Zugriff des Plattformbetreibers auf die Leads Ihrer Firma – wer, was und wann (letzte 200 Einträge).
          </p>
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2">Zeitpunkt</th>
                <th className="px-4 py-2">Person</th>
                <th className="px-4 py-2">Aktion</th>
                <th className="px-4 py-2">Lead</th>
                <th className="px-4 py-2">Details</th>
              </tr>
            </thead>
            <tbody>
              {rows === null && !error && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    Wird geladen…
                  </td>
                </tr>
              )}
              {rows?.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    Bisher keine Zugriffe.
                  </td>
                </tr>
              )}
              {rows?.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 whitespace-nowrap text-slate-600">{new Date(r.at).toLocaleString('de-DE')}</td>
                  <td className="px-4 py-2">{r.by || '–'}</td>
                  <td className="px-4 py-2 font-medium">{r.label}</td>
                  <td className="px-4 py-2">{r.lead || '–'}</td>
                  <td className="px-4 py-2 text-slate-500">{detailText(r.details || {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
