import Order from "@/models/Order";
import Discount from "@/models/Discount";
import Promotion from "@/models/Promotion";
import PromotionCustomerUsage from "@/models/PromotionCustomerUsage";
import Affiliate from "@/models/Affiliate";
import Product from "@/models/Product";
import Engine from "@/lib/promotionEngine/Engine";
import { validateLegacyDiscount, calculateEligibleSubtotal, hashFingerprint, applyDiscountCap } from "@/lib/couponValidator";
import { evaluateAutoDiscount } from "@/lib/autoDiscount";
import { resolveAuthoritativePrice } from "@/lib/productPricing";
import { shippingService } from "@/services/shipping/ShippingService";

const withSession = (query, mongoSession) => mongoSession ? query.session(mongoSession) : query;

// Real carts are tiny; these limits only exist so a forged request can never ask for an absurd number of lines or units.
export const MAX_LINE_QUANTITY = 1000;
export const MAX_CART_LINES = 100;

// The cart comes from the browser, so it is checked before anything is priced. A negative or fractional quantity would
// subtract from (or bend) the total: one jacket plus one jacket at quantity -1 adds up to $0, and the order used to be
// created as paid. Every checkout path (COD order, card PaymentIntent, webhook fulfilment) prices through
// computeAuthoritativeCheckout, which calls this first. Throws an Error whose message is safe to show the customer.
export function assertValidCartItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new Error("Your cart is empty.");
  if (items.length > MAX_CART_LINES) throw new Error(`Your cart has too many different items (the maximum is ${MAX_CART_LINES}).`);
  for (const item of items) {
    const quantity = item?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
      const name = String(item?.name || "an item").slice(0, 60);
      throw new Error(`Invalid quantity for "${name}": quantities must be whole numbers from 1 to ${MAX_LINE_QUANTITY}. Please update your cart and try again.`);
    }
  }
}

// A variable product's line must carry a value for every attribute. Returns the customer-facing error message when one
// is missing, or null when the line is fine. The ONE rule shared by create-payment-intent (checked before the card is
// charged) and order creation (checkoutFulfillment), so the two can never disagree and charge-then-refund.
//  - Corporate Gifting lines replace the attribute picker with their own item selection, so the gate does not apply.
//  - Made-to-measure lines replace the Size attribute with custom measurements; every other attribute is still required.
export function getMissingAttributeError(item, product) {
  if (item?.corporateGifting?.enabled) return null;
  if (product?.productType !== "variable" || !Array.isArray(product.attributes) || product.attributes.length === 0) return null;

  const isMadeToMeasure = !!item?.madeToMeasure?.enabled;
  const missingAttrs = product.attributes.filter((attr) => {
    if (isMadeToMeasure && attr.name.toLowerCase().includes("size")) return false;
    return !item?.selectedOptions?.[attr.name];
  });
  if (missingAttrs.length === 0) return null;
  return `Please select ${missingAttrs.map((a) => a.name).join(" and ")} for "${product.name}" before checkout.`;
}

// Recomputes the cart subtotal from real DB prices rather than trusting the
// client-submitted financials.subtotal (or per-item price fields) — otherwise a
// forged request can claim any subtotal for a cart of real products, letting
// every downstream calculation (discount math, affiliate cut, final total)
// inherit an arbitrarily low number. Resolves per-variant pricing (not just the
// base product price) since a variant can legitimately cost more or less.
async function resolveAuthoritativeSubtotal({ items, mongoSession }) {
  const productIds = items.map(item => item.id || item._id).filter(Boolean);
  const dbProducts = await withSession(Product.find({ _id: { $in: productIds } }).select("name price variantCombinations attributes corporateGifting"), mongoSession);
  const productById = new Map(dbProducts.map(p => [p._id.toString(), p]));

  return items.reduce((sum, item) => {
    const id = (item.id || item._id)?.toString();
    const product = productById.get(id);
    // A line that is not a real product (deleted after it went into the cart, or made up) is refused. It used to be
    // priced at whatever the request said, so a forged line with a negative price could cancel out real ones.
    if (!product) {
      throw new Error(`"${String(item?.name || "An item").slice(0, 60)}" is no longer available. Please remove it from your cart and try again.`);
    }
    const price = resolveAuthoritativePrice(product, item);
    if (!Number.isFinite(price) || price < 0) {
      throw new Error(`"${product.name}" cannot be purchased right now.`);
    }
    return sum + price * item.quantity;
  }, 0);
}

