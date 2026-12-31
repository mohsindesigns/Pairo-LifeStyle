import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import Customer from "@/models/Customer";
import AbandonedCart from "@/models/AbandonedCart";
import { ensureOrderCounter, getNextOrderNumber } from "@/lib/orderNumber";
import { isRestrictedCountry } from "@/lib/restrictedCountries";
import { getBlockedCountries } from "@/lib/restrictedCountries-server";
import pairoEvents from "@/lib/events";
import { assertValidCartItems, computeAuthoritativeCheckout, getMissingAttributeError } from "@/lib/checkoutPricing";
import { resolveAuthoritativePrice, madeToMeasureSurcharge } from "@/lib/productPricing";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import { formatPrice } from "@/lib/money";
import { validateCorporateGiftingSelections } from "@/lib/corporateGiftingValidation";
import { CommissionEngine } from "@/lib/affiliate/CommissionEngine";
import { sendPinterestPurchaseEvent } from "@/lib/pinterestCapi";
import {
  buildGuestCheckoutAccountPayload,
  resolveGuestCheckoutCustomerAction,
} from "@/lib/guestCheckoutAccount";
import { resolveIpLocation } from "@/lib/geoIp";
import { cleanMadeToMeasure } from "@/lib/madeToMeasureFields";
import { scheduleCapture } from "@/lib/marketing/capture-hook";
import { recordReferralOrder } from "@/lib/referrals/service";

// Order numbering lives in its own module so lightweight routes can use it without loading checkout; re-exported
// here because the admin order routes import it from this file.
export { getNextOrderNumber };

