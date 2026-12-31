// Countdown banner, server only.
//
// A coupon can carry a countdown banner (Discount.countdown, set in Admin → Coupons → edit → "Countdown banner").
// The root layout asks for the live one and hands it to SaleCountdownBar, which draws it above the site menu and
// counts down to the coupon's end date. The bar is shown only while the coupon itself is live (active, not deleted,
// inside its dates, under its usage limit) and has an end date to count down to.
import Discount from "@/models/Discount";
import { currencySymbol, formatPrice, isWholeCurrency, DEFAULT_CURRENCY } from "@/lib/money";

export const COUNTDOWN_TEMPLATES = ["split", "ticker", "minimal"];
export const COUNTDOWN_PLACEMENTS = ["all", "home", "no-checkout"];

const HEX = /^#[0-9a-f]{6}$/i;

function cleanText(v, max) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

// Only on-site paths ("/shop") or http(s) URLs: never javascript: or other schemes in a link every page renders.
function cleanLink(v) {
  const s = String(v ?? "").trim().slice(0, 300);
  if (!s) return "";
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s;
  return null;
}

/**
 * Checks the admin form's countdown settings.
 * @returns {{ value: object } | { error: string }}
 */
export function normalizeCountdownInput(input) {
  const c = input && typeof input === "object" ? input : {};
  const ctaLink = cleanLink(c.ctaLink);
  if (ctaLink === null) return { error: "Countdown button link must start with / (a page on this site) or https://." };
  const barColor = String(c.barColor || "").trim();
  const accentColor = String(c.accentColor || "").trim();
  if ((barColor && !HEX.test(barColor)) || (accentColor && !HEX.test(accentColor))) {
    return { error: "Countdown colours must be hex colours like #2B1A12." };
  }
  const hours = Number(c.showWithinHours);
  return {
    value: {
      enabled: !!c.enabled,
      template: COUNTDOWN_TEMPLATES.includes(c.template) ? c.template : "split",
      headline: cleanText(c.headline, 80),
      ctaText: cleanText(c.ctaText, 30),
      ctaLink,
      placement: COUNTDOWN_PLACEMENTS.includes(c.placement) ? c.placement : "all",
      showWithinHours: Number.isFinite(hours) && hours > 0 ? Math.min(Math.round(hours), 24 * 90) : 0,
      sticky: c.sticky === undefined ? true : !!c.sticky,
      dismissible: c.dismissible === undefined ? true : !!c.dismissible,
      barColor,
      accentColor,
    },
  };
}

/** The coupon whose countdown banner should show now, or null. Newest-edited wins if several are switched on. */
export async function getActiveSaleCountdown(now = new Date(), currency = DEFAULT_CURRENCY) {
  const candidates = await Discount.find({
    "countdown.enabled": true,
    isActive: true,
    isDeleted: { $ne: true },
    endDate: { $gt: now },
    $or: [{ startDate: null }, { startDate: { $exists: false } }, { startDate: { $lte: now } }],
  })
    .select("code type value endDate startDate usageLimit usageCount autoApply autoApplyLabel countdown updatedAt")
    .sort({ updatedAt: -1 })
    .maxTimeMS(4000)
    .lean();

  const d = candidates.find((x) => {
    if (x.usageLimit && (x.usageCount || 0) >= x.usageLimit) return false;
    const hours = x.countdown?.showWithinHours || 0;
    return !hours || new Date(x.endDate).getTime() - now.getTime() <= hours * 3600 * 1000;
  });
  return d ? publicSaleCountdown(d, currency) : null;
}

/** What the storefront may see: no usage counts or other internals. */
export function publicSaleCountdown(d, currency = DEFAULT_CURRENCY) {
  const c = d.countdown || {};
  // A fixed amount in the store currency: "$20" (USD, as before) / "Rs 5,600".
  const fixedOff = isWholeCurrency(currency) ? formatPrice(d.value, currency) : `${currencySymbol(currency)}${Number(d.value).toFixed(0)}`;
  const off = d.type === "percentage" ? `${d.value}%` : fixedOff;
  const saleName = (d.autoApply && d.autoApplyLabel?.trim()) || "Sale";
  return {
    id: String(d._id),
    // Changes whenever the coupon is saved, so a shopper who closed an older version sees the new one.
    version: d.updatedAt ? new Date(d.updatedAt).getTime() : 0,
    off,
    saleName,
    // A code-based coupon has to tell shoppers the code; an automatic one needs none.
    code: d.autoApply ? null : d.code,
    endDate: new Date(d.endDate).toISOString(),
    startDate: d.startDate ? new Date(d.startDate).toISOString() : null,
    template: c.template || "split",
    headline: c.headline || "",
    ctaText: c.ctaText || "",
    ctaLink: c.ctaLink || "",
    placement: c.placement || "all",
    sticky: c.sticky !== false,
    dismissible: c.dismissible !== false,
    barColor: c.barColor || "",
    accentColor: c.accentColor || "",
  };
}
