import React from 'react';

export interface LegalSection {
  title: string;
  paragraphs: string[];
}

/**
 * Contract text shown to companies on the platform. The version shown here must match
 * LEGAL_AGB_VERSION / LEGAL_AVV_VERSION on the server: change both together, then companies
 * are asked to accept the new version at their next sign-in.
 */
export function LegalDocument({ title, version, intro, sections }: { title: string; version: string; intro: string; sections: LegalSection[] }) {
  return (
    <div className="min-h-screen bg-[#070b13] text-slate-100 font-sans">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Entwurf – vor dem produktiven Einsatz rechtlich prüfen lassen.
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{title}</h1>
        <p className="mt-1 text-xs text-slate-400">Fassung {version}</p>
        <p className="mt-6 text-sm text-slate-300 leading-relaxed">{intro}</p>
        <div className="mt-8 space-y-6">
          {sections.map((s, i) => (
            <section key={s.title}>
              <h2 className="text-base font-bold text-white mb-2">
                § {i + 1} {s.title}
              </h2>
              {s.paragraphs.map((p, j) => (
                <p key={j} className="text-sm text-slate-300 leading-relaxed mb-2">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
        <p className="mt-10 text-xs text-slate-500">
          Plattformbetreiber: siehe{' '}
          <a href="/de/impressum" className="underline">
            Impressum
          </a>
          .
        </p>
      </main>
    </div>
  );
}

export const LEGAL_VERSION = process.env.NEXT_PUBLIC_LEGAL_VERSION || '2026-12';
