"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowRight, ArrowUpRight, Pause, Play, Ruler, Scissors, Truck, RotateCcw, ShieldCheck, PackageCheck } from "lucide-react";
import StoreCard from "./StoreCard";
import { EASE, EASE_OUT_EXPO, Reveal, Lines, Wipe, Img, CountUp, SectionHead, RailArrows, ViewAll, Stars, useRail } from "./parts";

/* ----------------------------------------------------------------------------------------------- Hero */
const SLIDE_MS = 7000;

export function Hero({ slides }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], reduce ? ["0%", "0%"] : ["0%", "18%"]);
  const fade = useTransform(scrollYProgress, [0, 0.6], [1, 0]);
  const n = slides.length;

  useEffect(() => {
    if (paused || n < 2) return;
    const t = setTimeout(() => setI((x) => (x + 1) % n), SLIDE_MS);
    return () => clearTimeout(t);
  }, [i, paused, n]);

  const s = slides[i];
  return (
    <section ref={ref} className="relative -mt-16 h-[calc(100svh-36px)] max-h-[980px] min-h-[600px] overflow-hidden bg-[#17120f] text-white" aria-roledescription="carousel" aria-label="Featured">
      <motion.div className="absolute inset-0" style={{ y }}>
        <AnimatePresence initial={false}>
          <motion.div key={i} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 1.2, ease: EASE }}>
            <motion.img
              src={s.image}
              alt={s.alt}
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: s.position || "center" }}
              initial={reduce ? false : { scale: 1.14 }}
              animate={{ scale: 1.02 }}
              transition={{ duration: SLIDE_MS / 1000 + 2, ease: "linear" }}
            />
          </motion.div>
        </AnimatePresence>
      </motion.div>
      {/* Legibility: a soft top shade for the clear header, and a corner shade behind the copy. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/45 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[70%] bg-gradient-to-t from-black/75 via-black/35 to-transparent md:hidden" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_100%,rgba(0,0,0,0.62)_0%,rgba(0,0,0,0.2)_45%,rgba(0,0,0,0)_70%)]" />

      <motion.div className="st-wrap relative flex h-full flex-col justify-end pb-28 md:pb-32" style={{ opacity: fade }}>
        <div key={i} className="max-w-[760px]">
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.15 }} className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[12px] font-medium tracking-[0.02em] backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />{s.kicker}
          </motion.p>
          <Lines as="h1" immediate delay={0.2} text={s.title} className="st-display text-[clamp(44px,6vw,96px)] leading-[0.95] tracking-[-0.05em]" />
          <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.55 }} className="mt-6 max-w-[460px] text-[16px] leading-[1.55] text-white/85 md:text-[18px]">
            {s.text}
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.68 }} className="mt-9 flex flex-wrap gap-3">
            {s.ctas.map((c, k) => (
              <Link key={c.href} href={c.href} className={`st-btn ${k === 0 ? "st-btn--light" : "st-btn--glass"}`}>
                {c.label}{k === 0 && <ArrowRight className="h-4 w-4" />}
              </Link>
            ))}
          </motion.div>
        </div>
      </motion.div>

      {n > 1 && (
        <div className="st-wrap absolute inset-x-0 bottom-8 flex items-end gap-6">
          <div className="flex flex-1 gap-3 md:max-w-[600px]">
            {slides.map((sl, k) => (
              <button key={k} type="button" onClick={() => setI(k)} className="group flex-1 text-left" aria-label={`Show slide ${k + 1}: ${sl.label}`} aria-current={k === i}>
                <span className={`mb-2.5 hidden text-[12px] font-medium transition-opacity duration-500 md:block ${k === i ? "opacity-100" : "opacity-55 group-hover:opacity-90"}`}>{sl.label}</span>
                <span className="block h-[2px] overflow-hidden rounded-full bg-white/25">
                  <span
                    key={`${k}-${i}-${paused}`}
                    className="block h-full origin-left rounded-full bg-white"
                    style={{ transform: k < i ? "scaleX(1)" : "scaleX(0)", animation: k === i && !paused ? `st-progress ${SLIDE_MS}ms linear forwards` : undefined }}
                  />
                </span>
              </button>
            ))}
          </div>
          <span className="hidden text-[13px] font-medium tabular-nums text-white/80 md:block">
            {String(i + 1).padStart(2, "0")} <span className="text-white/40">/ {String(n).padStart(2, "0")}</span>
          </span>
          <button type="button" onClick={() => setPaused((p) => !p)} className="grid h-10 w-10 place-items-center rounded-full border border-white/30 backdrop-blur-md transition-colors hover:bg-white/15" aria-label={paused ? "Play slideshow" : "Pause slideshow"}>
            {paused ? <Play className="h-3.5 w-3.5" fill="currentColor" /> : <Pause className="h-3.5 w-3.5" fill="currentColor" />}
          </button>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ USP strip */
const USP_ICONS = { Truck, Ruler, RotateCcw, ShieldCheck };

export function Usps({ items }) {
  if (!items?.length) return null;
  return (
    <section className="border-b border-[var(--st-line)]">
      <ul className="st-wrap grid grid-cols-2 gap-y-4 py-5 md:grid-cols-4">
        {items.map((it, k) => {
          const Icon = USP_ICONS[it.icon] || PackageCheck;
          return (
            <Reveal as="li" key={it.text} delay={k * 0.06} y={10} className="flex items-center justify-center gap-2.5 text-[13px] font-medium md:text-[14px]">
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.5} />
              {it.text}
            </Reveal>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------------ Brand statement + numbers */
export function Statement({ stats }) {
  const items = [
    { value: stats.styles, label: "Styles in leather, shearling and suede" },
    { value: stats.avg, decimals: 2, label: `Average rating from ${stats.count.toLocaleString("en-US")} reviews`, star: true },
    stats.returnDays && { value: stats.returnDays, suffix: " days", label: "To return or exchange" },
    { text: "Every size", label: "Or cut to your own measurements" },
  ].filter(Boolean);
  return (
    <section className="st-wrap py-24 md:py-36">
      <Reveal y={10}><p className="st-eyebrow mb-6 text-[13px] font-medium text-[var(--st-mute)]">Pairo Lifestyle</p></Reveal>
      <Lines as="p" text={"Real leather, cut by hand\nand made to *fit you.*"} className="st-display max-w-[1200px] text-[clamp(28px,7.4vw,96px)] leading-[0.96]" />
      <div className="mt-16 grid grid-cols-2 border-t border-[var(--st-line)] md:mt-24 md:grid-cols-4">
        {items.map((it, k) => (
          <Reveal key={it.label} delay={k * 0.08} className={`py-8 pr-6 md:py-10 ${k > 0 ? "md:border-l md:border-[var(--st-line)] md:pl-8" : ""} ${k % 2 === 1 ? "border-l border-[var(--st-line)] pl-5 md:pl-8" : ""}`}>
            <span className="st-display flex items-baseline gap-1 whitespace-nowrap text-[clamp(34px,4vw,64px)] leading-none">
              {it.text ? it.text : <CountUp value={it.value} decimals={it.decimals || 0} suffix={it.suffix || ""} />}
              {it.star && <span className="text-[0.45em] text-[var(--st-ink)]">★</span>}
            </span>
            <span className="mt-3 block max-w-[220px] text-[14px] leading-[1.45] text-[var(--st-mute)]">{it.label}</span>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------- Categories: bento + rail */
export function Categories({ items }) {
  const { ref: railRef, ...ctl } = useRail();
  if (!items?.length) return null;
  const tile = (it, k, cls) => (
    <Reveal key={it.href} delay={Math.min(k, 5) * 0.05} y={16} className={cls}>
      <Link href={it.href} className="group block">
        <span className="relative block aspect-[4/5] overflow-hidden rounded-[var(--st-r)] bg-[var(--st-surface)]">
          <Img src={it.image} alt="" className="st-zoom absolute inset-0 h-full w-full object-cover" style={{ objectPosition: it.position || "75% center" }} />
        </span>
        <span className="mt-3 flex items-baseline justify-between gap-2">
          <span className="text-[15px] font-semibold tracking-[-0.015em]"><span className="st-link">{it.label}</span></span>
          <span className="text-[13px] text-[var(--st-mute)]">{it.count}</span>
        </span>
      </Link>
    </Reveal>
  );
  return (
    <section className="py-16 md:py-24">
      <SectionHead title="Shop by category" kicker="Leather, shearling and more">
        <span className="md:hidden"><RailArrows rail={ctl} label="categories" /></span>
      </SectionHead>
      <div className="st-wrap hidden grid-cols-5 gap-x-4 gap-y-9 md:grid">{items.map((it, k) => tile(it, k))}</div>
      <div ref={railRef} className="st-rail md:hidden">
        {items.map((it, k) => tile(it, k, "w-[44vw] sm:w-[30vw]"))}
        <div className="w-px" aria-hidden="true" />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------------- Product rail with tabs */
export function ProductTabs({ title, kicker, tabs, tone = "white", panel = false }) {
  const [tab, setTab] = useState(0);
  const { ref: railRef, ...rail } = useRail();
  const current = tabs[tab];
  const { update } = rail;

  // Back to the first product whenever the tab changes.
  useEffect(() => {
    const el = railRef.current;
    if (el) el.scrollTo({ left: 0 });
    update();
  }, [tab, railRef, update]);

  return (
    <section className={panel ? "st-panel py-10 md:py-14" : `py-16 md:py-24 ${tone === "surface" ? "bg-[var(--st-surface)]" : ""}`}>
      <SectionHead title={title} kicker={kicker} action={<ViewAll href={current.href}>View all</ViewAll>}>
        {tabs.length > 1 && (
          <div className="inline-flex rounded-full bg-[var(--st-surface)] p-1 ring-1 ring-black/[0.04]" role="tablist" aria-label={`${title} filter`}>
            {tabs.map((t, k) => (
              <button key={t.label} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`relative h-9 rounded-full px-5 text-[14px] font-medium transition-colors ${tab === k ? "" : "text-[var(--st-mute)] hover:text-[var(--st-ink)]"}`}>
                {tab === k && <motion.span layoutId={`st-tab-${title}`} className="absolute inset-0 rounded-full bg-white shadow-[0_1px_8px_rgba(0,0,0,0.08)]" transition={{ duration: 0.45, ease: EASE }} />}
                <span className="relative">{t.label}</span>
              </button>
            ))}
          </div>
        )}
        <RailArrows rail={rail} label="products" />
      </SectionHead>

      {/* The scroller stays mounted across tabs (the arrows listen to it); cards are keyed per tab so they animate in. */}
      <div ref={railRef} className="st-rail">
        {current.products.map((p, k) => (
          <Reveal key={`${tab}-${p._id}`} delay={Math.min(k, 5) * 0.06} className="w-[70vw] sm:w-[42vw] md:w-[29vw] lg:w-[22vw] xl:w-[18.5vw]">
            <StoreCard product={p} listName={title} />
          </Reveal>
        ))}
        <div className="w-px" aria-hidden="true" />
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------------------- Promo tiles */
export function PromoTiles({ tiles }) {
  return (
    <section className="st-wrap grid gap-4 py-4 md:grid-cols-2 md:gap-5">
      {tiles.map((t, k) => (
        <Reveal key={t.href} delay={k * 0.08}>
          <Link href={t.href} className="group relative block aspect-[4/5] overflow-hidden rounded-[var(--st-r-lg)] bg-[var(--st-surface)] text-white md:aspect-[5/6]">
            <Img src={t.image} alt={t.alt} className="st-zoom absolute inset-0 h-full w-full object-cover" style={{ objectPosition: t.position || "center" }} />
            <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-transparent" />
            <span className="absolute inset-x-0 bottom-0 p-7 md:p-10">
              <span className="block text-[13px] font-medium text-white/80">{t.kicker}</span>
              <span className="st-display mt-2 block text-[clamp(30px,3.2vw,48px)] leading-[1]">{t.title.replace(/\*/g, "").replace(/\n/g, " ")}</span>
              <span className="st-btn st-btn--light mt-6">{t.cta}<ArrowRight className="h-4 w-4" /></span>
            </span>
          </Link>
        </Reveal>
      ))}
    </section>
  );
}

/* ---------------------------------------------------------------------------------- Sale countdown */
export function useCountdown(end) {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  if (!end || now === null) return null;
  const ms = Math.max(0, new Date(end).getTime() - now);
  return { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, s: Math.floor(ms / 1e3) % 60, over: ms === 0 };
}

export function Digit({ value }) {
  // Each change rolls the new number in from below.
  return (
    <span className="relative inline-block h-[1em] overflow-hidden align-top">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} className="block" initial={{ y: "100%" }} animate={{ y: "0%" }} exit={{ y: "-100%" }} transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function SaleBand({ sale }) {
  const left = useCountdown(sale?.endDate);
  if (!sale || left?.over) return null;
  const units = [["Days", left?.d], ["Hours", left?.h], ["Minutes", left?.m], ["Seconds", left?.s]];
  return (
    <section className="st-wrap py-16 md:py-24">
      <Reveal>
        <div className="relative overflow-hidden rounded-[var(--st-r-lg)] bg-[var(--st-ink)] px-6 py-12 text-white md:px-14 md:py-16">
          <div className="pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full bg-[radial-gradient(circle,rgba(180,35,24,0.5),transparent_62%)] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-48 left-1/3 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(142,98,53,0.35),transparent_62%)] blur-3xl" />
          <div className="relative grid items-end gap-12 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1.5 text-[12px] font-medium">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff5a4e]" />{sale.name} · Live now
              </p>
              <h2 className="st-display mt-6 text-[clamp(40px,5vw,76px)] leading-[0.95]">{sale.off} off everything.</h2>
              <p className="mt-6 max-w-[420px] text-[16px] leading-[1.55] text-white/70">{sale.code ? <>Use code <strong className="text-white">{sale.code}</strong> at checkout.</> : "Taken off automatically at checkout. No code needed."}</p>
              <Link href={sale.href} className="st-btn st-btn--light mt-9">Shop the sale<ArrowRight className="h-4 w-4" /></Link>
            </div>
            <div className="grid grid-cols-4 gap-2 md:gap-3" role="timer" aria-label="Time left in the sale">
              {units.map(([l, v]) => (
                <div key={l} className="rounded-[var(--st-r-lg)] border border-white/10 bg-white/[0.06] px-2 py-6 text-center backdrop-blur md:py-8">
                  <span className="st-display block text-[clamp(30px,3.4vw,52px)] leading-none tabular-nums">
                    {typeof v === "number" ? <Digit value={String(v).padStart(2, "0")} /> : "––"}
                  </span>
                  <span className="mt-3 block text-[11px] font-medium uppercase tracking-[0.1em] text-white/55">{l}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

/* ------------------------------------------------------------------------------- Made to measure */
export function MadeToMeasure({ image }) {
  const steps = [
    { icon: Scissors, title: "Pick a style", text: "Any jacket in the store, or send a photo of the one you have in mind." },
    { icon: Ruler, title: "Send your measurements", text: "A simple tape-measure guide. It takes about ten minutes." },
    { icon: Truck, title: "We make it for you", text: "Cut and stitched to your numbers, then shipped to your door." },
  ];
  return (
    <section className="bg-[var(--st-surface)] py-16 md:py-24">
      <div className="st-wrap grid items-center gap-10 md:grid-cols-2 md:gap-16">
        <Reveal className="relative aspect-[4/3] overflow-hidden rounded-[var(--st-r-lg)] md:aspect-[5/6]">
          <Img src={image} alt="Leather pattern pieces being cut by hand" className="absolute inset-0 h-full w-full object-cover" />
        </Reveal>
        <div>
          <Reveal y={12}>
            <p className="text-[13px] font-medium text-[var(--st-mute)]">Made to measure</p>
            <h2 className="st-display mt-3 text-[clamp(30px,3.4vw,48px)] leading-[1.02]">Your jacket, cut to your measurements.</h2>
            <p className="mt-5 max-w-[480px] text-[16px] leading-[1.6] text-[var(--st-mute)]">Every style can be made to your own numbers, for a fit off-the-rack sizes can&apos;t give you.</p>
          </Reveal>
          <ol className="mt-9 divide-y divide-[var(--st-line)] border-y border-[var(--st-line)]">
            {steps.map((st, k) => (
              <Reveal as="li" key={st.title} delay={0.1 + k * 0.07} y={10} className="flex gap-4 py-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white"><st.icon className="h-[18px] w-[18px]" strokeWidth={1.5} /></span>
                <span>
                  <span className="block text-[16px] font-semibold tracking-[-0.015em]">{st.title}</span>
                  <span className="mt-1 block text-[14.5px] leading-[1.55] text-[var(--st-mute)]">{st.text}</span>
                </span>
              </Reveal>
            ))}
          </ol>
          <Reveal delay={0.3} className="mt-9 flex flex-wrap gap-3">
            <Link href="/custom-jacket" className="st-btn st-btn--dark">Start your custom jacket<ArrowRight className="h-4 w-4" /></Link>
            <Link href="/size-chart" className="st-btn st-btn--outline">See the size guide</Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------- Reviews */
export function Reviews({ reviews, stats }) {
  const { ref: railRef, ...rail } = useRail();
  if (!reviews.length) return null;
  return (
    <section className="py-16 md:py-24">
      <SectionHead
        title={`Rated ${stats.avg.toFixed(2)} out of 5`}
        kicker={<span className="inline-flex items-center gap-2 text-[var(--st-ink)]"><Stars value={stats.avg} size={15} /> <span className="text-[var(--st-mute)]">from {stats.count.toLocaleString("en-US")} reviews</span></span>}
      >
        <RailArrows rail={rail} label="reviews" />
      </SectionHead>
      <div ref={railRef} className="st-rail">
        {reviews.map((r, k) => (
          <Reveal key={k} delay={Math.min(k, 4) * 0.06} className="w-[84vw] sm:w-[50vw] md:w-[36vw] lg:w-[28vw]">
            <figure className="flex h-full min-h-[290px] flex-col justify-between rounded-[var(--st-r-lg)] border border-[var(--st-line)] bg-white p-7 transition-shadow duration-500 hover:shadow-[0_18px_50px_-24px_rgba(0,0,0,0.25)] md:p-8">
              <div>
                <Stars value={5} size={14} />
                <blockquote className="mt-5 line-clamp-6 text-[17px] leading-[1.5] tracking-[-0.01em]">“{r.text}”</blockquote>
              </div>
              <figcaption className="mt-7 flex items-center gap-3 border-t border-[var(--st-line)] pt-5">
                {r.image && <Img src={r.image} alt="" className="h-12 w-12 rounded-[var(--st-r)] bg-[var(--st-surface)] object-cover" />}
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold">{r.name}</span>
                  {r.product && (r.href ? <Link href={r.href} className="st-link line-clamp-1 text-[13px] text-[var(--st-mute)]">{r.product}</Link> : <span className="line-clamp-1 text-[13px] text-[var(--st-mute)]">{r.product}</span>)}
                </span>
              </figcaption>
            </figure>
          </Reveal>
        ))}
        <div className="w-px" aria-hidden="true" />
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------- Journal */
export function Journal({ posts }) {
  if (!posts.length) return null;
  return (
    <section className="pb-20 pt-4 md:pb-28">
      <SectionHead title="From the journal" kicker="Guides and stories" action={<ViewAll href="/blog">All stories</ViewAll>} />
      <div className="st-wrap grid gap-10 md:grid-cols-3 md:gap-5">
        {posts.map((p, k) => (
          <Link key={p.slug} href={`/blog/${p.slug}`} className="group block">
            <span className="relative block aspect-[16/11] overflow-hidden rounded-[var(--st-r-lg)] bg-[var(--st-surface)]">
              <Img src={p.image} alt="" className="st-zoom absolute inset-0 h-full w-full object-cover" />
            </span>
            <Reveal delay={0.15 + k * 0.1} y={12}>
              <p className="mt-5 text-[13px] text-[var(--st-mute)]">{p.date}</p>
              <h3 className="mt-1.5 text-[21px] font-semibold leading-[1.2] tracking-[-0.03em]"><span className="st-link">{p.title}</span></h3>
            </Reveal>
          </Link>
        ))}
      </div>
    </section>
  );
}
