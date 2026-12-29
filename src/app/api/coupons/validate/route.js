import { blocksAffiliateDiscount } from "@/lib/referrals/text";
import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import AbandonedCart from "@/models/AbandonedCart";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { checkRateLimit } from "@/lib/rateLimit";
import { hashRecoveryToken, isWellFormedRecoveryToken, RECOVERY_TOKEN_TTL_MS } from "@/lib/abandonedCartRecovery";
import { resolveCartDiscounts } from "@/lib/cartDiscounts";
import { getClientIp } from "@/lib/rateLimit";
import { buildBogoOffers } from "@/lib/bogoOffers";

// Resolves the email an abandoned-cart recovery link belongs to, server-side only: the token (sent only in that
// shopper's own email) is the proof, so their personal, email-locked voucher can apply the moment the link opens —
// with no email ever sent to, or typed by, the client. Mirrors the same checks /api/checkout/recover uses.
async function emailFromRecoveryToken(req, recoveryToken) {
  if (!isWellFormedRecoveryToken(recoveryToken)) return null;
  const rateCheck = await checkRateLimit(req, { limit: 30, window: 60, keyPrefix: "COUPON_RECOVER" });
  if (!rateCheck.success) return null;
  const hash = hashRecoveryToken(recoveryToken);
  const cart = await AbandonedCart.findOne({ "recoveryTokens.hash": hash, isDeleted: { $ne: true }, status: "active" })
    .select("+recoveryTokens contact.email")
    .lean();
  const entry = cart && (cart.recoveryTokens || []).find((t) => t.hash === hash);
  if (!entry || Date.now() - new Date(entry.createdAt).getTime() > RECOVERY_TOKEN_TTL_MS) return null;
  return String(cart.contact?.email || "").trim() || null;
}

export async function POST(req) {
  try {
    await dbConnect();
    const { code, items = [], email: requestEmail, recoveryToken } = await req.json();
    const ipAddress = getClientIp(req) || null;

    const session = await getServerSession(authOptions);
    const userId = session?.user?.id || null;
    let email = requestEmail || session?.user?.email || null;
    if (!email && recoveryToken) email = await emailFromRecoveryToken(req, recoveryToken);
    email = email ? String(email).trim().toLowerCase() : null; // as checkout reads it

    // Resolve customerType (guest vs logged_in vs new vs returning)
    let customerType = 'guest';
    if (userId) {
      customerType = 'logged_in';
    }

    const emailToSearch = email || "";
    const orConditions = [];
    if (userId) orConditions.push({ "customer.userId": userId });
    if (emailToSearch) orConditions.push({ "customer.email": emailToSearch.toLowerCase().trim() });

    if (orConditions.length > 0) {
      const orderCount = await Order.countDocuments({
        $or: orConditions,
        status: { $nin: ['Cancelled', 'Refunded'] }
      });
      if (orderCount > 0) {
        customerType = 'returning';
      } else {
        customerType = userId ? 'logged_in' : 'new';
      }
    }

    // Promotions + at most one coupon (the typed code, or else the site-wide automatic coupon), combined line by line by
    // the same code checkout charges with (src/lib/cartDiscounts.js). A typed code that can't be used is an error here
    // (the shopper is applying it); an automatic offer that can't be used any more is left out with a notice.
    const result = await resolveCartDiscounts({
      items, code: code || null, userId, email, ip: ipAddress, customerType, strictCode: true,
    });

    if (code && result.codeError) {
      return NextResponse.json(
        { error: result.codeError.error, ...(result.codeError.eligibilityPending ? { eligibilityPending: true } : {}) },
        { status: result.codeError.status }
      );
    }

    const coupon = result.coupon;
    const typedApplied = !!code && (result.typedCodeKind === "promotion" || coupon?.applied);
    // The code the cart keeps: the typed one, or the automatic coupon's while it applies (checkout re-checks it).
    const responseCode = typedApplied
      ? (result.typedCodeKind === "promotion" ? String(code).toUpperCase().trim() : coupon.discount.code)
      : (coupon?.isAuto && coupon.applied ? coupon.discount.code : null);
    const typedPromotion = result.typedCodeKind === "promotion"
      ? result.appliedPromotions.find((p) => !p.isLegacy && p.code && String(p.code).toUpperCase() === String(code).toUpperCase().trim())
      : null;

    // Buy X Get Y notices: free lines, "Add 1 more jacket to get the cheapest one free", the free gift to add.
    let bogoOffers = [];
    try {
      bogoOffers = await buildBogoOffers(result.appliedPromotions);
    } catch (err) {
      console.error("BOGO offers lookup failed:", err);
    }

    return NextResponse.json({
      success: true,
      code: responseCode,
      // false only when the shopper's own code is in effect (the cart keeps re-checking it as the cart changes).
      isAutomatic: !(typedPromotion || (typedApplied && !coupon?.isAuto)),
      appliedPromotions: result.appliedPromotions,
      discountAmount: result.discountTotal,
      freeShipping: result.freeShipping,
      ...(coupon?.applied ? { isLegacy: true } : {}),
      // A refer-a-friend code is the order's only discount: the cart drops any affiliate discount (checkoutPricing does too).
      ...(coupon?.applied && blocksAffiliateDiscount(coupon.discount) ? { noAffiliateDiscount: true } : {}),
      ...(result.appliedPromotions.some((p) => !p.isLegacy) ? { isEnterprise: true } : {}),
      // Each cart line's share of the discount (aligned with `items`), for the "With ...: $x" note under a line.
      lineBreakdown: result.lineBreakdown,
      // Offers left out of this cart and why ("... has reached its usage limit and isn't applied to this order.").
      notices: result.notices,
      bogoOffers,
      ...(result.autoDiscount ? { autoDiscount: result.autoDiscount } : {}),
    });
  } catch (error) {
    console.error("Coupon Validation Error:", error);
    return NextResponse.json({ error: "Failed to validate promo code" }, { status: 500 });
  }
}
