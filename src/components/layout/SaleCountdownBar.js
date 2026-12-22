"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";

// The countdown banner above the site menu. Its settings live on a coupon (Admin → Coupons → edit → "Countdown
// banner"); the root layout loads the live one into siteData._saleCountdown (src/lib/saleCountdown.js).
// Storefront revamp: every template draws one slim ink line in the page flow (sale name · offer · time left · link);
// the coupon's colours, "sticky" and template choice no longer change its look. The timer starts after mount so the
// server and browser render the same markup.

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

  // The revamped bar is one slim line in the page flow (never sticky), so it never pushes the header down.
  useEffect(() => {
    document.documentElement.style.removeProperty("--sale-bar-h");
  }, []);

  if (!applies || ended) return null;

  const left = now === null ? null : parts(end - now);
  const shortLeft = left ? `${left.d}d ${pad(left.h)}h ${pad(left.m)}m` : "";

  const close = () => (preview ? setPreviewClosed(true) : writeDismiss(dismissToken));
  const reopen = () => (preview ? setPreviewClosed(false) : writeDismiss(null));

  // Closed: a quiet tag in the corner brings it back (desktop only; on phones the shopper simply sees it next visit).
  if (closed) {
    return (
      <button
        type="button"
        onClick={reopen}
        className={`${preview ? "relative" : "fixed right-5 bottom-5 z-[60] hidden md:inline-flex"} items-center h-9 px-4 bg-ink text-paper font-[family-name:var(--font-ui)] text-[11px] font-medium uppercase tracking-[0.14em] hover:bg-saddle transition-colors`}
      >
        {cd.off} off{shortLeft && <> · <span className="tabular-nums normal-case tracking-normal">{shortLeft}</span></>}
      </button>
    );
  }

  const href = cd.ctaLink || "/shop";
  const ctaText = cd.ctaText || "Shop the sale";
  const saleName = cd.headline || cd.saleName || "Sale";
  const offer = cd.code ? <>{cd.off} off with code <strong className="font-medium text-sand">{cd.code}</strong></> : <>{cd.off} off everything</>;
  const timerLabel = `${cd.off} off ends in ${shortLeft}`;

  // One slim line for every template (split / ticker / minimal): the revamp keeps sales quiet.
  return (
    <div ref={barRef} className="relative z-[51] w-full bg-ink text-paper">
      <div className="pl-container flex h-9 items-center justify-center gap-3 font-[family-name:var(--font-ui)] text-[12px] tracking-[0.02em] pr-12">
        <p className="min-w-0 truncate">
          <span className="hidden sm:inline">{saleName}<span className="mx-2 text-paper/40">·</span></span>
          {offer}
          {left && (
            <>
              <span className="mx-2 text-paper/40">·</span>
              <span role="timer" aria-label={timerLabel} className="text-paper/75">
                <span className="hidden sm:inline">ends in </span>
                <span className="tabular-nums">{shortLeft}</span>
              </span>
            </>
          )}
        </p>
        <Link href={href} className="shrink-0 uppercase tracking-[0.14em] text-[11px] font-medium underline underline-offset-4 decoration-paper/40 hover:decoration-paper">
          <span className="hidden sm:inline">{ctaText}</span>
          <span className="sm:hidden">Shop</span>
        </Link>
      </div>
      {cd.dismissible && (
        <button
          type="button"
          onClick={close}
          aria-label="Close sale banner"
          className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center text-paper/70 hover:text-paper"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
