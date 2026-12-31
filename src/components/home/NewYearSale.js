"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { typedAmount } from "@/lib/displayPricing";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

// Homepage "New Year Sale" section: a full-width wavy band in the theme colour (a lighter wave peeking out behind
// it, top and bottom), a centred heading, one line of text, a live countdown and one button.
// The "% off" and the countdown come from the live site-wide automatic coupon (resolved on the server into
// `liveDiscount`, see src/lib/page-data-resolver.js). Without one it falls back to the section's fallback figure,
// and with neither it renders nothing, so it never promises a discount shoppers won't get at checkout.

const HEADING_COLOR = "#E9CFA3"; // warm cream-gold, reads on the espresso band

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

// Two wave layers: a light one behind (offset) and the band colour in front.
function Waves({ flip = false }) {
  return (
    <div aria-hidden="true" className="relative w-full leading-[0]" style={flip ? { transform: "scaleY(-1)" } : undefined}>
      <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="block w-full h-[56px] sm:h-[80px] md:h-[110px]">
        <path
          d="M0,52 C160,10 300,0 430,30 C560,60 640,74 800,56 C960,38 1050,8 1200,18 C1320,26 1390,44 1440,40 L1440,120 L0,120 Z"
          className="fill-primary"
          style={{ opacity: 0.28 }}
        />
        <path
          d="M0,64 C120,44 240,30 380,46 C520,62 600,88 760,80 C920,72 1020,40 1170,38 C1300,36 1380,52 1440,58 L1440,120 L0,120 Z"
          className="fill-primary"
        />
      </svg>
    </div>
  );
}

export default function NewYearSale({
  eyebrow,
  heading,
  subheading,
  ctaText,
  ctaLink,
  showCountdown = "show",
  fallbackValue,
  fallbackEndDate,
  liveDiscount,
  headingLevel = "h2",
}) {
  const live = liveDiscount && liveDiscount.value > 0 ? liveDiscount : null;
  const value = live ? live.value : Number(fallbackValue) || 0;
  const isPercent = live ? live.type === "percentage" : true;
  const endDate = live ? live.endDate : fallbackEndDate || null;
  const countdown = useCountdown(showCountdown === "hide" ? null : endDate);
  const currency = useStoreCurrency();

  if (!value) return null;

  const H = headingLevel === "h1" ? "h1" : "h2";
  // A fixed amount in the store currency: "$20 Off" (USD, as before) / "Rs 5,600 Off".
  const off = isPercent ? `${value}% Off` : `${typedAmount(value, currency)} Off`;
  const label = (eyebrow || live?.label || "New Year Sale").trim();
  const title = heading || `${label}: ${off}`;
  const text = subheading || "Fresh leather for a fresh start. Your discount is applied automatically at checkout, no code needed.";

  return (
    <section className="w-full my-6 md:my-10" aria-label={`${label}, ${off}`}>
      <Waves />
      <div className="bg-primary text-white -my-px">
        <div className="container mx-auto px-6 py-10 md:py-14 flex flex-col items-center text-center">
          <H className="heading-font font-bold text-3xl sm:text-4xl md:text-5xl leading-tight tracking-tight" style={{ color: HEADING_COLOR }}>
            {title}
          </H>
          <p className="mt-3 md:mt-4 max-w-xl text-sm md:text-base text-white/85 leading-relaxed">{text}</p>

          {countdown && !countdown.done && (
            <div className="mt-7 md:mt-8 flex items-start justify-center gap-2 sm:gap-4" role="timer" aria-label="Time left in the sale">
              {[["Days", countdown.days], ["Hours", countdown.hours], ["Minutes", countdown.mins], ["Seconds", countdown.secs]].map(([unit, n], i) => (
                <div key={unit} className="flex items-start gap-2 sm:gap-4">
                  {i > 0 && <span className="text-2xl md:text-3xl font-bold text-white/70 leading-none pt-1.5 md:pt-2" aria-hidden="true">:</span>}
                  <div className="min-w-[52px] sm:min-w-[68px]">
                    <div className="text-3xl sm:text-4xl md:text-[44px] font-bold tabular-nums leading-none">{String(n).padStart(2, "0")}</div>
                    <div className="mt-2 text-[11px] sm:text-xs text-white/80">{unit}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Link
            href={ctaLink || "/shop"}
            className="mt-8 md:mt-10 inline-flex items-center justify-center rounded-full px-9 h-12 md:h-[52px] text-sm font-bold bg-[#FBF6EE] text-primary shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)] transition-transform duration-200 hover:-translate-y-0.5 hover:bg-white"
          >
            {ctaText || "Shop now"}
          </Link>
        </div>
      </div>
      <Waves flip />
    </section>
  );
}
