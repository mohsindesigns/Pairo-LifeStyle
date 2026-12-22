"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { siteHref } from "./homeUtils";

// Homepage sale band (new_year_sale): a calm ink band with an eyebrow, a serif headline, one line of text, a live
// countdown and one button. The "% off" and the countdown come from the live site-wide automatic coupon (resolved on
// the server into `liveDiscount`, see src/lib/page-data-resolver.js). Without one it falls back to the section's
// fallback figure, and with neither it renders nothing, so it never promises a discount shoppers won't get at checkout.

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

  if (!value) return null;

  const H = headingLevel === "h1" ? "h1" : "h2";
  const off = isPercent ? `${value}% off` : `$${value} off`;
  const label = (eyebrow || live?.label || "New Year Sale").trim();
  const title = heading || `${off} every jacket`;
  const text = subheading || "Applied automatically at checkout, no code needed.";

  return (
    <section className="bg-ink text-paper" aria-label={`${label}, ${off}`}>
      <div className="pl-container pl-section flex flex-col items-center text-center">
        <p className="pl-eyebrow text-paper/70">{label}</p>
        <H className="pl-display-l text-paper mt-5 max-w-[18ch]">{title}</H>
        <p className="pl-body text-paper/75 mt-5 max-w-[52ch]">{text}</p>

        {countdown && !countdown.done && (
          <div className="mt-10 grid grid-cols-4 border-y border-white/15" role="timer" aria-label="Time left in the sale">
            {[["Days", countdown.days], ["Hours", countdown.hours], ["Minutes", countdown.mins], ["Seconds", countdown.secs]].map(([unit, n], i) => (
              <div key={unit} className={`px-4 py-5 sm:px-8 ${i > 0 ? "border-l border-white/15" : ""}`}>
                <div className="font-[family-name:var(--font-display)] text-[34px] sm:text-[44px] leading-none tabular-nums">{String(n).padStart(2, "0")}</div>
                <div className="mt-2 font-[family-name:var(--font-ui)] text-[11px] uppercase tracking-[0.14em] text-paper/60">{unit}</div>
              </div>
            ))}
          </div>
        )}

        <Link href={siteHref(ctaLink)} className="pl-btn pl-btn-light mt-10">
          {ctaText || "Shop the sale"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
