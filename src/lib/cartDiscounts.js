// Every discount on one cart, server only: the promotion engine's promotions plus at most one coupon (the code the
// shopper typed, or else the site-wide automatic coupon), combined by the pure rules in src/lib/discountStacking.js.
//
// The ONE server path behind /api/coupons/validate (what the cart and checkout show) and computeAuthoritativeCheckout
// (what the card PaymentIntent and the order charge), so the two can never disagree.
//
// Usage limits never block an order: a promotion at its total limit, or already used by this customer up to their
// limit, is left out (and the engine re-run, so another promotion can take its place); the automatic coupon at its
// limit, or already used by this customer / on this device, is left out too. Each gets a notice for the shopper.
import mongoose from "mongoose";
import Order from "@/models/Order";
import Promotion from "@/models/Promotion";
import PromotionCustomerUsage from "@/models/PromotionCustomerUsage";
import Discount from "@/models/Discount";
import Engine from "@/lib/promotionEngine/Engine";
import { validateLegacyDiscount, buildStackingLines } from "@/lib/couponValidator";
import { getActiveAutoDiscount, publicAutoDiscount } from "@/lib/autoDiscount";
import { stackDiscounts, toCouponRules, skippedOfferMessage, codeUnavailableMessage, couponReasonMessage, minPurchaseText, round2 } from "@/lib/discountStacking";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

const withSession = (query, session) => (session ? query.session(session) : query);
const USAGE_REASONS = { limit_reached: "limit_reached", already_used: "already_used", device_used: "device_used" };

export function customerKeyFor(userId, email) {
  if (userId) return `user:${userId}`;
  const e = String(email || "").toLowerCase().trim();
  return e ? `email:${e}` : null;
}

/**
 * How many times this customer has used a promotion: the larger of their live orders that carry it and the atomic
 * reservation counter checkout increments (PromotionCustomerUsage), so this check and the commit agree.
 */
async function customerPromotionUses(promotionId, { userId, email, session }) {
  const or = [];
  if (userId) or.push({ "customer.userId": userId });
  if (email) or.push({ "customer.email": String(email).toLowerCase().trim() });
  if (or.length === 0) return 0;
  const ids = [String(promotionId)];
  if (/^[0-9a-f]{24}$/i.test(String(promotionId))) ids.push(new mongoose.Types.ObjectId(String(promotionId)));
  const [orders, reservation] = await Promise.all([
    withSession(Order.countDocuments({
      $or: or,
      status: { $nin: ["Cancelled", "Refunded"] },
      "financials.appliedPromotions.promotionId": { $in: ids },
    }), session),
    withSession(PromotionCustomerUsage.findOne({ promotionId: String(promotionId), customerKey: customerKeyFor(userId, email) }).select("usageCount").lean(), session),
  ]);
  return Math.max(orders, reservation?.usageCount || 0);
}

/**
 * @param items           cart lines as sent by the browser (prices are re-read from the DB)
 * @param code            the code the shopper typed (a promotion code or a coupon code), or null
 * @param strictCode      true for the cart's "Apply" check: a typed code that can't be used is an error (codeError).
 *                        false at checkout: it is left out with a notice instead (the order still goes ahead).
 * @param honour          { promotionIds: [], couponCode } discounts the shopper was already charged for (a paid card
 *                        order being fulfilled): their usage limits are not re-checked, so a race lost after the
 *                        payment never changes the order.
 * @returns {Promise<{
 *   lines, subtotal, discountTotal, freeShipping,
 *   appliedPromotions,          // engine promotions (with lineDiscounts) then the coupon entry (isLegacy)
 *   coupon: null | { discount, rules, applied, amount, isAuto, typed, reason, message },
 *   autoDiscount: null | public automatic coupon + { applied, amount, reason },
 *   notices: [{ key, message }],
 *   codeError: null | { status, error, eligibilityPending? },
 *   typedCodeKind: null | "promotion" | "coupon" | "unknown",
 *   stack,                      // the full discountStacking result
 * }>}
 */
