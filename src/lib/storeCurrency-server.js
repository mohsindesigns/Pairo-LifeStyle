// The store currency on the server (emails, PDFs, feeds, checkout): SiteConfig.commerce.storeCurrency, default USD.
// Cached for a minute so every email or feed row does not hit the database.
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { normalizeCurrency, DEFAULT_CURRENCY } from "@/lib/money";

const TTL_MS = 60 * 1000;
const cache = globalThis.__pairoStoreCurrency || (globalThis.__pairoStoreCurrency = { value: null, at: 0 });

export async function getStoreCurrency() {
  if (cache.value && Date.now() - cache.at < TTL_MS) return cache.value;
  try {
    await dbConnect();
    const doc = await SiteConfig.findOne({ key: "main" }).select("commerce.storeCurrency").maxTimeMS(4000).lean();
    cache.value = normalizeCurrency(doc?.commerce?.storeCurrency);
  } catch (err) {
    console.error("[storeCurrency] could not read the store currency:", err.message);
    cache.value = cache.value || DEFAULT_CURRENCY;
  }
  cache.at = Date.now();
  return cache.value;
}

/** Forget the cached value (call after the setting is saved). */
export function clearStoreCurrencyCache() {
  cache.value = null;
  cache.at = 0;
}
