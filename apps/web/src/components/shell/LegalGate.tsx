'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { FileSignature } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

interface LegalStatus {
  required: boolean;
  canAccept?: boolean;
  missing: ('AGB' | 'AVV')[];
  versions: Record<string, string>;
}

const NAMES: Record<string, { label: string; href: string }> = {
  AGB: { label: 'Allgemeine Geschäftsbedingungen (AGB)', href: '/rechtliches/agb' },
  AVV: { label: 'Auftragsverarbeitungsvertrag (AVV, Art. 28 DSGVO)', href: '/rechtliches/avv' },
};

/**
 * Companies on the platform must have accepted the current AGB and AVV. Administrators are asked
 * to accept (blocking); other users see a notice until an administrator has done so.
 */
export function LegalGate() {
  const { user, tenant } = useAuth();
  const pathname = usePathname();
  const [status, setStatus] = useState<LegalStatus | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    fetch('/api/legal/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setStatus(d))
      .catch(() => setStatus(null));
  }, [user?.id, tenant?.id]);

  if (!status?.required || pathname?.startsWith('/rechtliches')) return null;

  if (!status.canAccept) {
    return (
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center gap-2">
        <FileSignature className="w-4 h-4 shrink-0" />
        Ihre Firma hat die aktuellen Verträge ({status.missing.join(', ')}) noch nicht angenommen. Bitte wenden Sie sich an Ihren Administrator.
      </div>
    );
  }

  const allChecked = status.missing.every((d) => checked[d]);
  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/legal/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents: status.missing }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || `HTTP ${res.status}`);
      setStatus(d);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-center gap-2 text-lg font-black text-slate-900">
          <FileSignature className="w-5 h-5 text-sky-600" /> Verträge annehmen
        </div>
        <p className="text-sm text-slate-600">
          Für die Nutzung der Plattform muss Ihre Firma{tenant?.name ? ` (${tenant.name})` : ''} die aktuellen Verträge annehmen. Der
          Plattformbetreiber kann Ihre Leads einsehen und bearbeiten; jeder Zugriff wird im Zugriffsprotokoll festgehalten.
        </p>
        <div className="space-y-2">
          {status.missing.map((d) => (
            <label key={d} className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={!!checked[d]} onChange={(e) => setChecked({ ...checked, [d]: e.target.checked })} />
              <span>
                Ich akzeptiere im Namen meiner Firma die{' '}
                <a href={NAMES[d]?.href} target="_blank" rel="noopener" className="text-sky-700 underline">
                  {NAMES[d]?.label || d}
                </a>{' '}
                (Fassung {status.versions?.[d]}).
              </span>
            </label>
          ))}
        </div>
        <p className="text-[11px] text-slate-400">Zeitpunkt, Person, IP-Adresse und Browser werden gespeichert.</p>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button
          onClick={accept}
          disabled={!allChecked || busy}
          className="w-full rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 py-2.5 text-sm font-bold text-white"
        >
          {busy ? 'Wird gespeichert…' : 'Annehmen und fortfahren'}
        </button>
      </div>
    </div>
  );
}
