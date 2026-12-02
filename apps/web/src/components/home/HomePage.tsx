'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Menu, X, Check, Plus } from 'lucide-react';
import { useI18n } from '@/context/I18nContext';
import { ContactFormSection } from '@/components/public/ContactFormSection';
import { homeCopy, plzZones, HomeLocale } from './content';
import s from './home.module.css';

/** Values of the product select in the contact form, in the order of the industry list. */
const FORM_PRODUCTS = ['Treppenlift', 'Photovoltaik', 'Wärmepumpe', 'Badsanierung', 'Hausnotruf', 'Elektromobil'];

function prefillContact(detail: { postalCode?: string; product?: string; message?: string }) {
  window.dispatchEvent(new CustomEvent('linkora:prefill', { detail }));
  document.getElementById('kontakt')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <rect width="30" height="30" rx="8" fill={inverted ? '#ffffff' : '#2350E6'} />
        <circle cx="10" cy="15" r="3.4" fill="none" stroke={inverted ? '#2350E6' : '#ffffff'} strokeWidth="2.4" />
        <circle cx="20" cy="15" r="3.4" fill={inverted ? '#2350E6' : '#ffffff'} />
        <path d="M13.4 15h3.2" stroke={inverted ? '#2350E6' : '#ffffff'} strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <span className={`text-[19px] font-bold tracking-[-0.02em] ${inverted ? 'text-white' : 'text-[var(--ink)]'}`}>Linkora</span>
    </span>
  );
}