export async function createOrderFromCheckoutPayload(payload, {
  orderUserId = null,
  checkoutEmail = "",
  isGuestSession = true,
  ipAddress = "unknown",
  paymentInfo = null,
  clientUserAgent = null,
  // The buyer's Pinterest ids and cookie choice (pinterestRequestContext), for the conversion event.
  pinterest = null,
  // { promotionIds, couponCode } the card payment was priced with (create-payment-intent): kept even if one of them
  // reached its limit between the payment and this order (see checkoutPricing's honourDiscounts).
  pricedDiscounts = null,
} = {}) {
  const { items, shippingAddress, financials, customerEmail, customerNote, idempotencyKey, shippingSnapshot, referralCode, expectedFree } = payload;
  // The checkout's "email me offers" box: only an explicit true counts as a marketing opt-in.
  const marketingOptIn = payload.marketingOptIn === true;

  // The checkout UI's "required" form fields are a client-side convenience only — nothing
  // stopped a request built directly (devtools, a script, a retried/malformed request) from
  // skipping the browser form entirely and submitting a blank shippingAddress. That produced
  // real, paid orders with no name/street/city on file — unfulfillable, and unrecoverable
  // after the fact. This is the one chokepoint every order-creation path (COD, and the Stripe
  // webhook after a card payment succeeds) goes through, so it's enforced here, not just in
  // the UI.
  const requiredAddressFields = ['fullName', 'street', 'city', 'country'];
  const missingAddressFields = requiredAddressFields.filter(f => !String(shippingAddress?.[f] || '').trim());
  if (missingAddressFields.length > 0) {
    throw new Error(`Shipping address is incomplete (missing: ${missingAddressFields.join(', ')}). Please provide a full shipping address before placing an order.`);
  }
  // Settings > Shipping > Blocked countries, read fresh so a change applies to the very next order.
  const blockedCountries = await getBlockedCountries();
  // The store currency (Settings > Site): what this order is priced and charged in, saved on the order as
  // financials.currency. Never taken from the request.
  const storeCurrency = await getStoreCurrency();
  if (isRestrictedCountry(shippingAddress?.country, shippingAddress?.countryCode, blockedCountries.codes)) {
    throw new Error(blockedCountries.message);
  }
  // Same rule as the pricing step, checked first so a bad cart fails before a database transaction is even opened.
  assertValidCartItems(items);
  const resolvedEmail = (customerEmail || checkoutEmail || '').trim();
  if (!resolvedEmail) {
    throw new Error('A valid email address is required to place an order.');
  }

  await dbConnect();
  await ensureOrderCounter();
  const mongoSession = await mongoose.startSession();
  let checkoutResult = null;

  try {
    await mongoSession.withTransaction(async () => {
      const pricing = await computeAuthoritativeCheckout({
        items,
        financials,
        referralCode,
        checkoutEmail,
        orderUserId,
        shippingAddress,
        shippingSnapshot,
        mongoSession,
        dryRun: false,
        ipAddress,
        // A Cash on Delivery / free order is checked against the total the shopper confirmed; a card order was already
        // checked before the payment and is then honoured as paid.
        priceCheck: !paymentInfo,
        honourDiscounts: paymentInfo ? (pricedDiscounts || { promotionIds: [], couponCode: null }) : null,
      });

      const {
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
        authoritativeTax,
        authoritativeTotal,
      } = pricing;

      const orderItems = [];
      for (const item of items) {
        const product = await Product.findOne({ _id: item.id || item._id }).session(mongoSession);
        if (!product) throw new Error(`Product ${item.id} not found.`);

        // Corporate Gifting replaces the standard variant/attribute picker with its own
        // item-selection UI entirely, so a line with corporateGifting selections never carries
        // selectedOptions by design — the required-attribute gate below doesn't apply to it,
        // same as made-to-measure replacing the Size attribute with custom measurements.
        // Shared with create-payment-intent's pre-charge check (getMissingAttributeError), so the two can never disagree.
        const missingAttributeError = getMissingAttributeError(item, product);
        if (missingAttributeError) throw new Error(missingAttributeError);

        if (product.manageStock) {
          const invRes = await Product.findOneAndUpdate(
            { _id: product._id, stock: { $gte: item.quantity } },
            { $inc: { stock: -item.quantity } },
            { session: mongoSession, new: true }
          );
          if (!invRes) throw new Error(`Insufficient stock for ${product.name}`);
        }

        const selectedOptions = item.selectedOptions && Object.keys(item.selectedOptions).length > 0
          ? item.selectedOptions
          : null;
        const variantTitle = selectedOptions
          ? (product.attributes || []).map(a => selectedOptions[a.name]).filter(Boolean).join(" / ")
            || Object.values(selectedOptions).join(" / ")
          : null;

        // Corporate Gifting — re-validate the minimum-selection gate and re-resolve each
        // selected item against the product's own catalog server-side (never trusting the
        // client's name/priceDelta), the same way variant stock/attrs are re-checked above.
        // Shared with create-payment-intent's pre-charge check so the two can never disagree.
        const corporateGiftingResult = validateCorporateGiftingSelections(item, product);
        if (!corporateGiftingResult.valid) throw new Error(corporateGiftingResult.error);
        const corporateGiftingData = corporateGiftingResult.data;

        orderItems.push({
          productId: product._id,
          name: product.name,
          sku: product.sku,
          image: item.image || product.images?.[0] || product.image,
          priceAtPurchase: resolveAuthoritativePrice(product, item, storeCurrency),
          quantity: item.quantity,
          ...(variantTitle ? { selectedVariant: { title: variantTitle, options: selectedOptions } } : {}),
          ...(item.madeToMeasure?.enabled ? { madeToMeasure: cleanMadeToMeasure(item.madeToMeasure, madeToMeasureSurcharge(storeCurrency)) } : {}),
          ...(item.customization?.enabled ? { customization: item.customization } : {}),
          ...(corporateGiftingData ? { corporateGifting: corporateGiftingData } : {})
        });
      }

      // The checkout UI hides all payment methods and shows "no payment required" when it
      // believes the order is free. If the server's authoritative total disagrees (a promo/
      // affiliate discount resolved differently between the client's estimate and the real
      // DB-backed calculation), fail loudly instead of silently falling through to an unpaid
      // Cash on Delivery order the customer was never shown or asked to consent to.
      if (expectedFree && authoritativeTotal > 0 && !paymentInfo) {
        throw new Error(`Your order total has changed and is no longer ${formatPrice(0, storeCurrency)}. Please review your order and select a payment method.`);
      }

      const orderNumber = await getNextOrderNumber(mongoSession);

      // Shipping cost is no longer taken from the client at all — computeAuthoritativeCheckout
      // above already re-derived it from the real ShippingZone/ShippingMethod config and threw
      // if the selected method wasn't actually available, so there's nothing further to verify here.

      // A fully-discounted (100%-off coupon) order has nothing to collect — auto-confirm it as
      // Paid instead of leaving it "Pending" forever waiting for a COD cash payment that will
      // never happen. Only applies to the no-payment (COD-style) path; the card path already
      // passes its own paymentInfo when Stripe actually confirms a charge.
      const isFreeOrder = authoritativeTotal === 0 && !paymentInfo;
      const isPaid = paymentInfo?.status === 'Paid' || isFreeOrder;
      const initialStatus = isPaid ? 'Confirmed' : 'Pending';
      const initialMessage = isFreeOrder
        ? `Order total is ${formatPrice(0, storeCurrency)} (fully discounted) — no payment required.`
        : isPaid
          ? 'Payment confirmed via Card. Order is being processed.'
          : 'Order placed successfully. Pending confirmation.';

      let ipLocation = null;
      if (ipAddress && ipAddress !== "unknown") {
        try {
          ipLocation = await resolveIpLocation(ipAddress);
        } catch {
          // Non-blocking
        }
      }

      const orderDoc = {
        orderNumber,
        idempotencyKey,
        status: initialStatus,
        timeline: [{
          status: initialStatus,
          message: initialMessage,
          source: "System"
        }],
        items: orderItems,
        affiliateId,
        affiliateReferralCode,
        financials: {
          subtotal:              authoritativeSubtotal,
          shippingCost:          authoritativeShippingCost,
          tax:                   authoritativeTax,
          discountTotal:         finalDiscountTotal,
          affiliateDiscountType,
          affiliateDiscountValue,
          affiliateDiscountAmount,
          total:                 authoritativeTotal,
          currency:              storeCurrency,
          promoCode:             pricing.appliedPromoCode || null,
          appliedPromotions:     finalAppliedPromotions
        },
        customer: {
          userId: orderUserId,
          email: checkoutEmail || String(customerEmail || "").trim().toLowerCase(),
          isGuest: isGuestSession,
          ipAddress,
          ipLocation
        },
        shippingAddress,
        // When a free-shipping promotion zeroed the charge, the snapshot's cost must say so too (it otherwise carries the
        // rate the shopper picked), so the order record never shows a shipping price that wasn't charged.
        shippingSnapshot: (shippingSnapshot && pricing.freeShipping ? { ...shippingSnapshot, cost: 0 } : shippingSnapshot) || (authoritativeShippingCost === 0 ? {
          version: 1,
          zoneId: null,
          zoneName: 'Free Delivery',
          methodId: 'free-delivery',
          methodName: 'Free Delivery',
          provider: 'FREE_SHIPPING',
          cost: 0,
          currency: storeCurrency,
          settings: null,
          conditions: null,
          capturedAt: new Date()
        } : null),
        customerNote,
        marketingOptIn,
      };

      if (paymentInfo) {
        orderDoc.payment = {
          method: paymentInfo.method || 'Card',
          status: paymentInfo.status || 'Pending',
          provider: paymentInfo.provider || 'stripe',
          stripePaymentIntentId: paymentInfo.stripePaymentIntentId || null,
          stripeChargeId: paymentInfo.stripeChargeId || null,
          receiptUrl: paymentInfo.receiptUrl || null,
          paidAt: paymentInfo.paidAt || null,
        };
      } else if (isFreeOrder) {
        orderDoc.payment = { method: 'Cash on Delivery', status: 'Paid', paidAt: new Date() };
      }

      const [newOrder] = await Order.create([orderDoc], { session: mongoSession });

      let guestAccountInfo = null;
      const checkoutName = shippingAddress?.fullName || checkoutEmail.split("@")[0] || "Customer";

      if (isGuestSession && checkoutEmail) {
        const existingCustomer = await Customer.findOne({ email: checkoutEmail }).session(mongoSession);
        const action = resolveGuestCheckoutCustomerAction({
          existingCustomer,
          customerEmail: checkoutEmail,
          shippingAddress,
          customerName: checkoutName,
        });

        if (action.shouldCreateAccount) {
          const accountPayload = buildGuestCheckoutAccountPayload({
            customerEmail: checkoutEmail,
            shippingAddress,
            customerName: checkoutName,
          });

          const [createdCustomer] = await Customer.create([{
            ...accountPayload,
            password: await bcrypt.hash(accountPayload.password, 12),
            emailVerified: true,
          }], { session: mongoSession });

          await Order.updateOne(
            { _id: newOrder._id },
            {
              $set: {
                "customer.userId": createdCustomer._id,
                "customer.isGuest": false,
              }
            },
            { session: mongoSession }
          );

          newOrder.customer.userId = createdCustomer._id;
          newOrder.customer.isGuest = false;
          guestAccountInfo = {
            created: true,
            loginEmail: createdCustomer.email,
            temporaryPassword: accountPayload.password,
            loginUrl: `${process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || "https://yourdomain.com"}/login`,
          };
        } else if (existingCustomer && existingCustomer.emailVerified && !existingCustomer.isDeleted) {
          // Only an account whose owner proved the email gets the order in its history: an
          // unverified account could have been registered by someone else with this address.
          await Order.updateOne(
            { _id: newOrder._id },
            {
              $set: {
                "customer.userId": existingCustomer._id,
                "customer.isGuest": false,
              }
            },
            { session: mongoSession }
          );

          newOrder.customer.userId = existingCustomer._id;
          newOrder.customer.isGuest = false;
        }
      }

      if (guestAccountInfo) {
        newOrder.guestAccount = guestAccountInfo;
      }

      checkoutResult = newOrder;

      // A fully-discounted order generated $0 in revenue — paying the affiliate a commission
      // computed off the pre-discount subtotal would be a straight payout on a sale that
      // never happened.
      if (affiliateId && activeAffiliate && authoritativeTotal > 0) {
        await CommissionEngine.calculateCommission(checkoutResult, activeAffiliate, mongoSession);
      }
    });
  } catch (error) {
    // A discount the shopper was shown can't be used any more: tell them the new total (priced again now, outside the
    // aborted transaction) so they can confirm it, instead of charging a different amount.
    if (error?.priceChanged && error.total === null) {
      try {
        const repriced = await computeAuthoritativeCheckout({
          items, financials, referralCode, checkoutEmail, orderUserId, shippingAddress, shippingSnapshot,
          mongoSession: null, dryRun: true, ipAddress,
        });
        error.total = repriced.authoritativeTotal;
        error.discountTotal = repriced.finalDiscountTotal;
      } catch {
        // the message alone still tells the shopper what happened
      }
    }
    throw error;
  } finally {
    await mongoSession.endSession();
  }

  if (checkoutResult) {
    // Placed with a "Refer a friend" code: record it so the referrer is rewarded once this order is delivered. Never
    // throws; the scheduler's scan records any order missed here.
    await recordReferralOrder(checkoutResult);
    pairoEvents.dispatch('ORDER_CREATED', { order: checkoutResult, origin: 'website' });
    // Server-side Pinterest purchase conversion (Conversions API). Fire-and-forget — never
    // awaited so it can't slow or break checkout; no-ops unless PINTEREST_* env vars are set.
    // Dedupes with the browser pixel via a shared event_id (`checkout_<orderNumber>`).
    sendPinterestPurchaseEvent(checkoutResult, { ...pinterest, clientIp: ipAddress, clientUserAgent }).catch(() => {});

    // This checkout session completed for real — its autosaved abandoned-cart snapshot (if
    // any) is no longer an abandonment, just an in-progress record that finished. Best-effort
    // only; never let this affect the order that was already successfully created.
    if (idempotencyKey) {
      AbandonedCart.updateOne(
        { sessionKey: idempotencyKey },
        { $set: { status: 'recovered', orderId: checkoutResult._id } }
      ).catch(() => {});
    }

    // Marketing contact for the buyer (category "order", order stats, order.placed). Runs after
    // the response and can never affect the order. Subscribes the buyer only if they ticked the box.
    const marketingOrderId = String(checkoutResult._id);
    const accountCreated = Boolean(checkoutResult.guestAccount);
    scheduleCapture("order", (m) => m.captureOrderPlaced(marketingOrderId, { optIn: marketingOptIn, ip: ipAddress, accountCreated }));
  }

  return checkoutResult;
}
