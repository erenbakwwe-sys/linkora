'use client';

import React from 'react';
import { Check, LayoutGrid, Users, PhoneCall, ShieldCheck, Send, BarChart3, Search } from 'lucide-react';
import type { HomeCopy } from './content';
import s from './home.module.css';

/* ------------------------------------------------------------------ Panel (hero) */
const ROWS: { name: string; product: string; plz: string; st: 'call' | 'qc' | 'ok' | 'sent' }[] = [
  { name: 'H. Krüger', product: 'Treppenlift', plz: '44137', st: 'sent' },
  { name: 'M. Becker', product: 'Photovoltaik', plz: '50667', st: 'ok' },
  { name: 'E. Schulz', product: 'Wärmepumpe', plz: '30159', st: 'qc' },
  { name: 'R. Wagner', product: 'Badsanierung', plz: '80331', st: 'call' },
  { name: 'G. Hoffmann', product: 'Hausnotruf', plz: '01067', st: 'sent' },
  { name: 'K. Schäfer', product: 'Treppenlift', plz: '90402', st: 'ok' },
];
const STATUS_STYLE: Record<string, string> = {
  call: 'bg-[#FFF4D6] text-[#8A5A00]',
  qc: 'bg-[#EAF0FF] text-[#1A3DB8]',
  ok: 'bg-[#E5F4EC] text-[#0E6E48]',
  sent: 'bg-[#0F1E3D] text-white',
};

