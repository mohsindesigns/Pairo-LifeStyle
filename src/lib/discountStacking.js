// How promotions and a coupon combine on one cart: the ONE rule used by the cart price check (/api/coupons/validate),
// checkout pricing (src/lib/checkoutPricing.js, which the card PaymentIntent and order creation both go through) and the
// storefront price display (src/lib/displayPricing.js). Pure and client-safe: no DB, no Node APIs.
//
// "Promotions" are the promotion engine's offers (src/lib/promotionEngine, automatic or with a code). "The coupon" is
// at most one Discount: the code the shopper typed, or else the site-wide automatic coupon (Discount.autoApply).
//
// The rules, per cart line:
//   1. Promotions are taken off first. Each applied promotion's amount is split over the lines it discounted
//      (ActionExecutor's lineDiscounts); a line can never lose more than its own total.
//   2. A line that received any promotion discount is "promoted" (a BOGO line counts as a whole, even when only one of
//      its units was free). The coupon may only touch a promoted line when the coupon allows it
//      (Discount.combineWithPromotions) AND every promotion on that line allows it (Promotion.combineWithCoupons).
//      Otherwise the coupon skips that line but still applies to the cart's other eligible lines.
//   3. The coupon's own rules still decide which lines it covers: specific products / categories, and "don't apply to
//      items already on sale" (price below the regular price).
//   4. The coupon works on what is left after promotions: a percentage coupon takes its percentage of each covered
//      line's remaining amount; a fixed-amount coupon comes off the covered lines' remaining total (never more).
//      Then the coupon's cap (maxDiscountAmount) applies, and the amount is rounded to cents.
//   5. Minimum spend is measured AFTER promotions, i.e. on what the shopper actually pays for the goods
//      (subtotal minus promotion discounts, before the coupon, shipping and the affiliate discount).
//      Minimum quantity counts every unit in the cart.

import { formatPriceFixed, normalizeCurrency } from "./money.js";

/** Cents rounding, the same as the server's Math.round(x * 100) / 100. */
export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Splits an amount over lines in proportion to their weights, in whole cents, so the parts add up to exactly the
 * amount (largest remainder). Returns an array of amounts aligned with `weights`.
 */
export function allocateCents(amount, weights) {
  const totalCents = Math.round((Number(amount) || 0) * 100);
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (!(sum > 0) || totalCents <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => ((w > 0 ? w : 0) / sum) * totalCents);
  const base = exact.map(Math.floor);
  let left = totalCents - base.reduce((s, c) => s + c, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++) {
    const i = order[k][1];
    if (weights[i] > 0) { base[i] += 1; left -= 1; }
  }
  return base.map((c) => c / 100);
}

const strIds = (list) => (Array.isArray(list) ? list.map((x) => String(x?._id ?? x)).filter(Boolean) : []);

/**
 * The coupon rules this module needs, from a Discount document or from the public coupon shape
 * (src/lib/autoDiscount.js publicAutoDiscount).
 */
export function toCouponRules(d) {
  if (!d) return null;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    type: d.type === "fixed" ? "fixed" : "percentage",
    value: num(d.value),
    minPurchase: num(d.minPurchase),
    minQuantity: num(d.minQuantity),
    maxDiscountAmount: d.maxDiscountAmount === null || d.maxDiscountAmount === undefined || d.maxDiscountAmount === "" ? null : num(d.maxDiscountAmount),
    productIds: d.productIds ? strIds(d.productIds) : strIds(d.specificProducts),
    categoryIds: d.categoryIds ? strIds(d.categoryIds) : strIds(d.specificCategories),
    excludeSaleItems: !!d.excludeSaleItems,
    combineWithPromotions: !!d.combineWithPromotions,
  };
}

/** The coupon's cap ("20% off, up to $50"), as couponValidator.applyDiscountCap. */
export function applyCouponCap(rules, amount) {
  if (rules?.maxDiscountAmount !== null && rules?.maxDiscountAmount !== undefined && rules.maxDiscountAmount >= 0) {
    return Math.min(amount, rules.maxDiscountAmount);
  }
  return amount;
}

/**
 * Whether the coupon covers a line by its own rules (products, categories, sale items), promotions aside.
 * line: { price, compareAtPrice, productIds: [ids], categoryIds: [ids] }
 */
export function couponCoversLine(rules, line) {
  if (!rules || !line) return false;
  const productIds = strIds(line.productIds);
  const categoryIds = strIds(line.categoryIds);
  if (rules.productIds?.length && !productIds.some((id) => rules.productIds.includes(id))) return false;
  if (rules.categoryIds?.length && !categoryIds.some((id) => rules.categoryIds.includes(id))) return false;
  if (rules.excludeSaleItems) {
    const price = Number(line.price) || 0;
    const raw = line.compareAtPrice;
    const compare = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    if (compare !== null && Number.isFinite(compare) && compare > price) return false;
  }
  return true;
}

/** May the coupon touch a line that these promotions discounted? Both sides must allow it. */
export function canStackOnLine(rules, linePromotions) {
  if (!linePromotions.length) return true;
  return !!rules?.combineWithPromotions && linePromotions.every((p) => !!p.combineWithCoupons);
}

/**
 * Combines applied promotions and one coupon over a cart.
 *
 * @param lines       [{ price, quantity, compareAtPrice, productIds, categoryIds }]
 * @param promotions  [{ id, title, discountAmount, lineDiscounts: number[] aligned with lines, combineWithCoupons }]
 *                    (promotions whose lineDiscounts are missing are spread over all lines by value)
 * @param coupon      coupon rules (toCouponRules) or null
 * @returns {{
 *   subtotal, promotionTotal, afterPromotions, couponAmount, discountTotal,
 *   promotions: [{ id, discountAmount, lineDiscounts }],   // amounts after the per-line limit
 *   lines: [{ total, promotionDiscount, couponDiscount, promotionIds, promoted, couponCovers, couponBlocked, couponBase }],
 *   coupon: null | { applied, amount, eligibleBase, reason }   // reason: min_purchase | min_quantity | not_combinable | no_eligible_items | zero
 * }}
 */
