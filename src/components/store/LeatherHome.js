"use client";

// Homepage concept "Leather": full-bleed photography, no boxed cards. Colours are strictly the site theme
// (background, foreground, primary, muted, secondary, card, radius); see .st--leather in store.css.
import { useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Truck, RotateCcw, Ruler, ShieldCheck } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";
import StoreHeader from "./StoreHeader";
import StoreCard from "./StoreCard";
import { Newsletter } from "./StoreFooter";
import { EASE, Reveal, Img, Stars, RailArrows, useRail } from "./parts";
import { useCountdown } from "./Sections";
import wordmark from "@/assets/pairo-wordmark.png";
import "./store.css";

const ON_DARK = "text-[var(--lx-on-dark)]";

const Eyebrow = ({ children, light = false }) => (
  <p className={`mb-4 text-[11.5px] font-semibold uppercase tracking-[0.18em] ${light ? "text-[var(--lx-soft-on-dark)]/80" : "text-[var(--primary)]"}`}>{children}</p>
);

const TextLink = ({ href, children, light = false }) => (
  <Link href={href} className={`group inline-flex items-center gap-2 border-b pb-1 text-[14px] font-medium transition-colors ${light ? "border-[var(--lx-on-dark)]/40 text-[var(--lx-on-dark)] hover:border-[var(--lx-on-dark)]" : "border-[var(--foreground)]/30 hover:border-[var(--foreground)]"}`}>
    {children}<ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
  </Link>
);

function Head({ eyebrow, title, children }) {
  return (
    <div className="st-wrap mb-8 flex flex-wrap items-end justify-between gap-6 md:mb-12">
      <Reveal y={14}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className="st-display text-[clamp(30px,3.4vw,52px)] leading-[1]">{title}</h2>
      </Reveal>
      {children && <div className="flex flex-wrap items-center gap-6">{children}</div>}
    </div>
  );
}

/** Underlined text tabs (no pills or boxes). */
function Tabs({ tabs, value, onChange, id }) {
  if (tabs.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-2" role="tablist">
      {tabs.map((x, k) => (
        <button key={x.label} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`relative pb-1.5 text-[15px] font-medium transition-colors ${value === k ? "" : "text-[var(--st-mute)] hover:text-[var(--foreground)]"}`}>
          {x.label}
          {value === k && <motion.span layoutId={`lx-tab-${id}`} className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]" transition={{ duration: 0.4, ease: EASE }} />}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------- Hero */
const QUICK = [
  { label: "Men's leather", href: "/collections/men-leather-jackets" },
  { label: "Women's leather", href: "/collections/women-leather-jackets" },
  { label: "Shearling", href: "/collections/men-shearling-jackets" },
  { label: "Made to measure", href: "/custom-jacket" },
];

function Hero({ sale }) {
  const reduce = useReducedMotion();
  return (
    <section className={`relative -mt-16 h-[calc(100svh-36px)] min-h-[640px] max-h-[1000px] overflow-hidden bg-[var(--lx-dark)] ${ON_DARK}`}>
      <motion.img
        src="/uploads/1794073265239-men.webp"
        alt="A man in a brown shearling leather jacket"
        fetchPriority="high"
        className="absolute inset-0 h-full w-full object-cover object-[62%_28%]"
        initial={reduce ? false : { scale: 1.08 }}
        animate={{ scale: 1 }}
        transition={{ duration: 2.2, ease: EASE }}
      />
      <div className="lx-shade-hero absolute inset-0 max-md:hidden" />
      <div className="lx-shade-up absolute inset-0 md:hidden" />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[var(--lx-deep)]/60 to-transparent" />

      <div className="st-wrap relative flex h-full flex-col justify-end pb-10 md:justify-center md:pb-24">
        <div className="max-w-[660px]">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.2 }}>
            <Eyebrow light>{sale ? `${sale.name} · ${sale.off} off everything` : "Handmade leather jackets"}</Eyebrow>
          </motion.div>
          <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.1, ease: EASE, delay: 0.3 }} className="st-display text-[clamp(46px,6.2vw,104px)] leading-[0.94]">
            Real leather.<br /><span className="text-[var(--lx-soft-on-dark)]/70">Made to fit you.</span>
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease: EASE, delay: 0.45 }} className="mt-6 max-w-[460px] text-[16px] leading-[1.6] opacity-80 md:text-[18px]">
            Jackets, coats and shearling cut from full-grain hides and stitched by hand. In your size, or made to your measurements.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease: EASE, delay: 0.55 }} className="mt-9 flex flex-wrap gap-3">
            <Link href="/collections/men" className="lx-btn lx-btn--light">Shop men<ArrowRight className="h-4 w-4" /></Link>
            <Link href="/collections/women" className="lx-btn lx-btn--line">Shop women<ArrowRight className="h-4 w-4" /></Link>
          </motion.div>
        </div>
      </div>

      {/* Quick ways in, along the bottom edge of the photo */}
      <motion.nav initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 0.8 }} aria-label="Shop by" className="absolute inset-x-0 bottom-0 hidden border-t border-[var(--lx-on-dark)]/15 md:block">
        <ul className="st-wrap grid grid-cols-4">
          {QUICK.map((q, k) => (
            <li key={q.href} className={k ? "border-l border-[var(--lx-on-dark)]/15" : ""}>
              <Link href={q.href} className={`group flex items-center justify-between py-6 text-[15px] font-medium ${k ? "pl-6" : ""} pr-6`}>
                {q.label}<ArrowRight className="h-4 w-4 opacity-60 transition-all duration-300 group-hover:translate-x-1 group-hover:opacity-100" />
              </Link>
            </li>
          ))}
        </ul>
      </motion.nav>
    </section>
  );
}

