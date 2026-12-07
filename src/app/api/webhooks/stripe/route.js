import dbConnect from "@/lib/db";
import stripe from "@/lib/stripe";
import { fulfillSucceededPaymentIntent, fulfillPaymentLinkSession } from "@/lib/stripeFulfillment";
import { getContextLogger, LogCategory } from "@/lib/logger";
import { syncStripeChargeRefund } from "@/lib/refunds/service";
import { NextResponse } from "next/server";
import { recordCheckoutError } from "@/lib/checkoutErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "insufficient_funds" → "Insufficient funds"
const words = (code) => String(code || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

async function handlePaymentFailed(paymentIntent, log) {
  const err = paymentIntent.last_payment_error || {};
  log.warn({ paymentIntentId: paymentIntent.id, error: err.message }, "PaymentIntent failed");

  // Why the card was refused, on the shopper's abandoned cart (Orders › Abandoned Carts › Why not completed).
  // The PaymentIntent carries the checkout's idempotencyKey, which is the cart's sessionKey.
  const sessionKey = paymentIntent.metadata?.idempotencyKey;
  if (!sessionKey) return;
  const pm = err.payment_method || {};
  const card = pm.card ? [words(pm.card.brand), pm.card.last4 ? `•••• ${pm.card.last4}` : ""].filter(Boolean).join(" ") : "";
  const declined = err.type === "card_error" || err.code === "payment_intent_authentication_failure";
  await recordCheckoutError(sessionKey, {
    reason: declined ? "card_declined" : "site_error",
    method: pm.type && pm.type !== "card" ? words(pm.type) : "Card",
    message: err.message || "Your payment was not accepted.",
    summary: words(err.decline_code || err.code) || "",
    detail: ["Stripe", err.code, err.decline_code, card].filter(Boolean).join(" · "),
  });
}

export async function POST(req) {
  const log = getContextLogger(req.headers.get("x-correlation-id") || crypto.randomUUID(), { path: '/api/webhooks/stripe' });

  const signature = req.headers.get("stripe-signature");
  const rawBody = await req.text();

  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    log.error({ category: LogCategory.CHECKOUT_TRANSACTION, error: error.message }, "Webhook signature verification failed");
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    await dbConnect();

    switch (event.type) {
      case 'payment_intent.succeeded':
        await fulfillSucceededPaymentIntent(event.data.object, log);
        break;
      case 'payment_intent.payment_failed':
        await handlePaymentFailed(event.data.object, log);
        break;
      case 'checkout.session.completed':
        // Only relevant for admin-generated Stripe Payment Links (Custom Orders).
        // Regular cart checkout is fulfilled via payment_intent.succeeded instead.
        await fulfillPaymentLinkSession(event.data.object, log);
        break;
      case 'charge.refunded':
        // Refunds made in the Stripe dashboard instead of the admin order page.
        await syncStripeChargeRefund(event.data.object, log);
        break;
      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    log.error({ category: LogCategory.CHECKOUT_TRANSACTION, error: error.message, eventType: event.type }, "Webhook handling failed");
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 });
  }
}
