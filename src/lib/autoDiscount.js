// Site-wide automatic discount (a coupon with autoApply: true), server only.
//
// It is an ordinary coupon underneath: same code, same validation (dates, minimum spend, usage limits, per-customer
// limits...), same usage counting at checkout. The difference is that nobody has to type it: every cart with no coupon
// code of its own gets it, through src/lib/cartDiscounts.js (used by /api/coupons/validate and checkout), which also
// decides how it combines with promotions (src/lib/discountStacking.js). The homepage "New Year sale" section reads it
// to show the live percentage and end date.
import Discount from "@/models/Discount";
import { validateLegacyDiscount, buildStackingLines } from "@/lib/couponValidator";
import { stackDiscounts, toCouponRules, couponReasonMessage } from "@/lib/discountStacking";
import { SALE_COLOR_RE, DEFAULT_SALE_COLOR } from "@/lib/displayPricing";
import { formatPrice, normalizeCurrency } from "@/lib/money";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

const DEFAULT_LABEL = "Site-wide sale";

/**
 * The live automatic coupon (inside its dates, under its usage limit), the biggest one if several are switched on.
 * includeUsedUp: also consider one at its total usage limit (when it is the only one), so checkout can tell the shopper
 * it isn't applied any more instead of the sale silently vanishing.
 */
export async function getActiveAutoDiscount({ session = null, includeUsedUp = false } = {}) {
  const now = new Date();
  let query = Discount.find({
    autoApply: true,
    isActive: true,
    isDeleted: { $ne: true },
    $and: [
      { $or: [{ startDate: null }, { startDate: { $exists: false } }, { startDate: { $lte: now } }] },
      { $or: [{ endDate: null }, { endDate: { $exists: false } }, { endDate: { $gte: now } }] },
    ],
  });
  if (session) query = query.session(session);
  const candidates = await query.lean();
  // Percentages first (they scale with the cart), then the largest value, then the newest.
  const rank = (list) => [...list].sort((a, b) =>
    (a.type === "percentage" ? 0 : 1) - (b.type === "percentage" ? 0 : 1) ||
    (b.value || 0) - (a.value || 0) ||
    new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );
  const usable = candidates.filter((d) => !d.usageLimit || (d.usageCount || 0) < d.usageLimit);
  if (usable.length || !includeUsedUp) return rank(usable)[0] || null;
  return rank(candidates)[0] || null;
}

/**
 * What the storefront may show about it: no usage counts, customer lists or other internals. Carries what the shared
 * price display (src/lib/displayPricing.js) needs to tell, per product, whether checkout will take the sale off: the
 * eligible product/category ids, excludeSaleItems, and which shopper/cart conditions apply (as flags only).
 */
export function publicAutoDiscount(d) {
  if (!d) return null;
  const ids = (list) => (Array.isArray(list) ? list.map((x) => String(x)).filter(Boolean) : []);
  return {
    code: d.code,
    label: d.autoApplyLabel?.trim() || DEFAULT_LABEL,
    type: d.type,
    value: d.value,
    minPurchase: d.minPurchase || 0,
    minQuantity: d.minQuantity || 0,
    maxDiscountAmount: d.maxDiscountAmount ?? null,
    startDate: d.startDate || null,
    endDate: d.endDate || null,
    restricted: !!(d.specificProducts?.length || d.specificCategories?.length),
    productIds: ids(d.specificProducts),
    categoryIds: ids(d.specificCategories),
    excludeSaleItems: !!d.excludeSaleItems,
    // Whether it may also apply to items that already got a promotion (src/lib/discountStacking.js). Flag only.
    combineWithPromotions: !!d.combineWithPromotions,
    firstOrderOnly: !!d.firstOrderOnly,
    userRegistrationRequired: !!d.userRegistrationRequired,
    newsletterSubscribedOnly: !!d.newsletterSubscribedOnly,
    customersOnly: !!(d.specificCustomers?.length || d.specificCustomerEmails?.length),
    perCustomerLimit: d.usagePerUserLimit ?? null,
    perDevice: !!d.oneRedemptionPerDevice,
    saleColor: SALE_COLOR_RE.test(String(d.saleColor || "")) ? d.saleColor : DEFAULT_SALE_COLOR,
  };
}

/** Text for the discount itself: "30% off" or "$20 off" ("Rs 5,600 off" in a PKR store). */
export function autoDiscountHeadline(d, currency = "USD") {
  if (!d) return "";
  if (d.type === "percentage") return `${d.value}% off`;
  return normalizeCurrency(currency) === "USD" ? `$${Number(d.value).toFixed(0)} off` : `${formatPrice(Math.round(Number(d.value) || 0), currency)} off`;
}

/**
 * Checks the automatic coupon alone against one cart (no promotions): the stacking rules with nothing to stack on.
 * Carts are priced with promotions through src/lib/cartDiscounts.js; this is the coupon-only view.
 * @returns {Promise<null | { discount, info, applied: true, amount } | { discount, info, applied: false, reason }>}
 */
export async function evaluateAutoDiscount({ cartSubtotal, items = [], userId = null, email = null, ip = null, session = null }) {
  const discount = await getActiveAutoDiscount({ session });
  if (!discount) return null;
  const info = publicAutoDiscount(discount);

  const validation = await validateLegacyDiscount(discount, { cartSubtotal, items, userId, email, ip });
  if (!validation.valid) return { discount, info, applied: false, reason: validation.error || "" };

  const rules = toCouponRules(discount);
  const stack = stackDiscounts({ lines: await buildStackingLines(items), promotions: [], coupon: rules });
  if (!stack.coupon?.applied) return { discount, info, applied: false, reason: couponReasonMessage(stack.coupon?.reason, rules, await getStoreCurrency()) };
  return { discount, info, applied: true, amount: stack.coupon.amount };
}
