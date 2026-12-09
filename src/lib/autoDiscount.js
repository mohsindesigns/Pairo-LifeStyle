// Site-wide automatic discount (a coupon with autoApply: true), server only.
//
// It is an ordinary coupon underneath: same code, same validation (dates, minimum spend, usage limits, per-customer
// limits...), same usage counting at checkout. The difference is that nobody has to type it: /api/coupons/validate
// returns it for every cart that has no code of its own, and computeAuthoritativeCheckout applies it when an order
// arrives without a code. The homepage "New Year sale" section reads it to show the live percentage and end date.
import Discount from "@/models/Discount";
import { validateLegacyDiscount, calculateEligibleSubtotal, applyDiscountCap } from "@/lib/couponValidator";
import { SALE_COLOR_RE, DEFAULT_SALE_COLOR } from "@/lib/displayPricing";

const DEFAULT_LABEL = "Site-wide sale";

/** The live automatic coupon (inside its dates, under its usage limit), the biggest one if several are switched on. */
export async function getActiveAutoDiscount({ session = null } = {}) {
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
  const usable = candidates.filter((d) => !d.usageLimit || (d.usageCount || 0) < d.usageLimit);
  // Percentages first (they scale with the cart), then the largest value, then the newest.
  usable.sort((a, b) =>
    (a.type === "percentage" ? 0 : 1) - (b.type === "percentage" ? 0 : 1) ||
    (b.value || 0) - (a.value || 0) ||
    new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
  );
  return usable[0] || null;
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
    firstOrderOnly: !!d.firstOrderOnly,
    userRegistrationRequired: !!d.userRegistrationRequired,
    newsletterSubscribedOnly: !!d.newsletterSubscribedOnly,
    customersOnly: !!(d.specificCustomers?.length || d.specificCustomerEmails?.length),
    perCustomerLimit: d.usagePerUserLimit ?? null,
    perDevice: !!d.oneRedemptionPerDevice,
    saleColor: SALE_COLOR_RE.test(String(d.saleColor || "")) ? d.saleColor : DEFAULT_SALE_COLOR,
  };
}

/** Text for the discount itself: "30% off" or "$20 off". */
export function autoDiscountHeadline(d) {
  if (!d) return "";
  return d.type === "percentage" ? `${d.value}% off` : `$${Number(d.value).toFixed(0)} off`;
}

/**
 * Checks the automatic coupon against one cart.
 * @returns {Promise<null | { discount, info, applied: true, amount } | { discount, info, applied: false, reason }>}
 */
export async function evaluateAutoDiscount({ cartSubtotal, items = [], userId = null, email = null, ip = null, session = null }) {
  const discount = await getActiveAutoDiscount({ session });
  if (!discount) return null;
  const info = publicAutoDiscount(discount);

  const validation = await validateLegacyDiscount(discount, { cartSubtotal, items, userId, email, ip });
  if (!validation.valid) return { discount, info, applied: false, reason: validation.error || "" };

  const eligibleSubtotal = await calculateEligibleSubtotal(discount, items);
  const raw = discount.type === "percentage" ? (eligibleSubtotal * discount.value) / 100 : discount.value;
  const amount = Math.round(applyDiscountCap(discount, Math.min(raw, eligibleSubtotal)) * 100) / 100;
  if (!(amount > 0)) return { discount, info, applied: false, reason: "No items in your cart qualify for this sale." };
  return { discount, info, applied: true, amount };
}
