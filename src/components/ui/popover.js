"use client";

// Shared plumbing for the app's own dropdown popups (Select, ComboInput): where the popup is
// portalled, which look it takes, and how it is placed under (or above) its trigger.

import { useCallback, useEffect, useLayoutEffect } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The element the popup is portalled into: the trigger's dialog (so the dialog's outside-click
 *  handling, focus trap and top layer still treat it as inside), else <body>. */
export function portalHost(trigger) {
  if (typeof document === "undefined") return null;
  return trigger?.closest?.('dialog, [role="dialog"], [aria-modal="true"]') || document.body;
}

/** "wp" inside the admin dashboard (but not the storefront sections the page builder previews),
 *  "store" everywhere else. The store look borrows the trigger's palette and type. */
export function resolveLook(trigger, variant) {
  if (variant === "wp" || variant === "store") return { variant };
  const admin = trigger?.closest?.(".admin-dashboard-container");
  const preview = admin && trigger.closest(".admin-dashboard-container .fr");
  if (admin && !preview) return { variant: "wp" };
  if (!trigger || typeof window === "undefined") return { variant: "store" };
  const cs = window.getComputedStyle(trigger);
  const v = (name) => cs.getPropertyValue(name).trim();
  const radius = parseFloat(cs.borderTopLeftRadius) || 0;
  return {
    variant: "store",
    style: {
      "--ui-accent": v("--a-accent") || v("--fr-red") || "#ee3823",
      "--ui-ink": v("--a-ink") || v("--fr-ink") || v("--vt-ink") || "#0b1017",
      "--ui-line": v("--a-line") || v("--fr-line") || "#e3e4e8",
      "--ui-radius": `${Math.min(Math.max(radius, 10), 16)}px`,
      fontFamily: cs.fontFamily,
    },
  };
}

/** Keeps a fixed-position popup under its trigger (flipping above when there is no room), at least
 *  as wide as the trigger and inside the viewport. Repositions on scroll and resize; calls onLost
 *  when the trigger scrolls out of view. */
export function usePopoverPlacement(open, triggerRef, popRef, { maxHeight = 320, onLost } = {}) {
  const place = useCallback(() => {
    const t = triggerRef.current;
    const p = popRef.current;
    if (!t || !p) return;
    const r = t.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    if (r.bottom < 0 || r.top > vh || (r.width === 0 && r.height === 0)) {
      onLost?.();
      return;
    }
    const M = 8;
    const GAP = 4;
    p.style.minWidth = `${Math.min(r.width, vw - 2 * M)}px`;
    p.style.maxWidth = `${vw - 2 * M}px`;
    p.style.maxHeight = "none";
    const natural = Math.min(p.scrollHeight, maxHeight);
    const below = vh - r.bottom - GAP - M;
    const above = r.top - GAP - M;
    const up = below < natural && above > below;
    const room = Math.max(120, up ? above : below);
    p.style.maxHeight = `${Math.min(maxHeight, room)}px`;
    // When the list scrolls, end it on a whole option: a row sliced in half at the edge reads as
    // a broken popup rather than "scroll for more".
    const list = p.querySelector(".ui-pop__list");
    if (list && list.scrollHeight > list.clientHeight + 1) {
      const rows = list.querySelectorAll('[role="option"], .ui-pop__group');
      const visible = list.clientHeight;
      let lastBottom = 0;
      for (const row of rows) {
        const bottom = row.offsetTop + row.offsetHeight;
        if (bottom > visible) break;
        lastBottom = bottom;
      }
      const cut = visible - lastBottom;
      if (lastBottom > 0 && cut > 0) p.style.maxHeight = `${p.offsetHeight - cut}px`;
    }
    const h = p.offsetHeight;
    const w = p.offsetWidth;
    const top = up ? r.top - GAP - h : r.bottom + GAP;
    const left = Math.min(Math.max(r.left, M), Math.max(M, vw - M - w));
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
    p.dataset.side = up ? "top" : "bottom";
    // A transformed ancestor (e.g. a centred modal) turns "fixed" into "relative to it": correct by
    // the difference between where the popup landed and where it should be.
    const got = p.getBoundingClientRect();
    const dx = got.left - left;
    const dy = got.top - top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      p.style.left = `${left - dx}px`;
      p.style.top = `${top - dy}px`;
    }
  }, [triggerRef, popRef, maxHeight, onLost]);

  useIsoLayoutEffect(() => {
    if (!open) return undefined;
    place();
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (ro && triggerRef.current) ro.observe(triggerRef.current);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      ro?.disconnect();
    };
  }, [open, place, triggerRef]);

  return place;
}

/** Closes the popup on a pointer press outside both the trigger and the popup. */
export function useOutsidePress(open, refs, onOutside) {
  useEffect(() => {
    if (!open) return undefined;
    const handler = (e) => {
      const t = e.target;
      if (refs.some((r) => r.current && r.current.contains(t))) return;
      onOutside(e);
    };
    document.addEventListener("pointerdown", handler, true);
    return () => document.removeEventListener("pointerdown", handler, true);
  }, [open, refs, onOutside]);
}

export function isCoarsePointer() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

export function CheckIcon() {
  return (
    <svg className="ui-pop__check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
