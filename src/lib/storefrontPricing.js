// The store pricing snapshot, server only: the live automatic coupon and automatic promotions, as public data, for the
// shared price display (src/lib/displayPricing.js). Read once per request by the root layout (into the site context,
// so every product card, the product page, the cart and the checkout use the same numbers without fetching) and by
// server code that states prices (product JSON-LD, the Google Merchant feed).
//
// Checkout (src/lib/cartDiscounts.js) takes automatic promotions off first, then the coupon line by line by the rules
// in src/lib/discountStacking.js: on a line a promotion discounted, only when the coupon's combineWithPromotions and
// the promotion's combineWithCoupons both allow it. The snapshot carries both flags, and the display decides per
// product: a promotion sure to discount it that doesn't combine hides the coupon there; one that only may (conditions,
// BOGO...) turns the coupon into a note ("... unless another offer on this item applies"); when both allow combining,
// the stacked price is shown.
// The dates of both are passed on, so the client also hides a sale that ended while a cached page was open.
import { cache } from "react";
import dbConnect from "@/lib/db";
import Promotion from "@/models/Promotion";
import { getActiveAutoDiscount, publicAutoDiscount } from "@/lib/autoDiscount";
import { offText, typedAmount } from "@/lib/displayPricing";
import { bogoBadge, normalizeBogoConfig } from "@/lib/bogo";
import { loadBogoNames } from "@/lib/bogoOffers";
import { normalizeCurrency, DEFAULT_CURRENCY } from "@/lib/money";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

const PRICE_ACTIONS = ["percentage_discount", "fixed_discount", "fixed_product_price"];

/** A promotion with no rule at all: ConditionEvaluator passes it for every cart. */
export function isUnconditional(conditions) {
  if (!conditions || typeof conditions !== "object") return true;
  const keys = Object.keys(conditions);
  if (keys.length === 0) return true;
  if (conditions.minCartValue) return false;
  if (conditions.field) return false;
  const rules = Array.isArray(conditions.rules) ? conditions.rules : [];
  return rules.length === 0 && (conditions.operator || "AND") !== "OR";
}

const strIds = (list) => (Array.isArray(list) ? list.map((x) => String(x)).filter(Boolean) : []);

// An amount in a badge: USD keeps the value as typed ("$25", "$24.5"); whole-number currencies read "Rs 7,000".
const badgeAmount = typedAmount;

function tierBadge(tiers = [], currency = DEFAULT_CURRENCY) {
  const t = [...tiers].filter((x) => x?.quantity > 0).sort((a, b) => a.quantity - b.quantity)[0];
  if (!t) return "Buy more, save more";
  if (t.priceType === "percentage") return `Buy ${t.quantity}+, save ${t.value}%`;
  if (t.priceType === "fixed_discount") return `Buy ${t.quantity}+, save ${badgeAmount(t.value, currency)}`;
  if (t.priceType === "per_unit") return `Buy ${t.quantity}+ for ${badgeAmount(t.value, currency)} each`;
  if (t.priceType === "total") return `${t.quantity} for ${badgeAmount(t.value, currency)}`;
  return "Buy more, save more";
}

/**
 * One automatic promotion, reduced to what the storefront needs. kind:
 *   "price"  a single per-product discount (percentage / fixed per item / fixed product price) the display may take
 *            off the price when it is `guaranteed`;
 *   "badge"  BOGO / quantity tier / bundle: a badge on the products it concerns, never a changed price;
 *   "note"   an order-level fixed amount or free shipping: a note, never a changed price.
 */
