'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

/** Platform administration needs a session signed in with the second factor. */
export function MfaRequiredNotice() {
  const { user } = useAuth();
  if (!user || user.mfa) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <ShieldAlert className="w-4 h-4 shrink-0" />
      {user.totpEnabled ? (
        <span>Diese Sitzung wurde ohne zweiten Faktor gestartet. Bitte abmelden und mit dem Code aus der App neu anmelden.</span>
      ) : (
        <span>
          Für die Plattform-Verwaltung ist die Zwei-Faktor-Anmeldung nötig.{' '}
          <a href="/sicherheit" className="font-semibold underline">
            Jetzt einrichten
          </a>
        </span>
      )}
    </div>
  );
}
