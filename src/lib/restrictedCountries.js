import { countryName } from "@/lib/countries";

// Countries the store refuses orders from. The list is edited in Settings > Shipping > Blocked countries
// (SiteConfig.commerce.blockedCountries): the server reads it with getBlockedCountries() in restrictedCountries-server.js
// and the checkout page loads it from /api/shipping/blocked-countries. This file stays pure and client-safe so the
// checkout page (immediate, friendly feedback) and the server (card payment step and order creation, so the restriction
// can't be bypassed by skipping the UI) run the very same check.

// Applies until an admin first saves the list (the field is undefined until then). A saved empty list blocks nothing.
export const DEFAULT_BLOCKED_COUNTRIES = ["IL"];

// Shown to the shopper when the admin left the message empty.
export const RESTRICTED_COUNTRY_MESSAGE =
  "We're sorry — we do not currently ship to or process orders for this country. If you believe this is a mistake, please contact our support team.";

/**
 * True when the address's country is one of `blockedCodes` (ISO 3166-1 alpha-2 codes). The ISO code is checked first;
 * the name is the fallback for payloads without a code, compared case-insensitively with the blocked country's name in
 * src/lib/countries.js (a name field holding the code itself, e.g. "IL", counts too: the shipping zone matcher reads it
 * that way). No list, or an empty one, blocks nothing: callers always pass the list they loaded.
 */
export function isRestrictedCountry(country, countryCode, blockedCodes) {
  if (!Array.isArray(blockedCodes) || blockedCodes.length === 0) return false;
  const blocked = new Set(blockedCodes.map((c) => String(c || "").trim().toUpperCase()).filter(Boolean));
  const code = String(countryCode || "").trim().toUpperCase();
  if (code && blocked.has(code)) return true;
  const name = String(country || "").trim().toLowerCase();
  if (!name) return false;
  if (blocked.has(name.toUpperCase())) return true;
  for (const c of blocked) {
    if (countryName(c).toLowerCase() === name) return true;
  }
  return false;
}
