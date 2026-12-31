// Money for display. The store currency is a site setting (SiteConfig.commerce.storeCurrency, default USD):
// pairolifestyle.com runs in USD, pairo.pk in PKR. Read it with useStoreCurrency() (client, src/lib/useStoreCurrency.js)
// or getStoreCurrency() (server, src/lib/storeCurrency-server.js); a saved order shows its own financials.currency.

export const DEFAULT_CURRENCY = "USD";

// Symbol written before the amount. Anything not listed shows its ISO code ("CHF 20").
const SYMBOLS = { USD: "$", EUR: "€", GBP: "£", CAD: "CA$", AUD: "A$", AED: "AED ", PKR: "Rs " };
// Currencies shown without decimals (prices there are whole numbers).
const WHOLE = new Set(["PKR"]);

/** Clean ISO code: "pkr" → "PKR"; anything unusable → USD. */
export function normalizeCurrency(code) {
  const c = String(code || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : DEFAULT_CURRENCY;
}

/** "$", "Rs ", "€"… (note: some symbols end in a space so "Rs 39,200" reads right). */
export function currencySymbol(currency = DEFAULT_CURRENCY) {
  const c = normalizeCurrency(currency);
  return SYMBOLS[c] ?? `${c} `;
}

/** True for currencies whose prices are whole numbers (PKR). */
export function isWholeCurrency(currency = DEFAULT_CURRENCY) {
  return WHOLE.has(normalizeCurrency(currency));
}

/**
 * The number only, no symbol: "199", "24.50", "39,200". USD keeps the old rule: whole amounts stay "199",
 * cents always show two digits. Whole-number currencies (PKR) round to 0 decimals.
 */
export function formatMoney(n, currency = DEFAULT_CURRENCY) {
  if (isWholeCurrency(currency)) {
    return Math.round(Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  }
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}

/** Symbol + number: "$199", "$24.50", "Rs 39,200". Negative amounts read "-$5" / "-Rs 1,400". */
export function formatPrice(n, currency = DEFAULT_CURRENCY) {
  const v = Number(n) || 0;
  const sign = v < 0 ? "-" : "";
  return `${sign}${currencySymbol(currency)}${formatMoney(Math.abs(v), currency)}`;
}

/** Always two decimals where the currency has them ("$24.00", "Rs 39,200"): for invoices, receipts, feeds. */
export function formatPriceFixed(n, currency = DEFAULT_CURRENCY) {
  const v = Number(n) || 0;
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  const num = isWholeCurrency(currency)
    ? Math.round(abs).toLocaleString("en-US", { maximumFractionDigits: 0 })
    : abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}${currencySymbol(currency)}${num}`;
}

/** Plain amount for machine-readable output (feeds, CSV): "139.99" or "39200". */
export function plainAmount(n, currency = DEFAULT_CURRENCY) {
  const v = Number(n) || 0;
  return isWholeCurrency(currency) ? String(Math.round(v)) : v.toFixed(2);
}
