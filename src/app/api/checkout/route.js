import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import { getContextLogger, LogCategory } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createOrderFromCheckoutPayload } from "@/lib/checkoutFulfillment";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { sanitizeText, sanitizeObject } from "@/lib/sanitize";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { recordCheckoutError, paymentLabel } from "@/lib/checkoutErrors";
import { orderTrackingKey } from "@/lib/orderAccess";
import { pinterestRequestContext } from "@/lib/pinterestCapi";

// Errors from our own code or the database (not a problem with the shopper's order): "Site error"
// on Orders › Abandoned Carts. Anything else (stock, prices, promo, address…) is "Order refused".
const SITE_ERROR_NAMES = /^(Mongo|Mongoose|MongoServer|CastError|ValidationError|VersionError|TypeError|ReferenceError|SyntaxError|RangeError)/;
const isSiteError = (error) => SITE_ERROR_NAMES.test(String(error?.name || "")) || error?.code === 11000;

export async function POST(req) {
  const correlationId = req.headers.get("x-correlation-id") || crypto.randomUUID();
  const log = getContextLogger(correlationId, { path: '/api/checkout' });
  const ip = getClientIp(req);

  // 1. Rate Limiting (10 checkouts per minute per IP)
  const rateCheck = await checkRateLimit(req, { limit: 10, window: 60, keyPrefix: "CHECKOUT" });
  const rawBody = await req.json().catch(() => ({}));
  const { turnstileToken } = rawBody;

  // Why an attempt failed goes on the shopper's abandoned cart (Orders › Abandoned Carts › Why not completed).
  const sessionKey = typeof rawBody.idempotencyKey === "string" ? rawBody.idempotencyKey : "";
  // This route places Cash on Delivery and free orders only (cards are paid through Stripe).
  const method = paymentLabel({
    paymentMethod: rawBody.paymentMethod || "cod",
    expectedFree: rawBody.expectedFree === true || Number(rawBody.financials?.total) <= 0,
  });
  const fail = (reason, message, extra = {}) => recordCheckoutError(sessionKey, { reason, method, message, ...extra });

  if (!rateCheck.success) {
    const message = `Too many checkout requests. Please wait ${rateCheck.resetIn} seconds before trying again.`;
    await fail("too_many", message, { detail: "Blocked by the limit of 10 checkout tries a minute" });
    return NextResponse.json({ error: message }, { status: 429 });
  }

  // A repeat of a checkout that already produced an order (a double tap, or a retry after the response was lost on a flaky
  // mobile connection) must return that order. It is answered before the captcha check, because the first request already
  // used up the captcha token, so the retry would otherwise be refused as a failed security check for an order that exists.
  if (typeof rawBody.idempotencyKey === "string" && rawBody.idempotencyKey) {
    try {
      await dbConnect();
      const earlier = await Order.findOne({ idempotencyKey: rawBody.idempotencyKey }).select("orderNumber").lean();
      if (earlier) return NextResponse.json({ success: true, orderNumber: earlier.orderNumber, orderId: earlier._id, trackingKey: orderTrackingKey(earlier._id) });
    } catch {
      // fall through to the normal path
    }
  }

  // 2. Cloudflare Turnstile Verification
  const turnstileCheck = await verifyTurnstileToken(turnstileToken, ip);
  if (!turnstileCheck.success) {
    const message = turnstileCheck.error || "Security check failed. Please complete the captcha.";
    await fail("security", message, { detail: turnstileToken ? "The security check answer was not accepted" : "Sent without a security check answer" });
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const body = sanitizeObject(rawBody);

  const MAX_RETRIES = 3;
  let attempt = 0;

  const { idempotencyKey } = body;

  while (attempt < MAX_RETRIES) {
    try {
      log.info({ category: LogCategory.CHECKOUT_TRANSACTION, attempt: attempt + 1 }, "Processing checkout attempt");
      await dbConnect();

      const authSession = await getServerSession(authOptions);
      const orderUserId = authSession?.user?.id || null;
      const checkoutEmail = (body.customerEmail || authSession?.user?.email || "").trim().toLowerCase();

      if (idempotencyKey) {
        const existingOrder = await Order.findOne({ idempotencyKey });
        if (existingOrder) {
          log.warn({ idempotencyKey, orderNumber: existingOrder.orderNumber }, "Idempotency hit");
          return NextResponse.json({ success: true, orderNumber: existingOrder.orderNumber, orderId: existingOrder._id, trackingKey: orderTrackingKey(existingOrder._id) });
        }
      }

      // A product the admin moved to the Trash (or turned back into a Draft) can't be ordered, even from a stale cart.
      // (Checked here, before any payment, not in the shared fulfilment used after Stripe pays.)
      const cartIds = (Array.isArray(body.items) ? body.items : []).map((i) => i?.id || i?._id).filter(Boolean);
      if (cartIds.length) {
        const trashed = await Product.findOne({ _id: { $in: cartIds }, $or: [{ isDeleted: true }, { status: "Draft" }] }).select("name").lean().catch(() => null);
        if (trashed) {
          const message = `${trashed.name || "A product in your cart"} is no longer available.`;
          await fail("order_refused", message, { summary: message });
          return NextResponse.json({ error: message }, { status: 400 });
        }
      }

      const checkoutResult = await createOrderFromCheckoutPayload(body, {
        orderUserId,
        checkoutEmail,
        isGuestSession: !orderUserId,
        ipAddress: getClientIp(req),
        clientUserAgent: req.headers.get("user-agent") || null,
        pinterest: pinterestRequestContext(req),
      });

      if (checkoutResult) {
        log.info({ orderNumber: checkoutResult.orderNumber }, "Checkout success");
        return NextResponse.json({ success: true, orderNumber: checkoutResult.orderNumber, orderId: checkoutResult._id, trackingKey: orderTrackingKey(checkoutResult._id) });
      }

    } catch (error) {
      attempt++;
      const isTransient = error.name === 'MongoServerError' && error.code === 112;

      if (isTransient && attempt < MAX_RETRIES) {
        const delay = Math.pow(2, attempt) * 100;
        log.warn({ attempt, delay }, "Write conflict detected. Retrying...");
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }

      // Duplicate key = this idempotencyKey was already turned into an order by a racing
      // or double-clicked request. The order exists and is correct — return it as success
      // instead of showing the customer a scary duplicate-key error.
      if (error.code === 11000 && idempotencyKey) {
        const existingOrder = await Order.findOne({ idempotencyKey }).catch(() => null);
        if (existingOrder) {
          log.warn({ idempotencyKey, orderNumber: existingOrder.orderNumber }, "Duplicate submit resolved to existing order");
          return NextResponse.json({ success: true, orderNumber: existingOrder.orderNumber, orderId: existingOrder._id, trackingKey: orderTrackingKey(existingOrder._id) });
        }
      }

      // A discount the shopper was shown can't be used any more (usage limit reached / already used since the cart was
      // priced): nothing was charged or created. Send the new total so they can review it and confirm by ordering again.
      if (error?.priceChanged) {
        log.warn({ category: LogCategory.CHECKOUT_TRANSACTION, error: error.message }, "Checkout total changed; asking the shopper to confirm");
        await fail("order_refused", error.message);
        return NextResponse.json({
          error: error.message,
          priceChanged: true,
          notices: error.notices || [],
          total: error.total,
          discountTotal: error.discountTotal,
        }, { status: 409 });
      }

      log.error({ category: LogCategory.CHECKOUT_TRANSACTION, error: error.message }, "Checkout failed");
      if (isSiteError(error)) await fail("site_error", error.message, { detail: `Server error (${error.name || "Error"}): ${error.message || "unknown"}` });
      else await fail("order_refused", error.message);
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }

  await fail("site_error", "Max retries exceeded", { detail: "The database was busy (write conflicts) on 3 tries in a row" });
  return NextResponse.json({ error: "Max retries exceeded" }, { status: 503 });
}