export function stackDiscounts({ lines = [], promotions = [], coupon = null } = {}) {
  const totals = lines.map((l) => round2((Number(l.price) || 0) * (Number(l.quantity) || 0)));
  const subtotal = round2(totals.reduce((s, t) => s + t, 0));
  const left = [...totals];
  const out = lines.map((l, i) => ({
    total: totals[i], promotionDiscount: 0, couponDiscount: 0, promotionIds: [], promoted: false,
    couponCovers: false, couponBlocked: false, couponBase: 0,
  }));

  // 1. Promotions, in the order the engine applied them, each line capped at what is left of it.
  const appliedPromotions = promotions.map((p) => {
    let parts = Array.isArray(p.lineDiscounts) && p.lineDiscounts.length === lines.length
      ? p.lineDiscounts.map((x) => round2(x))
      : allocateCents(p.discountAmount, totals);
    parts = parts.map((x, i) => {
      const take = round2(Math.max(0, Math.min(x, left[i])));
      left[i] = round2(left[i] - take);
      if (take > 0) {
        out[i].promotionDiscount = round2(out[i].promotionDiscount + take);
        out[i].promotionIds.push(String(p.id));
        out[i].promoted = true;
      }
      return take;
    });
    return { id: String(p.id), discountAmount: round2(parts.reduce((s, x) => s + x, 0)), lineDiscounts: parts };
  });
  const promotionTotal = round2(appliedPromotions.reduce((s, p) => s + p.discountAmount, 0));
  const afterPromotions = round2(subtotal - promotionTotal);

  // 2. The coupon on what is left.
  let couponResult = null;
  if (coupon) {
    const quantity = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    const byId = new Map(promotions.map((p) => [String(p.id), p]));
    let blockedAny = false;
    lines.forEach((l, i) => {
      out[i].couponCovers = couponCoversLine(coupon, l);
      if (!out[i].couponCovers) return;
      const onLine = out[i].promotionIds.map((id) => byId.get(id)).filter(Boolean);
      out[i].couponBlocked = !canStackOnLine(coupon, onLine);
      if (out[i].couponBlocked) blockedAny = true;
      else out[i].couponBase = left[i];
    });
    const eligibleBase = round2(out.reduce((s, r) => s + r.couponBase, 0));

    let reason = null;
    if (afterPromotions < (coupon.minPurchase || 0)) reason = "min_purchase";
    else if ((coupon.minQuantity || 0) > 0 && quantity < coupon.minQuantity) reason = "min_quantity";
    else if (!(eligibleBase > 0)) reason = blockedAny ? "not_combinable" : "no_eligible_items";

    let amount = 0;
    if (!reason) {
      const raw = coupon.type === "percentage" ? (eligibleBase * coupon.value) / 100 : coupon.value;
      amount = round2(applyCouponCap(coupon, Math.max(0, Math.min(raw, eligibleBase))));
      if (!(amount > 0)) reason = "zero";
    }
    if (reason) {
      amount = 0;
    } else {
      allocateCents(amount, out.map((r) => r.couponBase)).forEach((c, i) => { out[i].couponDiscount = c; });
    }
    couponResult = { applied: !reason, amount, eligibleBase, reason };
  }

  const couponAmount = couponResult?.amount || 0;
  return {
    subtotal,
    promotionTotal,
    afterPromotions,
    couponAmount,
    discountTotal: round2(promotionTotal + couponAmount),
    promotions: appliedPromotions,
    lines: out,
    coupon: couponResult,
  };
}

// ---------------------------------------------------------------- shopper-facing messages

const q = (s) => `‘${String(s || "").trim()}’`;

/** Why an offer was left out of this order, in the shopper's words. reason: limit_reached | already_used | device_used | unavailable */
export function skippedOfferMessage(title, reason) {
  if (reason === "already_used") return `You’ve already used ${q(title)} — it’s not applied to this order.`;
  if (reason === "device_used") return `${q(title)} has already been used on this device — it’s not applied to this order.`;
  if (reason === "unavailable") return `${q(title)} is no longer available, so it isn’t applied to this order.`;
  return `${q(title)} has reached its usage limit and isn’t applied to this order.`;
}

/** A coupon code the shopper entered that can't be used any more (limit reached since it was applied). */
export function codeUnavailableMessage(code) {
  return `The code ${String(code || "").trim()} is no longer available, so it isn\u2019t applied to this order.`;
}

/** A minimum spend in a shopper message: "$50.00" (USD, as before) or "Rs 14,000". `currency` = the store currency. */
export function minPurchaseText(amount, currency = "USD") {
  return normalizeCurrency(currency) === "USD" ? `$${Number(amount || 0).toFixed(2)}` : formatPriceFixed(Number(amount || 0), currency);
}

/** Why the coupon doesn't apply to this cart (the cart-content reasons above). `currency`: the store currency. */
export function couponReasonMessage(reason, rules, currency = "USD") {
  if (reason === "not_combinable") return "It can’t be combined with the promotions already applied to the items in your cart.";
  if (reason === "min_purchase") return `Minimum purchase of ${minPurchaseText(rules?.minPurchase, currency)} (after other discounts) is required.`;
  if (reason === "min_quantity") return `A minimum of ${rules?.minQuantity} item(s) is required.`;
  return "No items in your cart qualify for it.";
}
