"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";

// The countdown banner above the site menu. Its settings live on a coupon (Admin → Coupons → edit → "Countdown
// banner"); the root layout loads the live one into siteData._saleCountdown (src/lib/saleCountdown.js).
// Templates: "split" (gold offer block, sale progress, timer cards), "ticker" (moving text strip) and "minimal"
// (one line). The timer starts after mount so the server and browser render the same markup.

const DAY = 86400000;
const CREAM = "#FBF6EE";
const DISMISS_KEY = "pairo-sale-bar-closed";

/** Whether the banner belongs on this page (also used by the Navbar to drop its announcement strip). */
export function countdownAppliesTo(cd, pathname) {
  if (!cd) return false;
  const path = pathname || "/";
  if (cd.placement === "home") return path === "/";
  if (cd.placement === "no-checkout") return !/^\/(cart|checkout)(\/|$)/.test(path);
  return true;
}

function useNow() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

// The "closed" choice lasts until the page is reloaded: it is kept in memory only, so it holds while
// the shopper moves between pages (the layout stays mounted) and the bar is back on the next visit or
// refresh. Read through useSyncExternalStore so the server and first browser render agree.
let dismissed = null;
const dismissListeners = new Set();
function subscribeDismiss(cb) {
  dismissListeners.add(cb);
  return () => { dismissListeners.delete(cb); };
}
function readDismiss() {
  return dismissed;
}
function writeDismiss(value) {
  dismissed = value || null;
  dismissListeners.forEach((cb) => cb());
}
// Earlier versions remembered "closed" across visits; forget that so those shoppers see the bar again.
if (typeof window !== "undefined") {
  try { localStorage.removeItem(DISMISS_KEY); } catch { /* storage blocked */ }
}

const pad = (n) => String(n).padStart(2, "0");

function parts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