export function publicPromotion(p, names = null, currency = DEFAULT_CURRENCY) {
  const actions = Array.isArray(p.actions) ? p.actions : [];
  const a = actions[0] || {};
  const unconditional = isUnconditional(p.conditions);
  const target = a.target || "cart";
  const targetIds = strIds(a.targetIds);
  const base = {
    id: String(p._id),
    title: String(p.title || "Offer").slice(0, 60),
    priority: Number(p.priority) || 0,
    stackable: !!p.stackable,
    exclusive: !!p.exclusive,
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    unconditional,
    perCustomerLimit: p.usageLimits?.maxUsesPerCustomer ?? null,
    // Whether a coupon may also apply to the products it discounts (both sides must allow it).
    combineWithCoupons: !!p.combineWithCoupons,
    // Free shipping takes nothing off products, so it never stops a coupon.
    discountsLines: !(actions.length === 1 && a.type === "free_shipping"),
  };

  if (actions.length === 1 && PRICE_ACTIONS.includes(a.type)) {
    const targeted = ["product", "category", "collection"].includes(target);
    // A cart-wide fixed amount is order-level: a note, never spread over products.
    if (a.type === "fixed_discount" && !targeted) {
      return { ...base, kind: "note", badge: `${base.title}: ${offText("fixed", a.value, currency)} your order${unconditional ? "" : " on qualifying orders"}`, targets: [{ type: "all" }] };
    }
    if (a.type === "fixed_product_price" && target !== "product") return null; // the engine ignores it
    if (targeted && targetIds.length === 0) return null; // the engine discounts nothing
    const badge = a.type === "percentage_discount" ? `${Number(a.value)}% off` : a.type === "fixed_discount" ? `${badgeAmount(Number(a.value), currency)} off` : `now ${badgeAmount(Number(a.value), currency)}`;
    return {
      ...base,
      kind: "price",
      badge,
      action: { type: a.type, target, value: Number(a.value) || 0 },
      targets: targeted ? [{ type: target, ids: targetIds }] : [{ type: "all" }],
    };
  }

  if (actions.length === 1 && a.type === "bxgy") {
    // The badge is worded from the rule (src/lib/bogo.js): "Buy 2, get 1 free", "Buy 2 jackets, get a free Cap". It is
    // shown on the products of both pools (so the gift product says what it comes free with).
    const c = normalizeBogoConfig(a.bxgyConfig || {});
    const pool = (type, ids) => (type === "all" ? { type: "all" } : { type, ids: strIds(ids) });
    return { ...base, kind: "badge", badge: bogoBadge(c, names), targets: [pool(c.buyType, c.buyIds), pool(c.getType, c.getIds)] };
  }
  if (actions.length === 1 && a.type === "quantity_tier") {
    return { ...base, kind: "badge", badge: tierBadge(a.quantityTiers, currency), targets: [target === "cart" ? { type: "all" } : { type: target, ids: targetIds }] };
  }
  if (actions.length === 1 && a.type === "bundle") {
    const ids = strIds((a.bundleConfig?.products || []).map((x) => x.productId));
    return { ...base, kind: "badge", badge: "Bundle offer", targets: [{ type: "product", ids }] };
  }
  if (actions.length === 1 && a.type === "free_shipping") {
    return { ...base, kind: "note", badge: unconditional ? "Free shipping" : "Free shipping on qualifying orders", targets: [{ type: "all" }] };
  }
  // Several actions in one promotion: just say there is an offer, change no price.
  return { ...base, kind: "note", badge: base.title, targets: [{ type: "all" }] };
}

/**
 * A "price" promotion is guaranteed for a product it targets when it has no conditions and nothing can stop
 * ConflictResolver from applying it: it outranks every other live automatic promotion, or both are freely stackable.
 */
export function markGuaranteed(promos) {
  return promos.map((p) => {
    if (p.kind !== "price" || !p.unconditional) return { ...p, guaranteed: false };
    const blocked = promos.some((q) => q !== p && !(q.priority < p.priority || (p.stackable && q.stackable && !p.exclusive && !q.exclusive)));
    return { ...p, guaranteed: !blocked };
  });
}

/** Builds the snapshot from already-loaded documents (pure; used by getStorefrontPricing and the tests). */
export function buildStorefrontPricing({ autoDiscount = null, promotions = [], now = new Date(), names = null, currency = DEFAULT_CURRENCY } = {}) {
  const cur = normalizeCurrency(currency);
  const live = (promotions || []).filter((p) => {
    const max = p.usageLimits?.maxTotalUses;
    // At its total limit: checkout refuses it ("no longer available"), so the storefront doesn't advertise it.
    return !(max !== null && max !== undefined && (p.usageLimits?.currentTotalUses || 0) >= max);
  });
  const promos = markGuaranteed(live.map((p) => publicPromotion(p, names, cur)).filter(Boolean));

  // How the coupon combines with each promotion is decided per product by the display (getDisplayPricing).
  const ad = publicAutoDiscount(autoDiscount);

  return JSON.parse(JSON.stringify({ generatedAt: new Date(now).toISOString(), currency: cur, autoDiscount: ad, promotions: promos }));
}

/** The live snapshot, once per request (React cache). Never throws: no pricing extras is a safe fallback. */
export const getStorefrontPricing = cache(async () => {
  try {
    await dbConnect();
    const now = new Date();
    const [autoDiscount, promotions, currency] = await Promise.all([
      getActiveAutoDiscount(),
      Promotion.find({
        isAutomatic: true,
        adminStatus: "Active",
        $and: [
          { $or: [{ startDate: { $exists: false } }, { startDate: null }, { startDate: { $lte: now } }] },
          { $or: [{ endDate: { $exists: false } }, { endDate: null }, { endDate: { $gte: now } }] },
        ],
      })
        .select("title priority stackable exclusive combineWithCoupons startDate endDate conditions actions usageLimits")
        .maxTimeMS(4000)
        .lean(),
      getStoreCurrency(),
    ]);
    // Names for the BOGO badges ("Buy 2 jackets, get a free Cap"); without them the badge just says "items".
    const bogoConfigs = promotions.flatMap((p) => (p.actions || []).filter((a) => a.type === "bxgy").map((a) => normalizeBogoConfig(a.bxgyConfig || {})));
    const names = bogoConfigs.length ? await loadBogoNames(bogoConfigs).catch(() => null) : null;
    return buildStorefrontPricing({ autoDiscount, promotions, now, names, currency });
  } catch (err) {
    console.error("[storefrontPricing] lookup failed:", err.message);
    return null;
  }
});
