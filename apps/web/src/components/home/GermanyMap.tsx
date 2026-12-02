'use client';

import React from 'react';
import germany from '@svg-maps/germany';

/** German names of the federal states (the map package ships English spellings). */
export const STATE_NAMES: Record<string, string> = {
  bw: 'Baden-Württemberg',
  by: 'Bayern',
  be: 'Berlin',
  bb: 'Brandenburg',
  hb: 'Bremen',
  hh: 'Hamburg',
  he: 'Hessen',
  ni: 'Niedersachsen',
  mv: 'Mecklenburg-Vorpommern',
  nw: 'Nordrhein-Westfalen',
  rp: 'Rheinland-Pfalz',
  sl: 'Saarland',
  sn: 'Sachsen',
  st: 'Sachsen-Anhalt',
  sh: 'Schleswig-Holstein',
  th: 'Thüringen',
};

type Props = { selected: string[]; onToggle: (id: string) => void; className?: string };

export function GermanyMap({ selected, onToggle, className }: Props) {
  const [hover, setHover] = React.useState<string | null>(null);
  return (
    <svg viewBox={germany.viewBox} className={className} role="group" aria-label="Deutschlandkarte">
      {germany.locations.map((l: { id: string; path: string }) => {
        const on = selected.includes(l.id);
        const hot = hover === l.id;
        return (
          <path
            key={l.id}
            d={l.path}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={STATE_NAMES[l.id] || l.id}
            onClick={() => onToggle(l.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggle(l.id);
              }
            }}
            onMouseEnter={() => setHover(l.id)}
            onMouseLeave={() => setHover(null)}
            className="cursor-pointer outline-none focus-visible:[stroke:#102A4D] focus-visible:[stroke-width:3]"
            fill={on ? '#0B6FC4' : hot ? '#BFDDF5' : '#DDEAF6'}
            stroke="#FFFFFF"
            strokeWidth={1.5}
            style={{ transition: 'fill 120ms ease-out' }}
          >
            <title>{STATE_NAMES[l.id] || l.id}</title>
          </path>
        );
      })}
    </svg>
  );
}