// Recomputes the real shipping cost server-side instead of trusting whatever
// the client submitted — otherwise a forged request can claim any shipping
// price (including $0) for a real order. If the zone has no rates at all,
// authoritative cost is 0 (nothing to charge for); if rates exist, the
// client's selected method must still be one of them.
export async function resolveAuthoritativeShippingCost({ shippingAddress, shippingSnapshot, subtotal, items, mongoSession }) {
  if (!shippingAddress) return 0;

  const result = await shippingService.getRatesForAddress(shippingAddress, subtotal, items);
  if (result.shippingEnabled === false) return 0;
  if (!result.rates || result.rates.length === 0) return 0;

  const matchedRate = result.rates.find(r => String(r.methodId) === String(shippingSnapshot?.methodId));
  if (!matchedRate) {
    // 'free-delivery' / 'free-order' are placeholders the checkout page uses when shipping is switched off or the order
    // is already $0. Both are settled before this point (shipping-disabled just above, a $0 order in
    // computeAuthoritativeCheckout), so reaching here with one of them while real rates exist means the client's idea
    // of the order no longer matches the server's. It must never be honoured as free shipping.
    if (shippingSnapshot?.methodId === 'free-order') {
      throw new Error("Your order total has changed and is no longer $0. Please review your order and choose a shipping method.");
    }
    throw new Error("Selected shipping method is no longer available for this address. Please refresh and choose a shipping method again.");
  }
  return matchedRate.cost;
}

