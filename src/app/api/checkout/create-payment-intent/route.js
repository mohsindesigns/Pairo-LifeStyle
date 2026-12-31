import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import PendingCheckout from "@/models/PendingCheckout";
import Order from "@/models/Order";
import Product from "@/models/Product";
import stripe from "@/lib/stripe";
import { assertValidCartItems, computeAuthoritativeCheckout, getMissingAttributeError, pricedDiscountsOf } from "@/lib/checkoutPricing";
import { validateCorporateGiftingSelections } from "@/lib/corporateGiftingValidation";
import { getContextLogger, LogCategory } from "@/lib/logger";
import { isRestrictedCountry } from "@/lib/restrictedCountries";
import { getBlockedCountries } from "@/lib/restrictedCountries-server";
import { getClientIp } from "@/lib/rateLimit";
import { pinterestRequestContext } from "@/lib/pinterestCapi";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import { NextResponse } from "next/server";

export async function POST(req) {
  const correlationId = req.headers.get("x-correlation-id") || crypto.randomUUID();
  const log = getContextLogger(correlationId, { path: '/api/checkout/create-payment-intent' });

  try {
    await dbConnect();

    const body = await req.json();
    const { items, shippingAddress, financials, customerEmail, customerNote, idempotencyKey, shippingSnapshot, referralCode } = body;

    if (!idempotencyKey) {
      return NextResponse.json({ error: "idempotencyKey is required" }, { status: 400 });
    }
    if (!items || items.length === 0) {
      return NextResponse.json({ error: "Cart is empty" }, { status: 400 });
    }
    try {
      assertValidCartItems(items);
    } catch (invalidCart) {
      return NextResponse.json({ error: invalidCart.message }, { status: 400 });
    }
    // Fail before charging the card, not after — the order-creation chokepoint
    // (createOrderFromCheckoutPayload, called from the Stripe webhook once payment succeeds)
    // enforces this too and would trigger an auto-refund, but it's a much worse experience to
    // charge a customer and then immediately refund them for a mistake that's catchable here.
    const requiredAddressFields = ['fullName', 'street', 'city', 'country'];
    const missingAddressFields = requiredAddressFields.filter(f => !String(shippingAddress?.[f] || '').trim());
    if (missingAddressFields.length > 0) {
      return NextResponse.json({ error: `Shipping address is incomplete (missing: ${missingAddressFields.join(', ')}).` }, { status: 400 });
    }
    const blockedCountries = await getBlockedCountries();
    if (isRestrictedCountry(shippingAddress?.country, shippingAddress?.countryCode, blockedCountries.codes)) {
      return NextResponse.json({ error: blockedCountries.message }, { status: 400 });
    }

    const existingOrder = await Order.findOne({ idempotencyKey });
    if (existingOrder) {
      return NextResponse.json({ error: "This order has already been placed." }, { status: 409 });
    }

    const authSession = await getServerSession(authOptions);
    const orderUserId = authSession?.user?.id || null;
    const checkoutEmail = (customerEmail || authSession?.user?.email || "").trim().toLowerCase();
    const isGuestSession = !orderUserId;
    if (!checkoutEmail) {
      return NextResponse.json({ error: "A valid email address is required to place an order." }, { status: 400 });
    }
    const ipAddress = getClientIp(req);

    const itemProductIds = items.map(item => item.id || item._id);
    // A Draft is hidden from the shop (the product page only hides "Draft"), so a stale cart must not buy it either.
    const foundProducts = await Product.find({ _id: { $in: itemProductIds }, isDeleted: { $ne: true }, status: { $ne: "Draft" } });
    const productById = new Map(foundProducts.map(p => [p._id.toString(), p]));

    for (const item of items) {
      const product = productById.get((item.id || item._id)?.toString());
      if (!product) {
        return NextResponse.json({ error: `Product ${item.name || item.id} is no longer available.` }, { status: 400 });
      }
      if (product.manageStock && product.stock < item.quantity) {
        return NextResponse.json({ error: `Insufficient stock for ${product.name}.` }, { status: 400 });
      }
      // Required variant attributes (e.g. Color) — the same rule order creation applies, run before the charge so a
      // line without them can never be charged and then refunded. Made-to-measure lines are exempt from Size only.
      const missingAttributeError = getMissingAttributeError(item, product);
      if (missingAttributeError) {
        return NextResponse.json({ error: missingAttributeError }, { status: 400 });
      }
      // Corporate Gifting — same check checkoutFulfillment.js performs at order-creation time
      // (shared helper, so the two can never disagree), run here too so a stale cart (feature
      // disabled, item deactivated, or no longer meeting the minimum-selection count) fails
      // before the card is charged instead of charging then failing at webhook fulfillment.
      const corporateGiftingCheck = validateCorporateGiftingSelections(item, product);
      if (!corporateGiftingCheck.valid) {
        return NextResponse.json({ error: corporateGiftingCheck.error }, { status: 400 });
      }
    }

    const pricing = await computeAuthoritativeCheckout({
      items,
      financials,
      referralCode,
      checkoutEmail,
      orderUserId,
      // Must pass shipping context so the PaymentIntent amount includes the real shipping
      // cost — otherwise card orders are charged subtotal-minus-discounts with NO shipping,
      // while the webhook fulfillment (which does pass these) records the full total.
      shippingAddress,
      shippingSnapshot,
      mongoSession: null,
      dryRun: true,
      log,
      ipAddress,
      // Sent by the checkout right before the card is charged: stop if a discount the shopper was shown is gone.
      priceCheck: body.priceCheck === true,
    });

    const amountCents = Math.round(pricing.authoritativeTotal * 100);
    if (amountCents <= 0) {
      return NextResponse.json({ error: "Order total must be greater than zero to pay by card." }, { status: 400 });
    }

    const storedPayload = {
      items,
      shippingAddress,
      financials,
      customerEmail,
      customerNote,
      idempotencyKey,
      shippingSnapshot,
      referralCode,
      // Kept for the order the webhook creates once the card payment succeeds.
      marketingOptIn: body.marketingOptIn === true,
    };
    // pricedDiscounts: the promotions / coupon this amount includes, so the order created after the payment keeps them.
    // clientUserAgent, pinterest: the buyer's browser and Pinterest ids, for the Pinterest conversion sent when the webhook creates the order (the
    // webhook request itself comes from Stripe, not the buyer).
    const clientUserAgent = String(req.headers.get("user-agent") || "").slice(0, 512) || null;
    const storedContext = {
      orderUserId, checkoutEmail, isGuestSession, ipAddress, clientUserAgent,
      pinterest: pinterestRequestContext(req),
      pricedDiscounts: pricedDiscountsOf(pricing),
    };

    let existingPending = await PendingCheckout.findOne({ idempotencyKey });

    if (existingPending?.status === 'consumed') {
      return NextResponse.json({ error: "This order has already been placed." }, { status: 409 });
    }

    // Charged in the store currency (Settings > Site): "usd" on pairolifestyle.com, "pkr" on pairo.pk. Stripe counts
    // both in hundredths, so amountCents is right for either.
    const chargeCurrency = (await getStoreCurrency()).toLowerCase();
    let paymentIntent;
    if (existingPending?.stripePaymentIntentId) {
      paymentIntent = await stripe.paymentIntents.update(existingPending.stripePaymentIntentId, {
        amount: amountCents,
        currency: chargeCurrency,
      });
      existingPending.payload = { payload: storedPayload, context: storedContext };
      existingPending.status = 'pending';
      await existingPending.save();
    } else {
      paymentIntent = await stripe.paymentIntents.create({
        amount: amountCents,
        currency: chargeCurrency,
        automatic_payment_methods: { enabled: true },
        metadata: {
          idempotencyKey,
        },
      });

      await PendingCheckout.findOneAndUpdate(
        { idempotencyKey },
        {
          $setOnInsert: { idempotencyKey, createdAt: new Date() },
          $set: {
            status: 'pending',
            payload: { payload: storedPayload, context: storedContext },
            stripePaymentIntentId: paymentIntent.id,
          },
        },
        { upsert: true, new: true }
      );
    }

    log.info({ idempotencyKey, amount: pricing.authoritativeTotal }, "PaymentIntent created/updated");

    return NextResponse.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      amount: pricing.authoritativeTotal,
    });

  } catch (error) {
    if (error?.priceChanged) {
      // Nothing is charged: the shopper sees why the total changed and the new total, and confirms by paying again.
      return NextResponse.json({
        error: error.message,
        priceChanged: true,
        notices: error.notices || [],
        total: error.total,
        discountTotal: error.discountTotal,
      }, { status: 409 });
    }
    log.error({ category: LogCategory.CHECKOUT_TRANSACTION, error: error.message }, "create-payment-intent failed");
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
