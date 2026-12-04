"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Sparkles } from "lucide-react";

// Homepage "New Year Sale" section. The discount and the countdown come from the live site-wide automatic coupon
// (resolved on the server into `liveDiscount`, see src/lib/page-data-resolver.js); without one it falls back to the
// section's own fallback figure, and with neither it renders nothing, so it never promises a discount that
// shoppers won't get at checkout.

const GOLD = "#D9B97E";

function saleYear(endDate) {
  const d = endDate ? new Date(endDate) : null;
  if (d && !Number.isNaN(d.getTime())) return d.getMonth() === 0 ? d.getFullYear() : d.getFullYear() + 1;
  const now = new Date();
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

function useCountdown(endDate) {
  const [left, setLeft] = useState(null); // null until mounted: no server/client mismatch
  useEffect(() => {
    const end = endDate ? new Date(endDate).getTime() : NaN;
    if (!Number.isFinite(end)) return undefined;
    const tick = () => setLeft(Math.max(0, end - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [endDate]);
  if (left === null) return null;
  const s = Math.floor(left / 1000);
  return { done: left <= 0, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), mins: Math.floor((s % 3600) / 60), secs: s % 60 };
}

function Seal({ year }) {
  const text = `NEW YEAR SALE  •  ${year}  •  NEW YEAR SALE  •  ${year}  •  `;
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full nys-spin" aria-hidden="true">
      <defs>
        <path id="nys-circle" d="M100,100 m-78,0 a78,78 0 1,1 156,0 a78,78 0 1,1 -156,0" />
      </defs>
      <circle cx="100" cy="100" r="99" fill="rgba(20,12,8,0.55)" stroke={GOLD} strokeOpacity="0.55" />
      <text fill={GOLD} style={{ fontSize: 13, letterSpacing: "0.32em", fontWeight: 700 }}>
        <textPath href="#nys-circle">{text}</textPath>
      </text>
    </svg>
  );
}

export default function NewYearSale({
  eyebrow,
  heading,
  subheading,
  image,
  ctaText,
  ctaLink,
  secondaryText,
  secondaryLink,
  showCountdown = "show",
  fallbackValue,
  fallbackEndDate,
  liveDiscount,
  headingLevel = "h2",
}) {
  const reduce = useReducedMotion();
  const live = liveDiscount && liveDiscount.value > 0 ? liveDiscount : null;
  const value = live ? live.value : Number(fallbackValue) || 0;
  const isPercent = live ? live.type === "percentage" : true;
  const endDate = live ? live.endDate : fallbackEndDate || null;
  const countdown = useCountdown(showCountdown === "hide" ? null : endDate);
  const year = saleYear(endDate);

  if (!value) return null;

  const H = headingLevel === "h1" ? "h1" : "h2";
  const big = isPercent ? `${value}%` : `$${value}`;
  const minSpend = live?.minPurchase > 0 ? ` on orders over $${Number(live.minPurchase).toFixed(0)}` : "";
  const reveal = (delay = 0) => (reduce ? {} : {
    initial: { opacity: 0, y: 24 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 0.35 },
    transition: { duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] },
  });

  return (
    <section className="container mx-auto px-2 sm:px-4 md:px-8 my-8 md:my-14" aria-label={`New Year Sale, ${big} off`}>
      <style>{`
        @keyframes nys-spin { to { transform: rotate(360deg); } }
        .nys-spin { animation: nys-spin 26s linear infinite; transform-origin: 50% 50%; }
        @keyframes nys-twinkle { 0%, 100% { opacity: .15; transform: scale(.7); } 50% { opacity: .9; transform: scale(1); } }
        .nys-star { animation: nys-twinkle 3.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .nys-spin, .nys-star { animation: none; } }
      `}</style>

      <div
        className="relative overflow-hidden rounded-[24px] md:rounded-[40px] bg-primary text-white isolate"
        style={{ backgroundImage: `radial-gradient(120% 90% at 85% 10%, rgba(217,185,126,0.28), transparent 55%), radial-gradient(90% 80% at 0% 100%, rgba(0,0,0,0.45), transparent 60%)` }}
      >
        {/* fine grain */}
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-[0.08] mix-blend-overlay pointer-events-none"
          style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")" }}
        />
        {/* twinkles */}
        {[[12, 18, 0], [38, 9, 1.2], [64, 22, 2.1], [88, 70, 0.6], [52, 86, 1.7], [8, 72, 2.6]].map(([x, y, d], i) => (
          <span key={i} aria-hidden="true" className="nys-star absolute w-1 h-1 rounded-full pointer-events-none" style={{ left: `${x}%`, top: `${y}%`, background: GOLD, boxShadow: `0 0 12px 2px ${GOLD}`, animationDelay: `${d}s` }} />
        ))}

        <div className="relative grid lg:grid-cols-12 gap-10 lg:gap-6 items-center px-6 sm:px-10 md:px-16 py-12 md:py-16 lg:py-20">
          {/* Copy */}
          <div className="lg:col-span-7 space-y-7 md:space-y-8">
            <motion.div {...reveal(0)} className="flex items-center gap-3">
              <span className="h-[1.5px] w-8" style={{ background: GOLD }} />
              <span className="text-[10px] md:text-xs font-bold tracking-[0.32em] uppercase" style={{ color: GOLD }}>
                {(eyebrow || live?.label || "New Year Sale").trim()} · {year}
              </span>
            </motion.div>

            <motion.div {...reveal(0.08)}>
              <H className="heading-font text-[34px] leading-[1.05] sm:text-5xl md:text-6xl font-bold tracking-tight max-w-[16ch]">
                {heading || "Ring in the new year in leather."}
              </H>
            </motion.div>

            <motion.div {...reveal(0.16)} className="flex items-end gap-4 md:gap-6">
              <span
                className="heading-font font-bold leading-[0.8] tracking-[-0.04em] text-[96px] sm:text-[132px] md:text-[168px]"
                style={{ backgroundImage: `linear-gradient(180deg, #FFF6E6 0%, ${GOLD} 70%, #A9874F 100%)`, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}
              >
                {big}
              </span>
              <span className="pb-3 md:pb-5 space-y-1">
                <span className="block text-2xl md:text-4xl font-bold uppercase tracking-[0.12em]">Off</span>
                <span className="block text-[10px] md:text-xs font-bold uppercase tracking-[0.24em] text-white/60">Site-wide{minSpend}</span>
              </span>
            </motion.div>

            <motion.p {...reveal(0.22)} className="text-white/80 text-sm md:text-base lg:text-lg max-w-lg leading-relaxed">
              {subheading || "Handcrafted leather and shearling for the year ahead. Your discount is applied automatically at checkout. No code needed."}
            </motion.p>

            {countdown && !countdown.done && (
              <motion.div {...reveal(0.28)} className="flex items-stretch gap-2 sm:gap-3" role="timer" aria-label="Time left in the sale">
                {[["Days", countdown.days], ["Hours", countdown.hours], ["Mins", countdown.mins], ["Secs", countdown.secs]].map(([label, n]) => (
                  <div key={label} className="min-w-[62px] sm:min-w-[76px] rounded-2xl border border-white/15 bg-white/[0.06] backdrop-blur-sm px-3 py-2.5 text-center">
                    <div className="text-2xl sm:text-3xl font-bold tabular-nums leading-none">{String(n).padStart(2, "0")}</div>
                    <div className="mt-1.5 text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.22em] text-white/55">{label}</div>
                  </div>
                ))}
              </motion.div>
            )}

            <motion.div {...reveal(0.34)} className="flex flex-wrap items-center gap-x-6 gap-y-4 pt-1">
              <Link
                href={ctaLink || "/shop"}
                className="group inline-flex items-center gap-3 rounded-full px-7 md:px-8 h-12 md:h-14 font-bold uppercase tracking-[0.18em] text-[11px] md:text-xs text-[#1c130d] transition-transform duration-300 hover:-translate-y-0.5"
                style={{ background: `linear-gradient(180deg, #FFF3DC, ${GOLD})`, boxShadow: "0 18px 40px -18px rgba(217,185,126,.8)" }}
              >
                {ctaText || "Shop the sale"}
                <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              {(secondaryText || !ctaLink) && (
                <Link href={secondaryLink || "/collections/new-arrival"} className="inline-flex items-center gap-2 text-[11px] md:text-xs font-bold uppercase tracking-[0.2em] text-white/80 hover:text-white border-b border-white/30 hover:border-white pb-1 transition-colors">
                  {secondaryText || "New arrivals"}
                </Link>
              )}
            </motion.div>

            <motion.p {...reveal(0.4)} className="flex items-center gap-2 text-[11px] text-white/55">
              <Sparkles className="w-3.5 h-3.5" style={{ color: GOLD }} aria-hidden="true" />
              Applied automatically in your bag and at checkout.
            </motion.p>
          </div>

          {/* Visual */}
          <motion.div {...reveal(0.12)} className="lg:col-span-5 relative mx-auto w-full max-w-[420px]">
            {image ? (
              <div className="relative aspect-[4/5] rounded-t-full rounded-b-[32px] overflow-hidden p-[1.5px]" style={{ background: `linear-gradient(180deg, ${GOLD}, rgba(217,185,126,0.15))` }}>
                <div className="relative w-full h-full rounded-t-full rounded-b-[31px] overflow-hidden bg-black/30">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" decoding="async" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                </div>
              </div>
            ) : (
              <div className="relative aspect-[4/5] flex items-center justify-center select-none" aria-hidden="true">
                <span className="heading-font font-bold leading-none text-[150px] md:text-[190px] tracking-[-0.05em]" style={{ WebkitTextStroke: `1.5px ${GOLD}`, color: "transparent", opacity: 0.9 }}>
                  {String(year).slice(0, 2)}
                  <br />
                  {String(year).slice(2)}
                </span>
              </div>
            )}
            <div className="absolute -left-4 sm:-left-8 bottom-6 sm:bottom-10 w-28 h-28 sm:w-36 sm:h-36">
              <Seal year={year} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="heading-font text-2xl sm:text-3xl font-bold leading-none" style={{ color: GOLD }}>−{big}</span>
                <span className="mt-1 text-[8px] sm:text-[9px] font-bold uppercase tracking-[0.25em] text-white/70">No code</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
