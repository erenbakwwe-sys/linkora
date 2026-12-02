'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Menu, X, Check, Plus, Inbox, PhoneCall, ShieldCheck, Send } from 'lucide-react';
import { useI18n } from '@/context/I18nContext';
import { ContactFormSection } from '@/components/public/ContactFormSection';
import { homeCopy, HomeLocale } from './content';
import { PanelMockup, LeadFileCard, FeedbackCard, CallDemo } from './Mockups';
import { GermanyMap, STATE_NAMES } from './GermanyMap';
import { INDUSTRY_SCENES } from './Illustrations';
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
    ["#leistung", c.nav.sheet],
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

/* ------------------------------------------------------------------ Page */
export default function HomePage({ fontClass }: { fontClass: string }) {
  const { locale, setLocale } = useI18n();
  const active: HomeLocale = locale === 'tr' || locale === 'en' ? locale : 'de';
  const c = homeCopy[active];

  // region picker
  const [states, setStates] = useState<string[]>([]);
  const [product, setProduct] = useState(0);
  const [plz, setPlz] = useState('');
  const toggleState = (id: string) => setStates((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const requestRegion = () =>
    prefillContact({
      product: FORM_PRODUCTS[product],
      postalCode: plz.trim() || undefined,
      message: states.length ? `Gebiet: ${states.map((id) => STATE_NAMES[id]).join(', ')}` : undefined,
    });

  // the call demo plays once it is on screen
  const demoRef = useRef<HTMLDivElement>(null);
  const [playDemo, setPlayDemo] = useState(false);
  useEffect(() => {
    const el = demoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setPlayDemo(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPlayDemo(true);
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const H2 = 'text-[32px] sm:text-[42px] leading-[1.06] font-bold tracking-[-0.03em]';

  return (
    <div className={`${s.page} ${fontClass} min-h-screen antialiased`}>
      <a href="#inhalt" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-white px-3 py-2 rounded">
        Zum Inhalt
      </a>
      <Header c={c} locale={active} setLocale={(l) => setLocale(l as any)} />

      <main id="inhalt">
        {/* HERO */}
        <section className="bg-white overflow-hidden">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 pt-14 lg:pt-20 text-center">
            <h1 className="mx-auto text-[38px] sm:text-[52px] lg:text-[62px] leading-[1.04] font-bold tracking-[-0.035em] max-w-[20ch]">
              {c.hero.title}
            </h1>
            <p className="mx-auto mt-6 text-[18px] sm:text-[19px] leading-[1.55] text-[var(--ink-soft)] max-w-[60ch]">{c.hero.lead}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="#gebiet" className={`${s.focusRing} rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] text-white font-semibold text-[16px] px-6 py-3`}>
                {c.hero.ctaPrimary}
              </a>
              <a href="#ablauf" className={`${s.focusRing} rounded-md border border-[var(--line)] hover:border-[var(--ink)] font-semibold text-[16px] px-6 py-3`}>
                {c.hero.ctaSecondary}
              </a>
            </div>
            <ul className="mt-7 flex flex-wrap justify-center gap-x-7 gap-y-2 text-[14.5px] text-[var(--ink-soft)]">
              {c.hero.trust.map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[var(--green)]" strokeWidth={3} /> {t}
                </li>
              ))}
            </ul>
          </div>

          {/* stage with the product */}
          <div className="max-w-[1240px] mx-auto px-3 sm:px-6 mt-14">
            <div className={`${s.stage} relative rounded-t-[22px] px-4 sm:px-10 lg:px-16 pt-10 sm:pt-14 pb-0`}>
              <div className="relative max-w-[880px] mx-auto">
                <PanelMockup c={c} />
                <div className="hidden lg:block absolute -left-28 bottom-6">
                  <LeadFileCard c={c} />
                </div>
                <div className="hidden lg:block absolute -right-20 top-16">
                  <FeedbackCard c={c} />
                </div>
              </div>
              <p className="relative text-center text-[12.5px] text-white/70 py-4">{c.panel.caption}</p>
            </div>
          </div>
        </section>

        {/* BAND: two audiences */}
        <section className="bg-[var(--ink)] text-white">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-10 grid gap-6 lg:grid-cols-[1fr_auto] items-center">
            <div className="flex items-start gap-5">
              <span className="hidden sm:block">
                <Logo inverted />
              </span>
              <div className="sm:border-l sm:border-white/15 sm:pl-5">
                <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em]">{c.band.title}</h2>
                <p className="mt-1.5 text-[15.5px] text-white/70 max-w-[62ch]">{c.band.text}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href="#gebiet" className="rounded-md bg-white text-[var(--ink)] font-semibold px-5 py-3 text-[15px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ink)]">
                {c.band.buyers}
              </a>
              <a href="/de/deutschsprachiges-callcenter" className="rounded-md border border-white/40 hover:border-white font-semibold px-5 py-3 text-[15px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                {c.band.partners}
              </a>
            </div>
          </div>
        </section>

        {/* PROCESS – a real sequence */}
        <section id="ablauf" className="bg-white scroll-mt-20">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28 grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-4">
              <h2 className={H2}>{c.process.title}</h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-[var(--ink-soft)]">{c.process.lead}</p>
              <a href="#gebiet" className={`${s.focusRing} mt-8 inline-block rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] text-white font-semibold px-5 py-3`}>
                {c.hero.ctaPrimary}
              </a>
            </div>
            <ol className="lg:col-span-8 relative">
              <span className="absolute left-[23px] top-6 bottom-6 w-px bg-[var(--line)]" aria-hidden="true" />
              {c.process.steps.map((step, i) => {
                const Icon = [Inbox, PhoneCall, ShieldCheck, Send][i];
                return (
                  <li key={step.title} className="relative flex gap-6 pb-9 last:pb-0">
                    <span
                      className={`relative z-10 h-12 w-12 shrink-0 rounded-full grid place-items-center ${
                        i === 3 ? 'bg-[var(--blue)] text-white' : 'bg-white text-[var(--blue)] ring-1 ring-[var(--line)]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="flex-1 rounded-[10px] bg-[var(--paper)] px-6 py-5">
                      <h3 className="text-[19px] font-semibold tracking-[-0.01em]">{step.title}</h3>
                      <p className="mt-1.5 text-[15.5px] leading-[1.6] text-[var(--ink-soft)] max-w-[60ch]">{step.text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* MAP */}
        <section id="gebiet" className="scroll-mt-16 border-y border-[var(--line)]">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28 grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 order-2 lg:order-1">
              <GermanyMap selected={states} onToggle={toggleState} className="w-full max-w-[460px] mx-auto h-auto drop-shadow-[0_20px_30px_rgba(15,30,61,0.12)]" />
              <p className="mt-3 text-center text-[11.5px] text-[var(--ink-soft)]">{c.map.credit}</p>
            </div>
            <div className="lg:col-span-6 order-1 lg:order-2">
              <h2 className={H2}>{c.map.title}</h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-[var(--ink-soft)] max-w-[52ch]">{c.map.lead}</p>

              <div className="mt-8 rounded-[12px] bg-white ring-1 ring-[var(--line)] p-6">
                <div className="text-[13.5px] font-semibold">{c.map.products}</div>
                <div className="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label={c.map.products}>
                  {c.industries.items.map((it, i) => (
                    <button
                      key={it.name}
                      role="radio"
                      aria-checked={product === i}
                      onClick={() => setProduct(i)}
                      className={`${s.focusRing} rounded-full px-3.5 py-1.5 text-[14px] border ${
                        product === i ? 'bg-[var(--blue)] border-[var(--blue)] text-white' : 'border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink)]'
                      }`}
                    >
                      {it.name}
                    </button>
                  ))}
                </div>

                <div className="mt-6 text-[13.5px] font-semibold">{c.map.states}</div>
                <div className="mt-2.5 min-h-[34px] flex flex-wrap gap-2">
                  {states.length === 0 && <span className="text-[14px] text-[var(--ink-soft)]">{c.map.none}</span>}
                  {states.map((id) => (
                    <button
                      key={id}
                      onClick={() => toggleState(id)}
                      className={`${s.focusRing} inline-flex items-center gap-1.5 rounded-full bg-[var(--blue-wash)] text-[var(--blue-deep)] px-3 py-1 text-[14px]`}
                    >
                      {STATE_NAMES[id]} <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  ))}
                </div>

                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <label className="sr-only" htmlFor="plz">
                    {c.region.plzLabel}
                  </label>
                  <input
                    id="plz"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={5}
                    value={plz}
                    onChange={(e) => setPlz(e.target.value.replace(/\D/g, ''))}
                    placeholder={`${c.region.plzLabel} (${c.region.plzPlaceholder})`}
                    className="flex-1 rounded-md border border-[var(--line)] px-4 py-3 text-[16px] focus:outline-none focus:border-[var(--blue)] focus:ring-1 focus:ring-[var(--blue)]"
                  />
                  <button onClick={requestRegion} className={`${s.focusRing} rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] text-white font-semibold px-5 py-3`}>
                    {c.map.button}
                  </button>
                </div>
                <p className="mt-2.5 text-[13px] text-[var(--ink-soft)]">{c.region.hint}</p>
              </div>
            </div>
          </div>
        </section>

        {/* INDUSTRIES */}
        <section id="branchen" className="bg-white scroll-mt-20">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28">
            <div className="grid lg:grid-cols-12 gap-6 items-end">
              <h2 className={`lg:col-span-7 ${H2} max-w-[20ch]`}>{c.industries.title}</h2>
              <p className="lg:col-span-5 text-[17px] leading-[1.6] text-[var(--ink-soft)]">{c.industries.lead}</p>
            </div>
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {c.industries.items.map((item, i) => {
                const Scene = INDUSTRY_SCENES[i];
                const big = i === 0;
                const wide = i === c.industries.items.length - 1;
                return (
                  <li
                    key={item.name}
                    className={`rounded-[14px] overflow-hidden ring-1 ring-[var(--line)] bg-white flex ${wide ? 'flex-col sm:flex-row sm:col-span-2 lg:col-span-3' : 'flex-col'} ${big ? 'lg:col-span-2' : ''}`}
                  >
                    <div className={`overflow-hidden ${big ? 'aspect-[16/7]' : wide ? 'aspect-[16/10] sm:aspect-auto sm:w-[44%] sm:min-h-[220px]' : 'aspect-[16/10]'}`}>
                      <Scene className="w-full h-full" />
                    </div>
                    <div className="p-6 flex-1 flex flex-col">
                      <h3 className="text-[22px] font-semibold tracking-[-0.02em]">{item.name}</h3>
                      <ul className={`mt-3 text-[15px] text-[var(--ink-soft)] ${big || wide ? 'grid sm:grid-cols-2 gap-x-6 gap-y-1.5' : 'space-y-1.5'}`}>
                        {item.questions.map((q) => (
                          <li key={q} className="flex items-baseline gap-2">
                            <Check className="w-3.5 h-3.5 text-[var(--blue)] translate-y-[2px] shrink-0" strokeWidth={3} />
                            {q}
                          </li>
                        ))}
                      </ul>
                      <button
                        onClick={() => prefillContact({ product: FORM_PRODUCTS[i] })}
                        className={`${s.focusRing} mt-5 self-start rounded text-[15px] font-semibold text-[var(--blue)] hover:text-[var(--blue-deep)] underline-offset-4 hover:underline`}
                      >
                        {c.industries.request}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* CALL DEMO */}
        <section id="leistung" className="scroll-mt-20 bg-[var(--paper)]">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-28">
            <div className="grid lg:grid-cols-12 gap-8 items-end">
              <h2 className={`lg:col-span-6 ${H2} max-w-[18ch]`}>{c.demo.title}</h2>
              <div className="lg:col-span-6">
                <p className="text-[17px] leading-[1.6] text-[var(--ink-soft)]">{c.demo.lead}</p>
                <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
                  {c.demo.points.map((p) => (
                    <li key={p} className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-[var(--green)]" strokeWidth={3} /> {p}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div ref={demoRef} className="mt-12">
              <CallDemo c={c} play={playDemo} />
              <p className="mt-3 text-[13px] text-[var(--ink-soft)]">
                {active === 'de' ? 'Beispielgespräch, Namen geändert.' : active === 'tr' ? 'Örnek görüşme, isimler değiştirildi.' : 'Example call, names changed.'}
              </p>
            </div>
          </div>
        </section>

        {/* DARK CTA */}
        <section className={`${s.darkField} text-white`}>
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-24 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7">
              <h2 className={H2}>{c.region.title}</h2>
              <p className="mt-5 text-[17px] leading-[1.6] text-white/75 max-w-[54ch]">{c.region.lead}</p>
            </div>
            <form
              className="lg:col-span-5 flex flex-col sm:flex-row gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                requestRegion();
              }}
            >
              <label className="sr-only" htmlFor="plz2">
                {c.region.plzLabel}
              </label>
              <input
                id="plz2"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                value={plz}
                onChange={(e) => setPlz(e.target.value.replace(/\D/g, ''))}
                placeholder={c.region.plzPlaceholder}
                className="flex-1 rounded-md bg-white/10 ring-1 ring-white/25 placeholder:text-white/50 px-4 py-3 text-[16px] focus:outline-none focus:ring-2 focus:ring-white"
              />
              <button type="submit" className="rounded-md bg-white text-[var(--ink)] font-semibold px-5 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ink)]">
                {c.region.button}
              </button>
            </form>
          </div>
        </section>

        {/* FAQ */}
        <section id="fragen" className={`bg-white scroll-mt-20 ${s.faq}`}>
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-20 lg:py-24 grid lg:grid-cols-12 gap-10">
            <h2 className={`lg:col-span-4 ${H2}`}>{c.faq.title}</h2>
            <div className="lg:col-span-8 border-t border-[var(--line)]">
              {c.faq.items.map((f) => (
                <details key={f.q} className="border-b border-[var(--line)]">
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

        <ContactFormSection />
      </main>

      {/* FOOTER */}
      <footer className={`${s.darkField} text-white`}>
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16 grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <Logo inverted />
            <p className="mt-4 text-[15px] text-white/70 max-w-[36ch]">{c.footer.tagline}</p>
            <a href="#gebiet" className="mt-6 inline-block rounded-md bg-[var(--blue)] hover:bg-[var(--blue-deep)] px-4 py-2.5 text-[15px] font-semibold">
              {c.nav.cta}
            </a>
          </div>
          <nav className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-8 text-[15px]" aria-label="Footer">
            <div>
              <div className="font-semibold mb-3">{c.footer.product}</div>
              <ul className="space-y-2 text-white/70">
                <li><a className="hover:text-white" href="#ablauf">{c.nav.how}</a></li>
                <li><a className="hover:text-white" href="#branchen">{c.nav.industries}</a></li>
                <li><a className="hover:text-white" href="#gebiet">{c.nav.region}</a></li>
                <li><a className="hover:text-white" href="#leistung">{c.nav.sheet}</a></li>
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
