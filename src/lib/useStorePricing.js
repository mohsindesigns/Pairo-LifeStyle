"use client";

// Client access to the store pricing snapshot (src/lib/storefrontPricing.js), put in the site context by the root
// layout, plus a shared clock so a cached page stops showing a sale the moment its end date passes (and starts
// showing one when its start date comes) without a reload. One timer for the whole page, however many cards use it.
import { useMemo, useSyncExternalStore } from "react";
import { useOptionalSiteData } from "@/context/SiteContext";
import { getDisplayPricing, saleTone, DEFAULT_SALE_COLOR } from "@/lib/displayPricing";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const TICK_MS = 30 * 1000;
const listeners = new Set();
let current = Date.now();
let timer = null;

function subscribe(cb) {
  listeners.add(cb);
  if (!timer) {
    current = Date.now();
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => current;

/** { pricing, now }: pricing is null outside the storefront (e.g. the admin page-builder preview). */
export function useStorePricing() {
  const site = useOptionalSiteData();
  const pricing = site?._storePricing || null;
  const serverNow = pricing?.generatedAt ? Date.parse(pricing.generatedAt) : 0;
  // The server render and hydration use the time the snapshot was made; the browser's clock takes over after.
  const now = useSyncExternalStore(subscribe, getSnapshot, () => serverNow);
  return { pricing, now: now || serverNow };
}

/** The sale colour (the live automatic coupon's saleColor, else the default red), made readable on white. */
export function useSaleTone() {
  const site = useOptionalSiteData();
  const color = site?._storePricing?.autoDiscount?.saleColor || DEFAULT_SALE_COLOR;
  return useMemo(() => saleTone(color), [color]);
}

/** getDisplayPricing for one product / variant with the live snapshot. */
export function useDisplayPricing(item) {
  const { pricing, now } = useStorePricing();
  const currency = useStoreCurrency();
  return useMemo(() => getDisplayPricing(item, pricing, { now, currency }), [item, pricing, now, currency]);
}