export async function resolveCartDiscounts({
  items = [],
  code = null,
  userId = null,
  email = null,
  ip = null,
  customerType = "guest",
  session = null,
  strictCode = false,
  honour = null,
} = {}) {
  const typed = String(code || "").toUpperCase().trim() || null;
  const honourIds = new Set((honour?.promotionIds || []).map(String));
  const honourCoupon = honour?.couponCode ? String(honour.couponCode).toUpperCase() : null;
  const notices = [];
  const addNotice = (key, message) => { if (!notices.some((n) => n.key === key)) notices.push({ key, message }); };

  const lines = await buildStackingLines(items);
  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.quantity, 0));

  // 1. Promotions. Re-run the engine without any promotion this customer can't use any more.
  const excluded = [];
  let engine;
  for (let pass = 0; pass < 6; pass++) {
    engine = await Engine.evaluate(
      { subtotal, items },
      { couponCodes: typed ? [typed] : [], userId, email, customerType, excludePromotionIds: excluded, honourPromotionIds: [...honourIds] }
    );
    const toCheck = (engine.appliedPromotions || []).filter((p) => !honourIds.has(String(p.promotionId)));
    if (toCheck.length === 0) break;
    // Fresh usage numbers (the engine's promotion list may come from a short cache).
    const fresh = await withSession(Promotion.find({ _id: { $in: toCheck.map((p) => p.promotionId) } }).select("usageLimits").lean(), session);
    const freshById = new Map(fresh.map((p) => [String(p._id), p]));
    const newlyExcluded = [];
    for (const p of toCheck) {
      const limits = freshById.get(String(p.promotionId))?.usageLimits || p.usageLimits || {};
      if (limits.maxTotalUses !== null && limits.maxTotalUses !== undefined && (limits.currentTotalUses || 0) >= limits.maxTotalUses) {
        newlyExcluded.push({ id: String(p.promotionId), reason: "limit_reached" });
        continue;
      }
      const perCustomer = limits.maxUsesPerCustomer;
      if (perCustomer && (userId || email)) {
        const uses = await customerPromotionUses(p.promotionId, { userId, email, session });
        if (uses >= perCustomer) newlyExcluded.push({ id: String(p.promotionId), reason: "already_used" });
      }
    }
    if (newlyExcluded.length === 0) break;
    excluded.push(...newlyExcluded);
  }

  let codeError = null;
  let typedCodeKind = typed ? "unknown" : null;
  for (const s of engine.skippedPromotions || []) {
    const isTypedPromo = typed && s.code && String(s.code).toUpperCase() === typed;
    if (isTypedPromo) {
      typedCodeKind = "promotion";
      if (strictCode) {
        codeError = {
          status: 400,
          error: s.reason === "already_used"
            ? `You've already used the code "${s.code}" the maximum number of times allowed.`
            : `The code "${s.code}" has reached its usage limit.`,
        };
        continue;
      }
    }
    addNotice(`promo:${s.promotionId}`, isTypedPromo && s.reason !== "already_used"
      ? skippedOfferMessage(s.code, "unavailable")
      : skippedOfferMessage(s.title || s.code, s.reason));
  }
  const applied = engine.appliedPromotions || [];
  if (typed && applied.some((p) => p.code && String(p.code).toUpperCase() === typed)) typedCodeKind = "promotion";
  const rejectedTyped = typed ? (engine.rejectedCodeMatches || []).find((r) => r.code && String(r.code).toUpperCase() === typed) : null;
  if (rejectedTyped) typedCodeKind = "promotion";
  if (rejectedTyped && strictCode && !codeError) {
    // The code exists but its conditions aren't met (e.g. minimum spend): say why, and let the UI keep it pending.
    codeError = { status: 400, error: rejectedTyped.explanation || "This code isn't eligible for your current cart yet.", eligibilityPending: true };
  }

  // 2. The coupon: the typed coupon code, or else the site-wide automatic coupon.
  let couponDoc = null;
  let couponTyped = false; // a coupon code the shopper typed (not the automatic coupon's own code)
  if (typed && typedCodeKind !== "promotion") {
    couponDoc = await withSession(Discount.findOne({ code: typed, isActive: true, isDeleted: false }), session);
    if (couponDoc) {
      typedCodeKind = "coupon";
      couponTyped = !couponDoc.autoApply; // typing the automatic coupon's own code changes nothing
    } else if (strictCode && !codeError) {
      codeError = { status: 404, error: "Invalid or expired promo code" };
    }
    // At checkout an unknown code is simply not a discount (an affiliate's code also arrives here).
  }

  const promotionTotalBefore = round2(applied.reduce((s, p) => s + (Number(p.discountAmount) || 0), 0));
  const promotionsForStack = applied.map((p) => ({
    id: String(p.promotionId), title: p.title, discountAmount: p.discountAmount, lineDiscounts: p.lineDiscounts, combineWithCoupons: !!p.combineWithCoupons,
  }));

  // One coupon checked against this cart: its own conditions (minimum spend after promotions), then the stacking.
  const evaluateCoupon = async (doc, isAuto) => {
    const label = isAuto ? (doc.autoApplyLabel?.trim() || "Site-wide sale") : doc.code;
    const ignoreUsageLimits = !!honourCoupon && honourCoupon === String(doc.code).toUpperCase();
    const state = { discount: doc, rules: toCouponRules(doc), isAuto, typed: !isAuto, label, applied: false, amount: 0, reason: null, message: null };
    const validation = await validateLegacyDiscount(doc, {
      cartSubtotal: Math.max(0, round2(subtotal - promotionTotalBefore)), items, userId, email, ip, ignoreUsageLimits,
    });
    if (!validation.valid) {
      state.reason = validation.reason || "invalid";
      state.message = validation.error;
      if (USAGE_REASONS[validation.reason]) {
        if (isAuto) addNotice(`coupon:${doc._id}`, skippedOfferMessage(label, validation.reason));
        else if (strictCode && !codeError) codeError = { status: 400, error: validation.error };
        else if (!strictCode) addNotice(`coupon:${doc._id}`, validation.reason === "limit_reached" ? codeUnavailableMessage(doc.code) : skippedOfferMessage(`code ${doc.code}`, validation.reason));
      } else if (!isAuto) {
        if (strictCode && !codeError) codeError = { status: 400, error: validation.error };
        else if (!strictCode) addNotice(`coupon:${doc._id}`, `The code ${doc.code} can’t be used for this order: ${validation.error}`);
      }
      return { state, stack: stackDiscounts({ lines, promotions: promotionsForStack, coupon: null }) };
    }
    const stack = stackDiscounts({ lines, promotions: promotionsForStack, coupon: state.rules });
    if (stack.coupon?.applied) {
      state.applied = true;
      state.amount = stack.coupon.amount;
    } else {
      state.reason = stack.coupon?.reason || "zero";
      const currency = await getStoreCurrency();
      state.message = couponReasonMessage(state.reason, state.rules, currency);
      if (!isAuto) {
        const msg = state.reason === "not_combinable"
          ? "This code can’t be combined with the promotions already applied to the items in your cart."
          : state.reason === "min_purchase"
            ? `Minimum purchase of ${minPurchaseText(state.rules.minPurchase, currency)} (after other discounts) is required for this promo code.`
            : "No items in your cart qualify for this code.";
        if (strictCode && !codeError) codeError = { status: 400, error: msg };
        else if (!strictCode) addNotice(`coupon:${doc._id}`, `The code ${doc.code} isn’t applied to this order: ${msg}`);
      }
    }
    return { state, stack };
  };

  // The typed coupon first. The automatic coupon when no coupon code is in play, or, at checkout, when the typed one
  // can't be used any more (the shopper still gets the sale everyone gets).
  let chosen = couponDoc && couponTyped ? await evaluateCoupon(couponDoc, false) : null;
  let autoDoc = null;
  if (!chosen || (!chosen.state.applied && !strictCode)) {
    autoDoc = couponDoc?.autoApply ? couponDoc : await getActiveAutoDiscount({ session, includeUsedUp: true });
    if (autoDoc) {
      const auto = await evaluateCoupon(autoDoc, true);
      if (!chosen || auto.state.applied) chosen = auto;
    }
  }
  const couponState = chosen?.state || null;
  const stack = chosen?.stack || stackDiscounts({ lines, promotions: promotionsForStack, coupon: null });

  // 4. Results, in the shapes the callers already use.
  const amountById = new Map(stack.promotions.map((p) => [p.id, p]));
  const appliedPromotions = applied.map((p) => {
    const s = amountById.get(String(p.promotionId));
    return { ...p, discountAmount: s ? s.discountAmount : p.discountAmount, lineDiscounts: s ? s.lineDiscounts : p.lineDiscounts };
  });
  if (couponState?.applied) {
    const d = couponState.discount;
    appliedPromotions.push({
      promotionId: d._id,
      code: d.code,
      title: couponState.isAuto ? couponState.label : `Discount Code: ${d.code}`,
      type: d.type,
      value: d.value,
      discountAmount: couponState.amount,
      explanation: couponState.isAuto ? `Site-wide sale ${d.code} applied automatically` : `Discount code ${d.code} applied`,
      isLegacy: true,
      combineWithPromotions: !!d.combineWithPromotions,
      lineDiscounts: stack.lines.map((l) => l.couponDiscount),
      ...(couponState.isAuto ? { isSitewide: true, isAutomatic: true } : {}),
    });
  }

  const autoInfo = autoDoc ? publicAutoDiscount(autoDoc) : null;
  const autoDiscount = autoInfo
    ? (couponState?.isAuto && couponState.discount === autoDoc
      ? { ...autoInfo, applied: couponState.applied, amount: couponState.amount, reason: couponState.applied ? "" : (couponState.message || "") }
      : { ...autoInfo, applied: false, reason: "" })
    : null;

  return {
    lines,
    subtotal,
    discountTotal: stack.discountTotal,
    freeShipping: engine.freeShipping === true,
    appliedPromotions,
    coupon: couponState,
    autoDiscount,
    notices,
    codeError,
    typedCodeKind,
    rejectedCodeMatches: engine.rejectedCodeMatches || [],
    stack,
    lineBreakdown: stack.lines.map((l, i) => ({
      discount: round2(l.promotionDiscount + l.couponDiscount),
      labels: [
        ...applied.filter((p) => (amountById.get(String(p.promotionId))?.lineDiscounts?.[i] || 0) > 0).map((p) => p.title),
        ...(l.couponDiscount > 0 && couponState ? [couponState.isAuto ? couponState.label : `code ${couponState.discount.code}`] : []),
      ],
    })),
  };
}

/** The code to record on the order (financials.promoCode): the coupon actually used, or the typed promotion code. */
export function orderPromoCodeFor(result, typedCode) {
  if (result.coupon?.applied) return result.coupon.discount.code;
  const typed = String(typedCode || "").toUpperCase().trim();
  if (!typed) return null;
  if (result.appliedPromotions.some((p) => !p.isLegacy && p.code && String(p.code).toUpperCase() === typed)) return typed;
  // Not a discount code at all (e.g. an affiliate's code): kept as sent, as before.
  if (result.typedCodeKind === "unknown") return typedCode;
  return null;
}