export async function computeAuthoritativeCheckout({
  items,
  financials,
  referralCode,
  checkoutEmail,
  orderUserId,
  shippingAddress = null,
  shippingSnapshot = null,
  mongoSession = null,
  dryRun = false,
  log = null,
  ipAddress = null,
}) {
  assertValidCartItems(items);

  let customerType = 'guest';
  if (orderUserId) customerType = 'logged_in';

  const checkoutOrConditions = [];
  if (orderUserId) checkoutOrConditions.push({ "customer.userId": orderUserId });
  if (checkoutEmail) checkoutOrConditions.push({ "customer.email": checkoutEmail });

  if (checkoutOrConditions.length > 0) {
    const orderCount = await withSession(Order.countDocuments({
      $or: checkoutOrConditions,
      status: { $nin: ['Cancelled', 'Refunded'] }
    }), mongoSession);
    customerType = orderCount > 0 ? 'returning' : (orderUserId ? 'logged_in' : 'new');
  }

  const authoritativeSubtotal = await resolveAuthoritativeSubtotal({ items, mongoSession });

  const engineResults = await Engine.evaluate(
    { subtotal: authoritativeSubtotal, items },
    {
      couponCodes: financials.promoCode ? [financials.promoCode] : [],
      userId: orderUserId,
      email: checkoutEmail,
      customerType
    }
  );

  let finalAppliedPromotions = engineResults.appliedPromotions || [];
  let finalDiscountTotal = engineResults.discountTotal || 0;

  // Fast pre-check so an over-limit customer (or a dry run pricing preview) fails
  // early with a friendly error. This plain count is not race-safe on its own —
  // see the atomic reservation increment near the promotion usage write below,
  // which is what actually closes the race for concurrent checkout attempts.
  if (checkoutOrConditions.length > 0) {
    for (const applied of finalAppliedPromotions) {
      if (applied.isLegacy) continue;
      const maxPerCustomer = applied.usageLimits?.maxUsesPerCustomer;
      if (!maxPerCustomer) continue;

      const priorUses = await withSession(Order.countDocuments({
        $or: checkoutOrConditions,
        status: { $nin: ['Cancelled', 'Refunded'] },
        "financials.appliedPromotions.promotionId": applied.promotionId
      }), mongoSession);

      if (priorUses >= maxPerCustomer) {
        throw new Error(`You've already used the code "${applied.code}" the maximum number of times allowed.`);
      }
    }
  }

  // No code on the order and no automatic promotion: the site-wide automatic coupon (if one is live and this cart
  // qualifies) applies on its own, through the same validation + usage counting below as a typed code. Picked up
  // here so the charge always includes it, even if the checkout page sent no code.
  let promoCodeToUse = financials.promoCode;
  let autoApplied = false;
  if (!promoCodeToUse && finalAppliedPromotions.length === 0) {
    const auto = await evaluateAutoDiscount({
      cartSubtotal: authoritativeSubtotal, items, userId: orderUserId, email: checkoutEmail, ip: ipAddress, session: mongoSession,
    });
    if (auto?.applied) { promoCodeToUse = auto.discount.code; autoApplied = true; }
  }

  if (finalAppliedPromotions.length === 0 && promoCodeToUse) {
    const legacyDiscount = await withSession(Discount.findOne({
      code: promoCodeToUse.toUpperCase().trim(),
      isActive: true,
      isDeleted: false
    }), mongoSession);

    if (!legacyDiscount) {
      throw new Error("Promo code is invalid or no longer available.");
    }

    const validation = await validateLegacyDiscount(legacyDiscount, {
      cartSubtotal: authoritativeSubtotal,
      items,
      userId: orderUserId,
      email: checkoutEmail,
      ip: ipAddress
    });

    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const eligibleSubtotal = await calculateEligibleSubtotal(legacyDiscount, items);
    const amount = legacyDiscount.type === 'percentage'
      ? (eligibleSubtotal * legacyDiscount.value) / 100
      : legacyDiscount.value;

    finalDiscountTotal = applyDiscountCap(legacyDiscount, Math.min(amount, eligibleSubtotal));

    if (!dryRun) {
      const fingerprintUpdate = (legacyDiscount.oneRedemptionPerDevice && ipAddress)
        ? { $addToSet: { redeemedFingerprints: hashFingerprint(ipAddress) } }
        : {};

      if (legacyDiscount.usageLimit) {
        const updatedDiscount = await Discount.findOneAndUpdate(
          {
            _id: legacyDiscount._id,
            usageCount: { $lt: legacyDiscount.usageLimit }
          },
          { $inc: { usageCount: 1 }, ...fingerprintUpdate },
          { session: mongoSession, new: true }
        );
        if (!updatedDiscount) {
          // Never charge full price silently after the cart showed the sale: stop with a clear message instead.
          throw new Error(legacyDiscount.autoApply
            ? `The ${legacyDiscount.autoApplyLabel?.trim() || "site-wide sale"} has just reached its limit. Please review your total and try again.`
            : "Promo code usage limit has been reached.");
        }
      } else {
        await Discount.updateOne(
          { _id: legacyDiscount._id },
          { $inc: { usageCount: 1 }, ...fingerprintUpdate },
          { session: mongoSession }
        );
      }
    }

    finalAppliedPromotions = [{
      promotionId: legacyDiscount._id,
      code: legacyDiscount.code,
      title: legacyDiscount.autoApply ? (legacyDiscount.autoApplyLabel?.trim() || "Site-wide sale") : `Discount Code: ${legacyDiscount.code}`,
      type: legacyDiscount.type,
      value: legacyDiscount.value,
      discountAmount: finalDiscountTotal,
      explanation: legacyDiscount.autoApply
        ? `Site-wide sale ${legacyDiscount.code} applied${autoApplied ? " automatically" : ""}`
        : `Legacy discount code ${legacyDiscount.code} applied`,
      isLegacy: true
    }];
  }

  if (!dryRun) {
    for (const applied of finalAppliedPromotions) {
      if (applied.isLegacy) continue;

      const maxPerCustomer = applied.usageLimits?.maxUsesPerCustomer;
      if (maxPerCustomer && checkoutOrConditions.length > 0) {
        const customerKey = orderUserId ? `user:${orderUserId}` : `email:${checkoutEmail.toLowerCase().trim()}`;
        const limitError = `You've already used the code "${applied.code}" the maximum number of times allowed.`;
        let usageRes;
        try {
          usageRes = await PromotionCustomerUsage.findOneAndUpdate(
            {
              promotionId: applied.promotionId,
              customerKey,
              usageCount: { $lt: maxPerCustomer }
            },
            { $inc: { usageCount: 1 } },
            { session: mongoSession, new: true, upsert: true }
          );
        } catch (e) {
          // A usage doc already exists at/over the limit: the { usageCount: $lt } filter
          // misses, so upsert tries to INSERT a duplicate and hits the unique index (E11000).
          // That's the over-limit case — surface the friendly message, not a raw Mongo error.
          if (e?.code === 11000) {
            throw new Error(limitError);
          }
          throw e;
        }

        if (!usageRes) {
          throw new Error(limitError);
        }
      }

      const promoRes = await Promotion.findOneAndUpdate(
        {
          _id: applied.promotionId,
          adminStatus: 'Active',
          $or: [
            { 'usageLimits.maxTotalUses': null },
            { $expr: { $lt: ['$usageLimits.currentTotalUses', '$usageLimits.maxTotalUses'] } }
          ]
        },
        {
          $inc: {
            'usageLimits.currentTotalUses': 1,
            'analytics.timesUsed': 1,
            'analytics.discountDistributed': applied.discountAmount,
            'analytics.revenueGenerated': authoritativeSubtotal
          }
        },
        { session: mongoSession, new: true }
      );

      if (!promoRes) throw new Error(`Promotion "${applied.title}" is no longer available.`);
    }
  }

  let affiliateId = null;
  let affiliateReferralCode = null;
  let activeAffiliate = null;

  const promoCodeToResolve = (financials.promoCode || "").toUpperCase().trim();
  if (promoCodeToResolve) {
    activeAffiliate = await withSession(Affiliate.findOne({
      $or: [
        { referralCode: promoCodeToResolve },
        { couponCode: promoCodeToResolve }
      ],
      status: 'Active',
      isDeleted: { $ne: true }
    }), mongoSession);
  }

  if (!activeAffiliate) {
    const cookieCodeToResolve = (referralCode || "").toUpperCase().trim();
    if (cookieCodeToResolve) {
      activeAffiliate = await withSession(Affiliate.findOne({
        $or: [
          { referralCode: cookieCodeToResolve },
          { couponCode: cookieCodeToResolve }
        ],
        status: 'Active',
        isDeleted: { $ne: true }
      }), mongoSession);
    }
  }

  if (activeAffiliate) {
    const buyerEmail = (checkoutEmail || "").toLowerCase().trim();
    const affiliateEmail = (activeAffiliate.email || "").toLowerCase().trim();

    if (buyerEmail && buyerEmail === affiliateEmail) {
      log?.warn?.({ buyerEmail }, "Attribution skipped: Self-referral detected.");
      activeAffiliate = null;
    } else {
      affiliateId = activeAffiliate._id;
      affiliateReferralCode = activeAffiliate.referralCode;
    }
  }

  let affiliateDiscountType = 'None';
  let affiliateDiscountValue = 0;
  let affiliateDiscountAmount = 0;

  if (activeAffiliate && affiliateId) {
    affiliateDiscountType = activeAffiliate.customerDiscountType || 'None';
    affiliateDiscountValue = activeAffiliate.customerDiscountValue || 0;

    if (affiliateDiscountType === 'Percentage' && affiliateDiscountValue > 0) {
      affiliateDiscountAmount = Math.round((authoritativeSubtotal * (affiliateDiscountValue / 100)) * 100) / 100;
    } else if (affiliateDiscountType === 'Fixed' && affiliateDiscountValue > 0) {
      affiliateDiscountAmount = Math.min(affiliateDiscountValue, authoritativeSubtotal);
    }
  }

  // A fully-discounted cart (e.g. a 100%-off coupon) has nothing left to ship-charge for —
  // force free shipping instead of validating the client's shippingSnapshot against real
  // rates, since there may be no rate the client could have legitimately selected (or the
  // client sent none at all) once the order is already $0 before shipping.
  const preShippingAmount = Math.max(0, authoritativeSubtotal - finalDiscountTotal - affiliateDiscountAmount);

  // Shipping-rate eligibility (e.g. "free shipping over $100") is evaluated against what the
  // customer actually pays after discounts, not the pre-discount subtotal — otherwise a cart
  // that only qualifies for a threshold before a coupon is applied would still get it after.
  // A "free shipping" promotion (engineResults.freeShipping) makes the shopper's chosen method cost nothing. The
  // selected method is still validated against the real rates (so a forged/stale method is still refused); only the
  // charged amount is zeroed. This is the same rule the cart UI applies, so the total shown is the total charged.
  const freeShipping = engineResults.freeShipping === true;
  const matchedShippingCost = preShippingAmount === 0
    ? 0
    : await resolveAuthoritativeShippingCost({
        shippingAddress, shippingSnapshot, subtotal: preShippingAmount, items, mongoSession,
      });
  const authoritativeShippingCost = freeShipping ? 0 : matchedShippingCost;

  // Tax is not yet wired into checkout by design (see admin Tax Settings / TaxService) —
  // forced to 0 here rather than trusting a client-submitted financials.tax value.
  const authoritativeTax = 0;

  // The promo discount and the affiliate discount are computed independently, so together
  // they could exceed the subtotal (worst case the same code is both a Promotion and an
  // Affiliate coupon). Cap their combined effect to the subtotal so they can never eat into
  // shipping/tax — only product cost is ever discountable.
  const combinedDiscountCap = Math.max(0, authoritativeSubtotal - finalDiscountTotal);
  affiliateDiscountAmount = Math.min(affiliateDiscountAmount, combinedDiscountCap);

  const authoritativeTotal = Math.max(
    0,
    authoritativeSubtotal - finalDiscountTotal - affiliateDiscountAmount +
    authoritativeShippingCost + authoritativeTax
  );

  return {
    customerType,
    authoritativeSubtotal,
    finalAppliedPromotions,
    finalDiscountTotal,
    affiliateId,
    affiliateReferralCode,
    activeAffiliate,
    affiliateDiscountType,
    affiliateDiscountValue,
    affiliateDiscountAmount,
    authoritativeShippingCost,
    freeShipping,
    authoritativeTax,
    authoritativeTotal,
    // The coupon code actually applied: the one sent, or the site-wide automatic coupon picked up above.
    appliedPromoCode: finalAppliedPromotions.find((p) => p.isLegacy)?.code || financials.promoCode || null
  };
}