export function PanelMockup({ c }: { c: HomeCopy }) {
  const nav = [LayoutGrid, Users, PhoneCall, ShieldCheck, Send, BarChart3];
  return (
    <div className="rounded-[12px] bg-white shadow-[0_30px_60px_-30px_rgba(15,30,61,0.55)] ring-1 ring-black/5 overflow-hidden text-[var(--ink)]">
      {/* window bar */}
      <div className="flex items-center gap-1.5 px-4 h-9 bg-[#F3F6FB] border-b border-[var(--line)]">
        <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
        <span className="ml-4 hidden sm:block text-[11.5px] text-[var(--ink-soft)]">app.linkora</span>
      </div>
      <div className="flex">
        {/* sidebar */}
        <div className="hidden sm:flex flex-col items-center gap-4 w-14 py-4 bg-[var(--ink)]">
          <span className="h-7 w-7 rounded-md bg-[var(--blue)] grid place-items-center text-white text-[13px] font-bold">L</span>
          {nav.map((I, i) => (
            <I key={i} className={`w-[18px] h-[18px] ${i === 1 ? 'text-white' : 'text-white/45'}`} />
          ))}
        </div>
        {/* main */}
        <div className="flex-1 min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[15px] font-semibold">{c.panel.title}</div>
            <div className="hidden md:flex items-center gap-2 rounded-md border border-[var(--line)] px-2.5 py-1.5 text-[12px] text-[var(--ink-soft)] w-44">
              <Search className="w-3.5 h-3.5" /> PLZ, Name …
            </div>
          </div>
          <div className="mt-3 flex gap-1.5 overflow-hidden">
            {c.panel.filter.map((f, i) => (
              <span
                key={f}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] ${i === 0 ? 'bg-[var(--ink)] text-white' : 'bg-[var(--paper)] text-[var(--ink-soft)]'}`}
              >
                {f}
              </span>
            ))}
          </div>
          <table className="mt-3 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[var(--ink-soft)]">
                {c.panel.cols.map((h, i) => (
                  <th key={h} className={`font-medium py-1.5 ${i === 2 ? 'hidden md:table-cell' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.name} className="border-t border-[var(--line)]">
                  <td className="py-2 font-medium whitespace-nowrap">{r.name}</td>
                  <td className="py-2 text-[var(--ink-soft)] whitespace-nowrap">{r.product}</td>
                  <td className="py-2 text-[var(--ink-soft)] hidden md:table-cell">{r.plz}</td>
                  <td className="py-2">
                    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[r.st]}`}>{c.panel.status[r.st]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** Small floating cards around the panel in the hero. */
export function LeadFileCard({ c }: { c: HomeCopy }) {
  return (
    <div className="rounded-[10px] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(15,30,61,0.5)] ring-1 ring-black/5 text-[var(--ink)] w-[230px]">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold text-[var(--ink-soft)]">{c.live.sheet}</span>
        <span className="rounded border-2 border-[var(--green)] text-[var(--green)] px-1.5 text-[11px] font-bold -rotate-6">{c.live.checked}</span>
      </div>
      <div className="mt-2 text-[15px] font-semibold">H. Krüger</div>
      <ul className="mt-2 space-y-1 text-[12.5px]">
        {['Treppenlift, 1 Etage', 'Eigentum', 'Pflegegrad 2', 'Erreichbar vormittags'].map((t) => (
          <li key={t} className="flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-[var(--green)]" strokeWidth={3} /> {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FeedbackCard({ c }: { c: HomeCopy }) {
  return (
    <div className="rounded-[10px] bg-white p-3.5 shadow-[0_20px_40px_-20px_rgba(15,30,61,0.5)] ring-1 ring-black/5 text-[var(--ink)] w-[220px]">
      <div className="text-[11.5px] text-[var(--ink-soft)]">{c.panel.feedback}</div>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="h-7 w-7 rounded-full bg-[var(--green-wash)] grid place-items-center">
          <Check className="w-4 h-4 text-[var(--green)]" strokeWidth={3} />
        </span>
        <span className="text-[14px] font-semibold">{c.panel.feedbackText}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Call demo (the one orchestrated moment) */
const CALL: { who: 'agent' | 'customer'; text: string }[] = [
  { who: 'agent', text: 'Guten Tag, Frau Berger. Sie hatten sich wegen eines Treppenlifts gemeldet?' },
  { who: 'customer', text: 'Ja, für meinen Mann. Unsere Treppe hat eine Kurve.' },
  { who: 'agent', text: 'Wie viele Etagen sind es – und wohnen Sie im eigenen Haus?' },
  { who: 'customer', text: 'Eine Etage. Das Haus gehört uns.' },
  { who: 'agent', text: 'Darf ein Fachbetrieb Sie dazu anrufen?' },
  { who: 'customer', text: 'Ja, gern. Am besten vormittags.' },
];
const FIELDS: [string, string][] = [
  ['Produkt', 'Treppenlift'],
  ['Treppe', 'kurvig, 1 Etage'],
  ['Für', 'Ehemann'],
  ['Eigentum', 'ja'],
  ['Erreichbar', 'vormittags'],
  ['Einwilligung', 'bestätigt'],
];

export function CallDemo({ c, play }: { c: HomeCopy; play: boolean }) {
  const lineDelay = (i: number) => `${200 + i * 650}ms`;
  const fieldDelay = (i: number) => `${200 + (i + 1) * 650 + 150}ms`;
  const end = 200 + CALL.length * 650 + 500;
  const anim = (cls: string) => (play ? cls : `${cls} ${s.paused}`);
  return (
    <figure aria-label={c.live.call} className="grid lg:grid-cols-[1.25fr_1fr] rounded-[14px] overflow-hidden ring-1 ring-black/5 bg-white shadow-[0_30px_60px_-34px_rgba(15,30,61,0.45)]">
      <div className="p-5 sm:p-7">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-full bg-[var(--blue)] grid place-items-center text-white">
              <PhoneCall className="w-4 h-4" />
            </span>
            <div>
              <div className="text-[14.5px] font-semibold">{c.live.call}</div>
              <div className="text-[12.5px] text-[var(--ink-soft)]">Treppenlift</div>
            </div>
          </div>
          <div className="flex items-end gap-[3px] h-6" aria-hidden="true">
            {[0.4, 0.8, 0.55, 1, 0.65, 0.35, 0.85, 0.5, 0.95, 0.6, 0.3, 0.7].map((h, i) => (
              <span key={i} className={`w-[3px] rounded-full bg-[var(--blue)] ${anim(s.waveBar)}`} style={{ height: `${h * 24}px`, animationDelay: `${i * 80}ms` }} />
            ))}
          </div>
        </div>
        <ol className="mt-5 space-y-3 text-[15px] leading-snug" lang="de">
          {CALL.map((l, i) => (
            <li key={i} className={`${anim(s.line)} flex gap-3 ${l.who === 'customer' ? 'sm:pl-8' : ''}`} style={{ animationDelay: lineDelay(i) }}>
              <span className={`shrink-0 w-[72px] text-[12.5px] pt-[2px] ${l.who === 'agent' ? 'text-[var(--blue)]' : 'text-[var(--ink-soft)]'}`}>
                {l.who === 'agent' ? c.live.agent : c.live.customer}
              </span>
              <span className={l.who === 'customer' ? 'text-[var(--ink)]' : 'text-[var(--ink-soft)]'}>{l.text}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="bg-[var(--paper)] border-t lg:border-t-0 lg:border-l border-[var(--line)] p-5 sm:p-7 flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <span className="text-[13px] font-semibold text-[var(--ink-soft)]">{c.live.sheet}</span>
          <span className={`${anim(s.stamp)} rounded-md border-2 border-[var(--green)] text-[var(--green)] bg-white px-2.5 py-0.5 text-[14px] font-bold`} style={{ animationDelay: `${end}ms` }}>
            {c.live.checked}
          </span>
        </div>
        <dl className="space-y-2.5 text-[14.5px]">
          {FIELDS.map(([k, v], i) => (
            <div key={k} className={`${anim(s.field)} flex items-baseline gap-2.5`} style={{ animationDelay: fieldDelay(Math.min(i, CALL.length - 1)) }}>
              <span
                className={`${anim(s.fieldCheck)} inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--green-wash)] text-[var(--green)] translate-y-[2px]`}
                style={{ animationDelay: fieldDelay(Math.min(i, CALL.length - 1)) }}
              >
                <Check className="w-3 h-3" strokeWidth={3} />
              </span>
              <dt className="text-[var(--ink-soft)] w-24 shrink-0">{k}</dt>
              <dd className="font-semibold" lang="de">{v}</dd>
            </div>
          ))}
        </dl>
        <div className={`${anim(s.handover)} mt-auto pt-6`} style={{ animationDelay: `${end + 350}ms` }}>
          <div className="flex items-center gap-2 rounded-md bg-[var(--ink)] text-white px-3.5 py-2.5 text-[14px]">
            <Send className="w-4 h-4" /> {c.live.handover}
          </div>
        </div>
      </div>
    </figure>
  );
}
