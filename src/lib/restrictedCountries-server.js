import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { DEFAULT_BLOCKED_COUNTRIES, RESTRICTED_COUNTRY_MESSAGE } from "@/lib/restrictedCountries";

// Server-only: the blocked-countries settings (Settings > Shipping > Blocked countries). Read fresh on every call, no
// cache: it is one small read, checkout is rare, and with several server instances a cache could disagree with the DB.

const normalizeCodes = (codes) =>
  [...new Set(codes.map((c) => String(c || "").trim().toUpperCase()).filter(Boolean))];

/** The settings as the admin screen edits them: `message` is "" when the default message applies. */
export async function readBlockedCountriesSettings() {
  await dbConnect();
  const config = await SiteConfig.findOne({ key: "main" })
    .select("commerce.blockedCountries commerce.blockedCountriesMessage")
    .lean();
  const saved = config?.commerce?.blockedCountries;
  return {
    // Never saved (undefined) = the built-in default list; a saved [] = nothing blocked.
    codes: normalizeCodes(Array.isArray(saved) ? saved : DEFAULT_BLOCKED_COUNTRIES),
    message: String(config?.commerce?.blockedCountriesMessage || "").trim(),
  };
}

/** What checkout enforces: `{ codes, message }`, the message being the one to show the shopper. */
export async function getBlockedCountries() {
  const { codes, message } = await readBlockedCountriesSettings();
  return { codes, message: message || RESTRICTED_COUNTRY_MESSAGE };
}
