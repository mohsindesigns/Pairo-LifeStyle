import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import AbandonedCart from "@/models/AbandonedCart";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { resolveIpLocation } from "@/lib/geoIp";
import { recordCheckoutError, BROWSER_REASONS } from "@/lib/checkoutErrors";
import { scheduleCapture } from "@/lib/marketing/capture-hook";

/**
 * Autosaves a snapshot of an in-progress checkout (cart + whatever contact/shipping fields
 * the shopper has typed so far) so the admin can see — and potentially follow up on — a real
 * cart abandonment, not just an empty analytics number. Called on a debounce from the
 * checkout page once the shopper has started entering contact details; upserts by
 * `sessionKey` (the page's idempotencyKey) so one visit produces one evolving record.
 */
export async function POST(req) {
  try {
    // The checkout page debounces autosave calls to one per 2s, so continuous form-filling for
    // over a minute could brush right up against a tight limit — give it headroom.
    const rateCheck = await checkRateLimit(req, { limit: 60, window: 90, keyPrefix: "ABANDONED_CART" });
    if (!rateCheck.success) {
      return NextResponse.json({ success: false }, { status: 429 });
    }

    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const { sessionKey, items, cartSubtotal, cartTotal, contact, shippingAddress } = body;

    // A plain id string only: an object such as {"$ne": null} would match (and overwrite) some
    // other shopper's cart.
    if (typeof sessionKey !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(sessionKey)) {
      return NextResponse.json({ error: "sessionKey is required" }, { status: 400 });
    }

    // A failed checkout attempt the server never saw (form errors, an unfinished security check,
    // a dropped connection): recorded on this cart, the snapshot itself left as it is.
    if (body.checkoutError) {
      const e = body.checkoutError;
      if (!BROWSER_REASONS.includes(e?.reason)) return NextResponse.json({ error: "Unknown reason" }, { status: 400 });
      await recordCheckoutError(String(sessionKey), {
        reason: e.reason,
        method: e.method,
        message: e.message,
        summary: e.summary,
        detail: e.detail,
        source: "browser",
      });
      return NextResponse.json({ success: true });
    }

    // The shopper's journey ids (siteAnalytics.getAnalyticsIds). Once linked, a later save without
    // them (tracking switched off mid-checkout) keeps the link; "none" only marks a cart never linked.
    const ID_RE = /^[a-zA-Z0-9-]{8,64}$/;
    const analytics = body.analytics && typeof body.analytics === "object" ? body.analytics : null;
    const journeySet = analytics && ID_RE.test(String(analytics.visitorId || ""))
      ? {
        visitorId: String(analytics.visitorId),
        journey: "linked",
        ...(ID_RE.test(String(analytics.sessionId || "")) ? { analyticsSessionId: String(analytics.sessionId) } : {}),
      }
      : null;

    const ipAddress = getClientIp(req);
    const userAgent = req.headers.get("user-agent") || "";

    // Look the IP up once per visit (not on every autosave): only when this cart has no location for this address yet.
    let ipLocation = null;
    if (ipAddress && ipAddress !== "unknown") {
      const known = await AbandonedCart.findOne({ sessionKey }).select("ipAddress ipLocation").lean();
      const alreadyResolved = known?.ipAddress === ipAddress && known?.ipLocation?.country;
      if (!alreadyResolved) {
        const found = await resolveIpLocation(ipAddress).catch(() => null);
        if (found) { const { ip: _ip, ...details } = found; ipLocation = details; }
      }
    }

    // Match on sessionKey ALONE, not also status: "active" — if the order already completed
    // in the brief window before this debounced autosave landed (status is now "recovered"),
    // filtering on status too would miss the existing doc and upsert would try to INSERT a
    // second document with the same sessionKey, colliding with its unique index and throwing
    // on what should be a harmless no-op. status/orderId are never touched here — only
    // checkoutFulfillment.js's recovery update owns that transition.
    await AbandonedCart.findOneAndUpdate(
      { sessionKey },
      {
        $set: {
          items: Array.isArray(items) ? items.slice(0, 50).map(i => ({
            productId: i.id || i._id || i.productId || undefined,
            name: i.name,
            image: i.image,
            price: i.price,
            quantity: i.quantity,
            selectedOptions: i.selectedOptions || null,
            // Lines with measurements / picked gift items cannot be rebuilt from a recovery link (see /api/checkout/recover).
            custom: !!(i.madeToMeasure?.enabled || i.corporateGifting?.enabled),
          })) : [],
          cartSubtotal: Number(cartSubtotal) || 0,
          cartTotal: Number(cartTotal) || 0,
          contact: {
            email: contact?.email || "",
            firstName: contact?.firstName || "",
            lastName: contact?.lastName || "",
            phone: contact?.phone || "",
          },
          shippingAddress: {
            fullName: shippingAddress?.fullName || "",
            street: shippingAddress?.street || "",
            city: shippingAddress?.city || "",
            state: shippingAddress?.state || "",
            zip: shippingAddress?.zip || "",
            country: shippingAddress?.country || "",
            phone: shippingAddress?.phone || "",
          },
          ipAddress,
          ...(ipLocation ? { ipLocation } : {}),
          userAgent,
          ...(journeySet || {}),
        },
        ...(journeySet ? {} : { $setOnInsert: { journey: "none" } }),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Marketing (after the response): the first time this cart carries an email, capture the
    // shopper as an abandoned-checkout lead and emit cart.abandoned once (see captureAbandonedCart).
    if (typeof contact?.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact.email.trim())) {
      scheduleCapture("abandoned checkout", (m) => m.captureAbandonedCart(sessionKey));
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    // Never let an autosave failure interrupt checkout — this is a best-effort admin
    // convenience, not part of the purchase flow itself.
    console.error("[Abandoned Cart Autosave Error]", error);
    return NextResponse.json({ success: false }, { status: 200 });
  }
}