/* ------------------------------------------------------------------ Header */
function Header({ c, locale, setLocale }: { c: (typeof homeCopy)['de']; locale: HomeLocale; setLocale: (l: HomeLocale) => void }) {
  const [open, setOpen] = useState(false);
  const links = [
    ['#ablauf', c.nav.how],
    ['#leistung', c.nav.sheet],
    ['#branchen', c.nav.industries],
    ['#gebiet', c.nav.region],
    ['#fragen', c.nav.faq],
  ];
  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[var(--line)]">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
        <Link href="/" className={`${s.focusRing} rounded-md`} aria-label="Linkora">
          <Logo />
        </Link>
        <nav className="hidden lg:flex items-center gap-7 text-[15px] text-[var(--ink-soft)]" aria-label="Hauptnavigation">
          {links.map(([href, label]) => (
            <a key={href} href={href} className={`${s.focusRing} rounded hover:text-[var(--ink)]`}>
              {label}
            </a>
          ))}
        </nav>
        <div className="hidden lg:flex items-center gap-4">
          <div className="flex rounded-md border border-[var(--line)] p-0.5 text-[13px]" role="group" aria-label="Sprache">
            {(['de', 'tr', 'en'] as HomeLocale[]).map((l) => (
              <button
                key={l}
                onClick={() => setLocale(l)}
                aria-pressed={locale === l}
                className={`${s.focusRing} px-2 py-1 rounded ${locale === l ? 'bg-[var(--ink)] text-white' : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <Link href="/login" className={`${s.focusRing} rounded text-[15px] text-[var(--ink-soft)] hover:text-[var(--ink)]`}>
            {c.nav.login}
          </Link>
          <a
            href="#gebiet"
            className={`${s.focusRing} rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] text-white text-[15px] font-semibold px-4 py-2`}
          >
            {c.nav.cta}
          </a>
        </div>
        <button
          className={`${s.focusRing} lg:hidden p-2 -mr-2 rounded`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label="Menü"
        >
          {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>
      {open && (
        <div className="lg:hidden border-t border-[var(--line)] bg-white px-5 py-4 space-y-1">
          {links.map(([href, label]) => (
            <a key={href} href={href} onClick={() => setOpen(false)} className="block py-2.5 text-[17px]">
              {label}
            </a>
          ))}
          <div className="flex items-center justify-between pt-3">
            <div className="flex gap-1 text-[14px]">
              {(['de', 'tr', 'en'] as HomeLocale[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLocale(l)}
                  aria-pressed={locale === l}
                  className={`px-2.5 py-1.5 rounded ${locale === l ? 'bg-[var(--ink)] text-white' : 'text-[var(--ink-soft)]'}`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <Link href="/login" className="text-[16px] text-[var(--ink-soft)]">
              {c.nav.login}
            </Link>
          </div>
          <a href="#gebiet" onClick={() => setOpen(false)} className="block text-center mt-3 rounded-md bg-[var(--blue)] text-white font-semibold py-3">
            {c.nav.cta}
          </a>
        </div>
      )}
    </header>
  );
}

/* ------------------------------------------------------------------ Hero: the qualification call */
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

function QualificationCall({ c }: { c: (typeof homeCopy)['de'] }) {
  const lineDelay = (i: number) => `${300 + i * 650}ms`;
  const fieldDelay = (i: number) => `${300 + (i + 1) * 650 + 150}ms`;
  const end = 300 + CALL.length * 650 + 500;
  return (
    <figure className="relative" aria-label={c.live.call}>
      <div className="rounded-[14px] bg-white border border-[var(--line)] shadow-[0_1px_0_rgba(15,30,61,0.04),0_18px_40px_-24px_rgba(15,30,61,0.35)] overflow-hidden">
        {/* call header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--line)]">
          <div className="flex items-center gap-3">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--green)] opacity-40 motion-safe:animate-ping" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--green)]" />
            </span>
            <span className="text-[14px] font-semibold">{c.live.call}</span>
          </div>
          <div className="flex items-end gap-[3px] h-4" aria-hidden="true">
            {[0.5, 0.9, 0.6, 1, 0.7, 0.4, 0.8].map((h, i) => (
              <span
                key={i}
                className={`w-[3px] rounded-full bg-[var(--blue)] ${s.waveBar}`}
                style={{ height: `${h * 16}px`, animationDelay: `${i * 90}ms` }}
              />
            ))}
          </div>
        </div>

        {/* transcript */}
        <ol className="px-5 py-4 space-y-2.5 text-[14.5px] leading-snug" lang="de">
          {CALL.map((l, i) => (
            <li
              key={i}
              className={`${s.line} flex gap-3 ${l.who === 'customer' ? 'pl-6' : ''}`}
              style={{ animationDelay: lineDelay(i) }}
            >
              <span className={`shrink-0 w-[68px] text-[12.5px] pt-[2px] ${l.who === 'agent' ? 'text-[var(--blue)]' : 'text-[var(--ink-soft)]'}`}>
                {l.who === 'agent' ? c.live.agent : c.live.customer}
              </span>
              <span className={l.who === 'customer' ? 'text-[var(--ink)]' : 'text-[var(--ink-soft)]'}>{l.text}</span>
            </li>
          ))}
        </ol>

        {/* lead file filling in */}
        <div className="bg-[var(--paper)] border-t border-[var(--line)] px-5 pt-4 pb-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[13px] font-semibold text-[var(--ink-soft)]">{c.live.sheet}</span>
            <div
              className={`${s.stamp} rounded-md border-2 border-[var(--green)] text-[var(--green)] bg-white px-2.5 py-0.5 text-[14px] font-bold tracking-[0.02em]`}
              style={{ animationDelay: `${end}ms` }}
            >
              {c.live.checked}
            </div>
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-[14px]">
            {FIELDS.map(([k, v], i) => (
              <div key={k} className={`${s.field} flex items-baseline gap-2 min-w-0`} style={{ animationDelay: fieldDelay(Math.min(i, CALL.length - 1)) }}>
                <span
                  className={`${s.fieldCheck} inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--green-wash)] text-[var(--green)] translate-y-[2px]`}
                  style={{ animationDelay: fieldDelay(Math.min(i, CALL.length - 1)) }}
                >
                  <Check className="w-3 h-3" strokeWidth={3} />
                </span>
                <dt className="text-[var(--ink-soft)] shrink-0">{k}</dt>
                <dd className="font-semibold truncate" lang="de">{v}</dd>
              </div>
            ))}
          </dl>

        </div>
        <div
          className={`${s.handover} flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 bg-[var(--ink)] text-white text-[14px]`}
          style={{ animationDelay: `${end + 350}ms` }}
        >
          <span>{c.live.handover}</span>
          <span className="text-white/60 text-[13px]">Fachbetrieb, PLZ 4xxxx</span>
        </div>
      </div>
      <figcaption className="mt-3 text-[13px] text-[var(--ink-soft)]">
        {c.live.call === 'Qualifizierungsgespräch' ? 'Beispielgespräch, Namen geändert.' : c.live.call === 'Doğrulama görüşmesi' ? 'Örnek görüşme, isimler değiştirildi.' : 'Example call, names changed.'}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ Page */
export default function HomePage({ fontClass }: { fontClass: string }) {
  const { locale, setLocale } = useI18n();
  const active: HomeLocale = locale === 'tr' || locale === 'en' ? locale : 'de';
  const c = homeCopy[active];

  const [zones, setZones] = useState<string[]>([]);
  const [plz, setPlz] = useState('');
  const toggleZone = (z: string) => setZones((cur) => (cur.includes(z) ? cur.filter((x) => x !== z) : [...cur, z].sort()));

  const requestRegion = (e: React.FormEvent) => {
    e.preventDefault();
    const zoneText = zones.length ? `Postleitzonen: ${zones.join(', ')}` : '';
    prefillContact({ postalCode: plz.trim(), message: zoneText });
  };

  return (
    <div className={`${s.page} ${fontClass} min-h-screen antialiased`}>
      <a href="#inhalt" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-white px-3 py-2 rounded">
        Zum Inhalt
      </a>
      <Header c={c} locale={active} setLocale={(l) => setLocale(l as any)} />

      <main id="inhalt">
        {/* HERO */}
        <section className="bg-white border-b border-[var(--line)]">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 pt-14 pb-16 lg:pt-20 lg:pb-24 grid lg:grid-cols-12 gap-12 lg:gap-14 items-start">
            <div className="lg:col-span-7 lg:pt-6">
              <h1 className="text-[38px] sm:text-[50px] lg:text-[58px] leading-[1.04] font-bold tracking-[-0.035em] max-w-[17ch]">
                {c.hero.title}
              </h1>
              <p className="mt-6 text-[18px] sm:text-[19px] leading-[1.55] text-[var(--ink-soft)] max-w-[56ch]">{c.hero.lead}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a
                  href="#gebiet"
                  className={`${s.focusRing} rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] text-white font-semibold text-[16px] px-5 py-3`}
                >
                  {c.hero.ctaPrimary}
                </a>
                <a
                  href="#ablauf"
                  className={`${s.focusRing} rounded-md border border-[var(--line)] hover:border-[var(--ink)] font-semibold text-[16px] px-5 py-3`}
                >
                  {c.hero.ctaSecondary}
                </a>
              </div>
              <p className="mt-8 text-[14.5px] text-[var(--ink-soft)] max-w-[52ch]">{c.hero.note}</p>
            </div>
            <div className="lg:col-span-5">
              <QualificationCall c={c} />
            </div>
          </div>
        </section>

        {/* WHAT A LEAD CONTAINS */}
        <section id="leistung" className="scroll-mt-20">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28 grid lg:grid-cols-12 gap-10 lg:gap-14">
            <div className="lg:col-span-5">
              <h2 className="text-[32px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.03em] max-w-[16ch]">{c.sheet.title}</h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-[var(--ink-soft)] max-w-[48ch]">{c.sheet.lead}</p>
            </div>
            <dl className={`lg:col-span-7 bg-white border border-[var(--line)] rounded-[10px] ${s.ruled}`}>
              {c.sheet.rows.map((r) => (
                <div key={r.label} className="grid sm:grid-cols-[180px_1fr] gap-1 sm:gap-6 px-6 py-5">
                  <dt className="font-semibold text-[16px]">{r.label}</dt>
                  <dd className="text-[16px] leading-[1.55] text-[var(--ink-soft)]">{r.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* PROCESS – a real sequence, so numbered */}
        <section id="ablauf" className="bg-white border-y border-[var(--line)] scroll-mt-20">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28">
            <h2 className="text-[32px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.03em]">{c.process.title}</h2>
            <p className="mt-4 text-[17px] leading-[1.6] text-[var(--ink-soft)] max-w-[60ch]">{c.process.lead}</p>
            <ol className="mt-14 grid gap-10 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
              {c.process.steps.map((step, i) => (
                <li key={step.title} className="relative">
                  <div className="flex items-center gap-4 mb-5">
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[16px] font-bold ${
                        i === 3 ? 'bg-[var(--blue)] text-white' : 'border-2 border-[var(--ink)] text-[var(--ink)]'
                      }`}
                    >
                      {i + 1}
                    </span>
                    {i < 3 && <span className={`hidden lg:block h-px flex-1 ${s.connector}`} aria-hidden="true" />}
                  </div>
                  <h3 className="text-[19px] font-semibold tracking-[-0.01em]">{step.title}</h3>
                  <p className="mt-2 text-[15.5px] leading-[1.6] text-[var(--ink-soft)] max-w-[34ch]">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* INDUSTRIES – list of what we ask, not a photo grid */}
        <section id="branchen" className="scroll-mt-20">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28">
            <div className="grid lg:grid-cols-12 gap-6">
              <h2 className="lg:col-span-6 text-[32px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.03em] max-w-[18ch]">
                {c.industries.title}
              </h2>
              <p className="lg:col-span-5 lg:col-start-8 text-[17px] leading-[1.6] text-[var(--ink-soft)] self-end">{c.industries.lead}</p>
            </div>
            <ul className="mt-12 border-t border-[var(--ink)]">
              {c.industries.items.map((item, i) => (
                <li key={item.name} className="grid md:grid-cols-12 gap-3 md:gap-8 py-7 border-b border-[var(--line)] items-baseline">
                  <h3 className="md:col-span-4 text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em]">{item.name}</h3>
                  <div className="md:col-span-6">
                    <span className="sr-only">{c.industries.asked}: </span>
                    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15.5px] text-[var(--ink-soft)]">
                      {item.questions.map((q) => (
                        <li key={q} className="flex items-baseline gap-2">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--blue)] translate-y-[-2px]" aria-hidden="true" />
                          {q}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="md:col-span-2 md:text-right">
                    <button
                      onClick={() => prefillContact({ product: FORM_PRODUCTS[i] })}
                      className={`${s.focusRing} rounded text-[15px] font-semibold text-[var(--blue)] hover:text-[var(--blue-deep)] underline-offset-4 hover:underline`}
                    >
                      {c.industries.request}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* REGION */}
        <section id="gebiet" className="bg-[var(--blue)] text-white scroll-mt-16">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-24 grid lg:grid-cols-12 gap-12">
            <form onSubmit={requestRegion} className="lg:col-span-5">
              <h2 className="text-[32px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.03em]">{c.region.title}</h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-white/80 max-w-[46ch]">{c.region.lead}</p>
              <label htmlFor="plz" className="block mt-8 text-[14px] font-semibold text-white/90">
                {c.region.plzLabel}
              </label>
              <div className="mt-2 flex flex-col sm:flex-row gap-3">
                <input
                  id="plz"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={5}
                  value={plz}
                  onChange={(e) => setPlz(e.target.value.replace(/\D/g, ''))}
                  placeholder={c.region.plzPlaceholder}
                  className="w-full sm:w-44 rounded-md bg-white text-[var(--ink)] placeholder:text-[#8a96ad] px-4 py-3 text-[17px] focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[var(--blue)]"
                />
                <button
                  type="submit"
                  className="rounded-md bg-[var(--ink)] hover:bg-black text-white font-semibold text-[16px] px-5 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--blue)]"
                >
                  {c.region.button}
                </button>
              </div>
              <p className="mt-3 text-[14px] text-white/70">
                {zones.length > 0 && (
                  <>
                    {zones.join(', ')} {c.region.selected}.{' '}
                  </>
                )}
                {c.region.hint}
              </p>
            </form>
            <fieldset className="lg:col-span-7 order-first lg:order-none">
              <legend className="text-[14px] font-semibold text-white/90 mb-3">{c.region.zoneLabel}</legend>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {plzZones.map((z) => {
                  const on = zones.includes(z.zone);
                  return (
                    <button
                      type="button"
                      key={z.zone}
                      onClick={() => toggleZone(z.zone)}
                      aria-pressed={on}
                      className={`text-left rounded-md px-3.5 pt-2.5 pb-3 border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                        on ? 'bg-white text-[var(--ink)] border-white' : 'bg-white/[0.06] border-white/25 hover:border-white/70'
                      }`}
                    >
                      <span className="block text-[34px] leading-none font-bold tracking-[-0.03em]">{z.zone}</span>
                      <span className={`block mt-2 text-[12.5px] leading-snug ${on ? 'text-[var(--ink-soft)]' : 'text-white/75'}`}>{z.cities}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
        </section>

        {/* TWO AUDIENCES */}
        <section className="bg-[var(--ink)] text-white">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-24">
            <h2 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.03em]">{c.audience.title}</h2>
            <div className="mt-10 grid md:grid-cols-2 gap-px bg-white/15 rounded-[10px] overflow-hidden">
              {[
                { ...c.audience.buyers, href: '#gebiet' },
                { ...c.audience.partners, href: '#kontakt' },
              ].map((a) => (
                <div key={a.title} className="bg-[var(--ink)] p-8 lg:p-10">
                  <h3 className="text-[22px] font-semibold">{a.title}</h3>
                  <p className="mt-3 text-[16px] leading-[1.6] text-white/75 max-w-[46ch]">{a.text}</p>
                  <a
                    href={a.href}
                    className="mt-6 inline-block rounded-md border border-white/40 hover:border-white px-4 py-2.5 text-[15px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {a.cta}
                  </a>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="fragen" className={`bg-white scroll-mt-20 ${s.faq}`}>
          <div className="max-w-[860px] mx-auto px-5 sm:px-8 py-20 lg:py-24">
            <h2 className="text-[32px] sm:text-[40px] leading-[1.08] font-bold tracking-[-0.03em]">{c.faq.title}</h2>
            <div className="mt-10 border-t border-[var(--line)]">
              {c.faq.items.map((f) => (
                <details key={f.q} className="border-b border-[var(--line)] group">
                  <summary className={`${s.focusRing} flex items-center justify-between gap-6 py-5 cursor-pointer text-[18px] font-semibold rounded`}>
                    {f.q}
                    <Plus className={`${s.plus} w-5 h-5 shrink-0 text-[var(--blue)]`} aria-hidden="true" />
                  </summary>
                  <p className="pb-6 -mt-1 text-[16px] leading-[1.65] text-[var(--ink-soft)] max-w-[62ch]">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CONTACT (existing form – submits a real enquiry) */}
        <ContactFormSection />
      </main>

      {/* FOOTER */}
      <footer className="bg-[var(--ink)] text-white">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-14 grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <Logo inverted />
            <p className="mt-4 text-[15px] text-white/70 max-w-[36ch]">{c.footer.tagline}</p>
          </div>
          <nav className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8 text-[15px]" aria-label="Footer">
            <div>
              <div className="font-semibold mb-3">{c.footer.product}</div>
              <ul className="space-y-2 text-white/70">
                <li><a className="hover:text-white" href="#ablauf">{c.nav.how}</a></li>
                <li><a className="hover:text-white" href="#branchen">{c.nav.industries}</a></li>
                <li><a className="hover:text-white" href="#gebiet">{c.nav.region}</a></li>
              </ul>
            </div>
            <div>
              <div className="font-semibold mb-3">{c.footer.company}</div>
              <ul className="space-y-2 text-white/70">
                <li><a className="hover:text-white" href="#kontakt">{c.footer.contact}</a></li>
                <li><a className="hover:text-white" href="/de/deutschsprachiges-callcenter">{c.nav.partners}</a></li>
                <li><Link className="hover:text-white" href="/login">{c.footer.login}</Link></li>
              </ul>
            </div>
            <div>
              <div className="font-semibold mb-3">{c.footer.legal}</div>
              <ul className="space-y-2 text-white/70">
                <li><Link className="hover:text-white" href="/de/impressum">{c.footer.imprint}</Link></li>
                <li><Link className="hover:text-white" href="/de/datenschutz">{c.footer.privacy}</Link></li>
              </ul>
            </div>
          </nav>
        </div>
        <div className="border-t border-white/10">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-5 text-[13px] text-white/50">© {new Date().getFullYear()} Linkora</div>
        </div>
      </footer>
    </div>
  );
}
