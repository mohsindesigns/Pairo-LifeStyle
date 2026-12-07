import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Discount from "@/models/Discount";
import Order from "@/models/Order";
import AbandonedCart from "@/models/AbandonedCart";
import Engine from "@/lib/promotionEngine/Engine";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { validateLegacyDiscount, calculateEligibleSubtotal, applyDiscountCap } from "@/lib/couponValidator";
import { checkRateLimit } from "@/lib/rateLimit";
import { hashRecoveryToken, isWellFormedRecoveryToken, RECOVERY_TOKEN_TTL_MS } from "@/lib/abandonedCartRecovery";
import { evaluateAutoDiscount, publicAutoDiscount } from "@/lib/autoDiscount";
import { getClientIp } from "@/lib/rateLimit";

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
    const { code, cartSubtotal, items = [], email: requestEmail, recoveryToken } = await req.json();
    const ipAddress = getClientIp(req) || null;

    const session = await getServerSession(authOptions);
    const userId = session?.user?.id || null;
    let email = requestEmail || session?.user?.email || null;
    if (!email && recoveryToken) email = await emailFromRecoveryToken(req, recoveryToken);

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

    // 1. Try the new Enterprise Promotion Engine first
    const engineResults = await Engine.evaluate(
      { subtotal: cartSubtotal, items }, 
      { 
        couponCodes: code ? [code] : [],
        userId,
        email,
        customerType
      }
    );
    
    // If a coupon code was provided, check if it was successfully applied
    if (code) {
      const couponApplied = engineResults.appliedPromotions.find(
        p => p.code && p.code.toUpperCase() === code.toUpperCase()
      );

      if (couponApplied) {
        const maxPerCustomer = couponApplied.usageLimits?.maxUsesPerCustomer;
        if (maxPerCustomer && orConditions.length > 0) {
          const priorUses = await Order.countDocuments({
            $or: orConditions,
            status: { $nin: ['Cancelled', 'Refunded'] },
            "financials.appliedPromotions.promotionId": couponApplied.promotionId
          });
          if (priorUses >= maxPerCustomer) {
            return NextResponse.json(
              { error: `You've already used the code "${couponApplied.code}" the maximum number of times allowed.` },
              { status: 400 }
            );
          }
        }

        return NextResponse.json({
          success: true,
          code: couponApplied.code,
          isAutomatic: false,
          appliedPromotions: engineResults.appliedPromotions,
          discountAmount: engineResults.discountTotal,
          freeShipping: engineResults.freeShipping,
          isEnterprise: true
        });
      }

      // 2. Fallback to Legacy Discount model for backward compatibility
      const discount = await Discount.findOne({ 
        code: code.toUpperCase(), 
        isActive: true,
        isDeleted: false 
      });

      if (discount) {
          const validation = await validateLegacyDiscount(discount, {
            cartSubtotal,
            items,
            userId,
            email,
            ip: ipAddress
          });

          if (!validation.valid) {
            return NextResponse.json({ error: validation.error }, { status: 400 });
          }

          const eligibleSubtotal = await calculateEligibleSubtotal(discount, items);
          let discountAmount = discount.type === 'percentage'
            ? (eligibleSubtotal * discount.value) / 100
            : discount.value;
          discountAmount = applyDiscountCap(discount, Math.min(discountAmount, eligibleSubtotal));

          // The site-wide automatic coupon sent back as a code (checkout re-checks it once an email is typed):
          // keep it labelled as the sale so the cart / checkout notice stays.
          const sitewide = discount.autoApply ? publicAutoDiscount(discount) : null;
          return NextResponse.json({
            success: true,
            code: discount.code,
            isAutomatic: false,
            appliedPromotions: [{
              code: discount.code,
              title: sitewide ? sitewide.label : `Discount Code: ${discount.code}`,
              type: discount.type,
              value: discount.value,
              discountAmount,
              ...(sitewide ? { isSitewide: true } : {})
            }],
            discountAmount,
            isLegacy: true,
            ...(sitewide ? { autoDiscount: { ...sitewide, applied: true, amount: discountAmount } } : {})
          });
      }

      // 3. The engine found a promotion for this exact code but its conditions weren't met
      // (e.g. minimum spend not reached yet) — tell the shopper why instead of claiming the
      // code is invalid, and flag it as still-pending so the UI can keep it around.
      const rejectedMatch = engineResults.rejectedCodeMatches?.find(
        r => r.code && r.code.toUpperCase() === code.toUpperCase()
      );
      if (rejectedMatch) {
        return NextResponse.json(
          {
            error: rejectedMatch.explanation || "This code isn't eligible for your current cart yet.",
            eligibilityPending: true
          },
          { status: 400 }
        );
      }

      return NextResponse.json({ error: "Invalid or expired promo code" }, { status: 404 });
    }

    // No code entered: the site-wide automatic coupon (Admin → Coupons → "Apply automatically site-wide") applies on
    // its own when it saves more than the engine's automatic promotions. Either way the response says whether it
    // applied, and why not (e.g. minimum spend), so the cart and checkout can tell the shopper.
    const auto = await evaluateAutoDiscount({ cartSubtotal, items, userId, email, ip: ipAddress });
    const engineTotal = engineResults.discountTotal || 0;
    if (auto?.applied && auto.amount > engineTotal) {
      return NextResponse.json({
        success: true,
        code: auto.discount.code,
        isAutomatic: true,
        appliedPromotions: [{
          code: auto.discount.code,
          title: auto.info.label,
          type: auto.discount.type,
          value: auto.discount.value,
          discountAmount: auto.amount,
          isAutomatic: true,
          isSitewide: true
        }],
        discountAmount: auto.amount,
        freeShipping: false,
        isLegacy: true,
        autoDiscount: { ...auto.info, applied: true, amount: auto.amount }
      });
    }

    return NextResponse.json({
      success: true,
      code: null,
      isAutomatic: true,
      appliedPromotions: engineResults.appliedPromotions,
      discountAmount: engineResults.discountTotal,
      freeShipping: engineResults.freeShipping,
      isEnterprise: true,
      ...(auto ? { autoDiscount: { ...auto.info, applied: false, reason: auto.applied ? "" : auto.reason } } : {})
    });

  } catch (error) {
    console.error("Coupon Validation Error:", error);
    return NextResponse.json({ error: "Failed to validate promo code" }, { status: 500 });
  }
}
