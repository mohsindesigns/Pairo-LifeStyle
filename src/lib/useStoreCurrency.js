"use client";

// The store currency on the client, from the site config the root layout passes to SiteProvider
// (commerce.storeCurrency). Outside a SiteProvider (admin previews) it falls back to USD.
import { useCallback } from "react";
import { useOptionalSiteData } from "@/context/SiteContext";
import { normalizeCurrency, formatPrice, formatMoney, currencySymbol } from "@/lib/money";

export function useStoreCurrency() {
  const site = useOptionalSiteData();
  return normalizeCurrency(site?.commerce?.storeCurrency);
}

/** { currency, symbol, price(n) → "Rs 39,200", money(n) → "39,200" } for the store currency. */
export function useMoney() {
  const currency = useStoreCurrency();
  const price = useCallback((n) => formatPrice(n, currency), [currency]);
  const money = useCallback((n) => formatMoney(n, currency), [currency]);
  return { currency, symbol: currencySymbol(currency), price, money };
}