// `preview` (admin coupon editor): draw these settings instead of the live sale, never sticky or remembered as closed.
export default function SaleCountdownBar({ preview = null }) {
  const site = useSiteData();
  const cd = preview || site?._saleCountdown || null;
  const pathname = usePathname();
  const now = useNow();
  const [previewClosed, setPreviewClosed] = useState(false);
  const storedDismiss = useSyncExternalStore(subscribeDismiss, readDismiss, () => null);
  const barRef = useRef(null);

  const applies = preview ? !!cd : countdownAppliesTo(cd, pathname);
  const end = cd ? new Date(cd.endDate).getTime() : 0;
  const ended = now !== null && end - now <= 0;
  const dismissToken = cd ? `${cd.id}:${cd.version}` : "";
  const closed = preview ? previewClosed : !!cd?.dismissible && storedDismiss === dismissToken;

  const showBar = applies && !ended && !closed;

  // A sticky bar pushes the sticky site header down by its own height.
  useEffect(() => {
    const root = document.documentElement;
    const el = barRef.current;
    if (preview || !showBar || !cd?.sticky || !el) {
      root.style.removeProperty("--sale-bar-h");
      return undefined;
    }
    const set = () => root.style.setProperty("--sale-bar-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--sale-bar-h"); };
  }, [preview, showBar, cd?.sticky]);

  if (!applies || ended) return null;

  const left = now === null ? null : parts(end - now);
  const shortLeft = left ? `${left.d}d ${pad(left.h)}h ${pad(left.m)}m` : "";

  const close = () => (preview ? setPreviewClosed(true) : writeDismiss(dismissToken));
  const reopen = () => (preview ? setPreviewClosed(false) : writeDismiss(null));

  const bar = cd.barColor || "var(--primary, #2B1A12)";
  const accent = cd.accentColor || "#E9CFA3";

  if (closed) {
    return (
      <button
        type="button"
        onClick={reopen}
        className={`${preview ? "relative" : "fixed left-4 bottom-4 z-[60]"} rounded-full px-4 py-3 text-sm font-semibold shadow-[0_10px_30px_-10px_rgba(0,0,0,0.5)]`}
        style={{ background: bar, color: accent }}
      >
        {cd.off} off{shortLeft && <> · <span className="tabular-nums">{shortLeft}</span> left</>}
      </button>
    );
  }

  const href = cd.ctaLink || "/shop";
  const ctaText = cd.ctaText || "Shop the sale";
  const offLine = cd.code ? <>Use code <strong>{cd.code}</strong></> : "Everything, no code";
  const headline = cd.headline || (cd.template === "split" ? cd.saleName : `${cd.saleName}: ${cd.off} off everything`);

  const start = cd.startDate ? new Date(cd.startDate).getTime() : null;
  const totalDays = start ? Math.max(1, Math.ceil((end - start) / DAY)) : null;
  const dayNo = start && now !== null ? Math.min(totalDays, Math.max(1, Math.floor((now - start) / DAY) + 1)) : null;
  const progress = start && now !== null ? Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)) : null;

  const units = [["Days", left?.d], ["Hours", left?.h], ["Mins", left?.m], ["Secs", left?.s]];
  const closeBtn = cd.dismissible && (
    <button
      type="button"
      onClick={close}
      aria-label="Close sale banner"
      className="absolute right-1 top-1 md:top-1/2 md:-translate-y-1/2 w-10 h-10 flex items-center justify-center opacity-80 hover:opacity-100"
    >
      <X className="w-4 h-4" aria-hidden="true" />
    </button>
  );
  const wrapClass = `${cd.sticky && !preview ? "sticky top-0" : "relative"} z-[51] w-full`;
  const timerLabel = `${cd.off} off ends in ${shortLeft}`;

  if (cd.template === "ticker") {
    const words = [headline, cd.code ? `Use code ${cd.code}` : "No code needed", ctaText];
    const run = [...words, ...words, ...words, ...words];
    return (
      <div ref={barRef} className={wrapClass} style={{ background: bar, color: CREAM }}>
        <div className="flex flex-col md:flex-row md:h-11">
          <Link href={href} className="relative flex-1 min-w-0 overflow-hidden flex items-center h-9 md:h-full" aria-label={`${headline}. ${ctaText}`}>
            <span className="sale-ticker flex w-max" aria-hidden="true">
              {[...run, ...run].map((w, i) => (
                <span key={i} className="px-5 font-bold text-[12px] md:text-[14px] tracking-wide uppercase whitespace-nowrap" style={i % 3 === 0 ? { color: accent } : undefined}>
                  {w} <span className="opacity-60">·</span>
                </span>
              ))}
            </span>
          </Link>
          <div className="flex-none flex items-stretch h-9 md:h-full" style={{ background: accent, color: "#2B1A12" }}>
            <p role="timer" aria-label={timerLabel} className="flex-1 flex items-center justify-center gap-2 px-5 text-[13px] md:text-sm font-semibold">
              Ends in <strong className="tabular-nums text-[15px]">{left ? `${left.d}d ${pad(left.h)}h ${pad(left.m)}m ${pad(left.s)}s` : "--"}</strong>
            </p>
            {cd.dismissible && (
              <button type="button" onClick={close} aria-label="Close sale banner" className="w-10 flex items-center justify-center opacity-80 hover:opacity-100">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (cd.template === "minimal") {
    return (
      <div ref={barRef} className={wrapClass} style={{ background: accent, color: "#2B1A12" }}>
        <p className="px-12 py-2.5 text-center text-[13px] md:text-sm leading-snug">
          <strong>{headline}</strong>
          {cd.code && <> with code <strong>{cd.code}</strong></>}. Ends in{" "}
          <strong role="timer" aria-label={timerLabel} className="tabular-nums">{left ? `${shortLeft} ${pad(left.s)}s` : "--"}</strong>.{" "}
          <Link href={href} className="font-semibold underline underline-offset-2">{ctaText}</Link>
        </p>
        {closeBtn}
      </div>
    );
  }

  // "split" (default)
  return (
    <div ref={barRef} className={wrapClass} style={{ background: bar, color: CREAM }}>
      <div className="flex min-h-[72px] md:min-h-[84px]">
        <div className="flex-none w-[92px] md:w-auto md:min-w-[190px] flex flex-col justify-center px-3 md:px-6 py-2" style={{ background: accent, color: "#2B1A12" }}>
          <span className="font-extrabold leading-none tracking-tight text-[22px] md:text-[28px] xl:text-[32px] md:whitespace-nowrap">
            {cd.off}<span className="md:hidden"><br /></span><span className="hidden md:inline"> </span>OFF
          </span>
          <span className="hidden md:block mt-1.5 text-xs font-semibold whitespace-nowrap">{offLine}</span>
        </div>

        <div className="flex-1 min-w-0 flex flex-col md:flex-row md:items-center gap-1.5 md:gap-6 px-3 md:px-6 py-2 md:py-0 pr-10 md:pr-12">
          <div className="min-w-0 md:flex-1 flex flex-col gap-1.5 md:gap-2">
            <Link href={href} className="font-bold text-[12px] md:text-[17px] leading-tight truncate hover:underline">
              {headline}
              {dayNo && <span className="font-medium opacity-75 text-[12px] md:text-sm"> · Day {dayNo} of {totalDays}</span>}
              {cd.code && <span className="md:hidden font-medium"> · Code {cd.code}</span>}
            </Link>
            {progress !== null && (
              <div className="hidden md:block h-1 max-w-[300px] rounded-full" style={{ background: "rgba(251,246,238,.18)" }}>
                <div className="h-1 rounded-full" style={{ width: `${progress}%`, background: accent }} />
              </div>
            )}
          </div>

          <div role="timer" aria-label={timerLabel} className="flex gap-1.5 md:gap-2">
            {units.map(([u, n], i) => (
              <div
                key={u}
                className={`${i === 3 ? "hidden md:flex" : "flex"} flex-1 md:flex-none md:w-[58px] h-[38px] md:h-[60px] rounded-md md:rounded-lg flex-col items-center justify-center`}
                style={{ background: CREAM, color: "#2B1A12" }}
              >
                <span className="tabular-nums font-extrabold leading-none text-[16px] md:text-[24px]">{n === undefined ? "--" : pad(n)}</span>
                <span className="text-[10px] md:text-[11px] mt-0.5 md:mt-1 text-[#5A4636]">{u}</span>
              </div>
            ))}
          </div>

          <Link
            href={href}
            className="hidden lg:inline-flex flex-none items-center rounded-full px-5 py-2.5 text-sm font-semibold"
            style={{ background: accent, color: "#2B1A12" }}
          >
            {ctaText}
          </Link>
        </div>
      </div>
      {closeBtn}
    </div>
  );
}