/* --------------------------------------------------------------------------------------- Promises */
const ICONS = { Truck, Ruler, RotateCcw, ShieldCheck };
function Promises({ items }) {
  if (!items?.length) return null;
  return (
    <section className="border-b border-[var(--st-line)]">
      <ul className="st-wrap grid grid-cols-2 md:grid-cols-4">
        {items.map((it, k) => {
          const Icon = ICONS[it.icon] || ShieldCheck;
          return (
            <li key={it.text} className={`flex items-center gap-3 py-5 text-[13px] font-medium md:justify-center md:py-6 md:text-[14px] ${k % 2 ? "pl-4 md:pl-0" : ""} ${k > 0 ? "md:border-l md:border-[var(--st-line)]" : ""}`}>
              <Icon className="h-[19px] w-[19px] shrink-0 text-[var(--primary)]" strokeWidth={1.5} />{it.text}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------------------------- Categories */
function Categories({ items }) {
  const { ref, ...rail } = useRail();
  if (!items?.length) return null;
  return (
    <section className="pt-20 md:pt-28">
      <Head eyebrow="The collection" title="Shop by category"><RailArrows rail={rail} label="categories" /></Head>
      {/* A filmstrip of photos, edge to edge: no boxes, only a hairline between them. */}
      <div ref={ref} className="lx-strip">
        {items.map((c) => (
          <Link key={c.href} href={c.href} className={`group relative block aspect-[3/4] w-[64vw] shrink-0 overflow-hidden bg-[var(--lx-dark)] sm:w-[40vw] md:w-[26vw] lg:w-[20vw] ${ON_DARK}`}>
            <Img src={c.image} alt="" className="st-zoom absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "72% center" }} />
            <span className="lx-shade-up absolute inset-0" />
            <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-5 md:p-6">
              <span className="text-[18px] font-semibold tracking-[-0.02em] md:text-[20px]">{c.label}</span>
              <span className="shrink-0 text-[12px] font-medium opacity-70">{c.count} styles</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------ Product grid */
function NewArrivals({ tabs }) {
  const [tab, setTab] = useState(0);
  const t = tabs[tab];
  return (
    <section className="py-20 md:py-28">
      <Head eyebrow="Just landed" title="New arrivals">
        <Tabs tabs={tabs} value={tab} onChange={setTab} id="new" />
        <TextLink href={t.href}>View all</TextLink>
      </Head>
      <div className="st-wrap grid grid-cols-2 gap-x-3 gap-y-10 md:grid-cols-4 md:gap-x-5 md:gap-y-14">
        {t.products.slice(0, 8).map((p, k) => (
          <Reveal key={`${tab}-${p._id}`} delay={(k % 4) * 0.06} y={18}>
            <StoreCard product={p} listName="New arrivals" />
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// Best sellers, filterable by where the jacket is from (the store's screen collections).
const SCREEN = [
  ["TV series", /tv series/i, "/collections/tv-series-outfits"],
  ["Movies", /movie/i, "/collections/movies-outfits"],
  ["Celebrities", /celebrit/i, "/collections/celebrities-outfits"],
  ["Gaming", /gaming/i, "/collections/gaming-outfits"],
];

function BestSellers({ products }) {
  const { ref, ...rail } = useRail();
  const tabs = useMemo(() => {
    const names = (p) => [p.primaryCategory, ...(p.categories || [])].map((c) => c?.name || "").join(" ");
    const list = [{ label: "All", href: "/shop", products: products.slice(0, 12) }];
    for (const [label, re, href] of SCREEN) {
      const ps = products.filter((p) => re.test(names(p)));
      if (ps.length >= 4) list.push({ label, href, products: ps.slice(0, 12) });
    }
    return list;
  }, [products]);
  const [tab, setTab] = useState(0);
  const t = tabs[tab];
  const pick = (k) => {
    setTab(k);
    ref.current?.scrollTo({ left: 0 });
  };
  return (
    <section className="py-20 md:py-28">
      <Head eyebrow="Most loved" title="Best sellers">
        <Tabs tabs={tabs} value={tab} onChange={pick} id="best" />
        <RailArrows rail={rail} label="products" />
      </Head>
      <div ref={ref} className="st-rail">
        {t.products.map((p, k) => (
          <Reveal key={`${tab}-${p._id}`} delay={Math.min(k, 4) * 0.05} y={14} className="w-[64vw] sm:w-[40vw] md:w-[28vw] lg:w-[22vw]">
            <StoreCard product={p} listName="Best sellers" />
          </Reveal>
        ))}
        <div className="w-px" aria-hidden="true" />
      </div>
      <div className="st-wrap mt-10"><TextLink href={t.href}>Shop all {t.label === "All" ? "best sellers" : t.label.toLowerCase()}</TextLink></div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------- Craft story */
function Craft({ image }) {
  const facts = [
    ["Full-grain hides", "Lambskin, cowhide and real sheepskin, chosen piece by piece."],
    ["Stitched by hand", "Every seam, lining and zip finished by our makers."],
    ["Cut to your size", "Send your measurements and we make the jacket around you."],
  ];
  return (
    <section className={`lx-grain relative bg-[var(--lx-dark)] ${ON_DARK}`}>
      <div className="grid md:grid-cols-2">
        <div className="relative min-h-[420px] overflow-hidden bg-[var(--lx-deep)] md:min-h-[760px]">
          <Img src={image} alt="Leather pattern pieces being cut by hand" className="absolute inset-0 h-full w-full object-cover" />
        </div>
        <div className="flex flex-col justify-center px-[clamp(20px,5vw,96px)] py-16 md:py-24">
          <Reveal y={16}>
            <Eyebrow light>How we make it</Eyebrow>
            <h2 className="st-display max-w-[560px] text-[clamp(34px,3.8vw,60px)] leading-[0.98]">Made by hand, from the hide up.</h2>
          </Reveal>
          <ol className="mt-10 max-w-[560px] border-t border-[var(--lx-on-dark)]/15">
            {facts.map(([h, p], k) => (
              <Reveal as="li" key={h} delay={0.1 + k * 0.08} y={10} className="grid grid-cols-[48px_1fr] gap-2 border-b border-[var(--lx-on-dark)]/15 py-6">
                <span className="text-[13px] font-semibold tabular-nums opacity-60">0{k + 1}</span>
                <span>
                  <span className="block text-[18px] font-semibold tracking-[-0.02em]">{h}</span>
                  <span className="mt-1 block text-[15px] leading-[1.55] opacity-65">{p}</span>
                </span>
              </Reveal>
            ))}
          </ol>
          <Reveal delay={0.3} className="mt-10 flex flex-wrap items-center gap-6">
            <Link href="/custom-jacket" className="lx-btn lx-btn--light">Start a custom jacket<ArrowRight className="h-4 w-4" /></Link>
            <TextLink href="/size-chart" light>Size guide</TextLink>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------- Men / Women */
function Split() {
  const halves = [
    { label: "Men", href: "/collections/men", image: "/uploads/1784035442263-mens-shearling-jackets.webp", text: "Biker, bomber, aviator and shearling." },
    { label: "Women", href: "/collections/women", image: "/uploads/1786024571810-womens-shearling-jackets.webp", text: "Biker, coats and shearling, cut close." },
  ];
  return (
    <section className="grid gap-[2px] md:grid-cols-2">
      {halves.map((h) => (
        <Link key={h.href} href={h.href} className={`group relative block aspect-[4/5] overflow-hidden bg-[var(--lx-dark)] md:aspect-[5/6] ${ON_DARK}`}>
          <Img src={h.image} alt={`${h.label}'s leather jackets`} className="st-zoom absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "72% center" }} />
          <span className="lx-shade-up absolute inset-0" />
          <span className="absolute inset-x-0 bottom-0 p-[clamp(24px,4vw,64px)]">
            <span className="st-display block text-[clamp(48px,6vw,96px)] leading-[0.9]">{h.label}</span>
            <span className="mt-3 block text-[16px] opacity-75">{h.text}</span>
            <span className="mt-6 inline-flex items-center gap-2 border-b border-[var(--lx-on-dark)]/50 pb-1 text-[14px] font-medium">Shop {h.label.toLowerCase()}<ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" /></span>
          </span>
        </Link>
      ))}
    </section>
  );
}

/* --------------------------------------------------------------------------------------- Sale band */
function SaleLine({ sale }) {
  const left = useCountdown(sale?.endDate);
  if (!sale || left?.over) return null;
  const pad = (v) => String(v ?? 0).padStart(2, "0");
  const units = left ? [[left.d, "days"], [pad(left.h), "hrs"], [pad(left.m), "min"], [pad(left.s), "sec"]] : [];
  return (
    <section className={`lx-grain relative bg-[var(--lx-deep)] ${ON_DARK}`}>
      <div className="st-wrap flex flex-col items-start justify-between gap-6 py-10 md:flex-row md:items-center md:py-12">
        <div>
          <Eyebrow light>{sale.name}</Eyebrow>
          <p className="st-display text-[clamp(30px,3.2vw,48px)] leading-[1]">{sale.off} off everything</p>
          <p className="mt-2 text-[15px] opacity-70">{sale.code ? <>Use code <strong>{sale.code}</strong> at checkout.</> : "Taken off at checkout, no code needed."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-10 gap-y-6">
          {left && (
            <div className="flex gap-6 tabular-nums" role="timer" aria-label="Time left in the sale">
              {units.map(([v, l]) => (
                <span key={l} className="text-center">
                  <span className="st-display block text-[34px] leading-none">{v}</span>
                  <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] opacity-60">{l}</span>
                </span>
              ))}
            </div>
          )}
          <Link href={sale.href} className="lx-btn lx-btn--light">Shop the sale<ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------- Reviews */
function Reviews({ reviews, stats }) {
  const [i, setI] = useState(0);
  if (!reviews.length) return null;
  const r = reviews[i];
  const go = (d) => setI((x) => (x + d + reviews.length) % reviews.length);
  return (
    <section className="bg-[var(--secondary)] py-20 md:py-32">
      <div className="st-wrap grid gap-12 md:grid-cols-[280px_1fr] md:gap-20">
        <Reveal>
          <Eyebrow>Reviews</Eyebrow>
          <p className="st-display text-[72px] leading-none md:text-[96px]">{stats.avg.toFixed(2)}</p>
          <Stars value={stats.avg} size={16} className="mt-4 text-[var(--primary)]" />
          <p className="mt-3 text-[14px] text-[var(--st-mute)]">from {stats.count.toLocaleString("en-US")} verified buyers</p>
          <div className="mt-8 flex gap-2">
            <button type="button" onClick={() => go(-1)} className="lx-round" aria-label="Previous review"><ArrowLeft className="h-[18px] w-[18px]" /></button>
            <button type="button" onClick={() => go(1)} className="lx-round" aria-label="Next review"><ArrowRight className="h-[18px] w-[18px]" /></button>
          </div>
        </Reveal>
        <div className="min-h-[300px] border-t border-[var(--st-line)] pt-10 md:border-l md:border-t-0 md:pl-20 md:pt-0">
          <AnimatePresence mode="wait">
            <motion.figure key={i} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.45, ease: EASE }}>
              <Stars value={5} size={15} className="mb-6 text-[var(--primary)]" />
              <blockquote className="st-display max-w-[920px] text-[clamp(24px,2.6vw,40px)] font-medium leading-[1.2] tracking-[-0.03em]">“{r.text}”</blockquote>
              <figcaption className="mt-10 flex items-center gap-4">
                {r.image && <Img src={r.image} alt="" className="h-14 w-14 rounded-[var(--radius)] bg-[var(--muted)] object-cover" />}
                <span>
                  <span className="block text-[15px] font-semibold">{r.name} <span className="font-normal text-[var(--st-mute)]">· Verified buyer</span></span>
                  {r.product && (r.href ? <Link href={r.href} className="st-link text-[14px] text-[var(--st-mute)]">{r.product}</Link> : <span className="text-[14px] text-[var(--st-mute)]">{r.product}</span>)}
                </span>
              </figcaption>
            </motion.figure>
          </AnimatePresence>
          <div className="mt-10 flex items-center gap-1.5" aria-hidden="true">
            {reviews.map((_, k) => <span key={k} className={`h-[2px] transition-all duration-500 ${k === i ? "w-8 bg-[var(--primary)]" : "w-4 bg-[var(--st-line)]"}`} />)}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------- Journal */
function Journal({ posts }) {
  if (!posts.length) return null;
  return (
    <section className="py-20 md:py-28">
      <Head eyebrow="The journal" title="Guides and stories"><TextLink href="/blog">All stories</TextLink></Head>
      <div className="st-wrap grid gap-10 md:grid-cols-3 md:gap-6">
        {posts.map((p, k) => (
          <Reveal key={p.slug} delay={k * 0.08}>
            <Link href={`/blog/${p.slug}`} className="group block">
              <span className="relative block aspect-[4/3] overflow-hidden rounded-[var(--radius)] bg-[var(--muted)]">
                <Img src={p.image} alt="" className="st-zoom absolute inset-0 h-full w-full object-cover" />
              </span>
              <p className="mt-5 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[var(--primary)]">{p.date}</p>
              <h3 className="mt-2 text-[20px] font-semibold leading-[1.25] tracking-[-0.025em]"><span className="st-link">{p.title}</span></h3>
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ Footer */
const COLS = [
  ["Shop", [["Men", "/collections/men"], ["Women", "/collections/women"], ["New arrivals", "/shop"], ["Custom jacket", "/custom-jacket"]]],
  ["Help", [["Track your order", "/track-order"], ["Size guide", "/size-chart"], ["Contact us", "/contact"]]],
  ["About", [["Our story", "/about"], ["Journal", "/blog"]]],
];
function Footer() {
  return (
    <footer className={`lx-grain relative bg-[var(--lx-dark)] ${ON_DARK}`}>
      <div className="st-wrap grid gap-12 py-16 md:grid-cols-[1.5fr_repeat(3,1fr)] md:py-24">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wordmark.src} alt="Pairo" className="mb-8 h-6 w-auto brightness-0 invert" />
          <h2 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] md:text-[30px]">New drops and offers, first.</h2>
          <p className="mb-6 mt-3 max-w-[380px] text-[15px] opacity-65">New styles, restocks and members-only sales. Unsubscribe any time.</p>
          <div className="lx-news"><Newsletter /></div>
        </div>
        {COLS.map(([h, links]) => (
          <div key={h}>
            <p className="mb-5 text-[11.5px] font-semibold uppercase tracking-[0.16em] opacity-60">{h}</p>
            <ul className="space-y-3 text-[15px]">
              {links.map(([l, href]) => <li key={href}><Link href={href} className="opacity-75 transition-opacity hover:opacity-100">{l}</Link></li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="st-wrap flex flex-col justify-between gap-3 border-t border-[var(--lx-on-dark)]/12 py-8 text-[13px] opacity-60 md:flex-row">
        <span>© {new Date().getFullYear()} Pairo Lifestyle. All rights reserved.</span>
        <span>Real leather, made to fit.</span>
      </div>
    </footer>
  );
}

/* -------------------------------------------------------------------------------------------- Page */
export default function LeatherHome({ menu, usps, categories, newIn, popular, reviews, stats, posts, craftImage }) {
  const cd = useSiteData()?._saleCountdown;
  const off = cd?.off ? String(cd.off).replace(/^-/, "") : null;
  const sale = cd && off ? { name: cd.headline || cd.saleName || "Sale", off, code: cd.code || null, endDate: cd.endDate, href: cd.ctaLink || "/shop" } : null;
  const messages = [
    sale && { text: `${sale.name}: ${sale.off} off everything${sale.code ? ` with code ${sale.code}` : ""}`, href: sale.href },
    ...usps.map((u) => ({ text: u.text })),
  ].filter(Boolean);

  return (
    <div className="st st--leather">
      <StoreHeader menu={menu} messages={messages} overHero framed />
      <Hero sale={sale} />
      <Promises items={usps} />
      <Categories items={categories} />
      <NewArrivals tabs={newIn} />
      <Craft image={craftImage} />
      <BestSellers products={popular || []} />
      <SaleLine sale={sale} />
      <Split />
      <Reviews reviews={reviews} stats={stats} />
      <Journal posts={posts} />
      <Footer />
    </div>
  );
}
