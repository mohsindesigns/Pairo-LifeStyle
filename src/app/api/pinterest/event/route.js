import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { BOT_PATTERN } from "@/lib/analyticsDimensions";
import { CART_EVENTS, pinterestMatchFromRequest, pinterestRequestContext, sendPinterestCartEvent } from "@/lib/pinterestCapi";

const num = (v, max) => Math.min(max, Math.max(0, Number(v) || 0));

/**
 * The server copy (Conversions API) of an add-to-cart / checkout-started event the Pinterest tag also sends from the
 * browser, with the same event id so Pinterest counts them once. Customer details come from the shopper's own cookies.
 */
export async function POST(req) {
  const clientUserAgent = req.headers.get("user-agent") || "";
  if (BOT_PATTERN.test(clientUserAgent)) return NextResponse.json({ ok: true, skipped: "bot" });
  const rate = await checkRateLimit(req, { limit: 60, window: 60, keyPrefix: "PINTEREST_EVENT" });
  if (!rate.success) return NextResponse.json({ ok: false }, { status: 429 });

  const { declined, ...context } = pinterestRequestContext(req);
  if (declined) return NextResponse.json({ ok: true, skipped: "declined" });

  const body = await req.json().catch(() => null);
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 50).map((i) => ({
    id: String(i?.id || "").slice(0, 64),
    name: String(i?.name || "").slice(0, 200),
    price: num(i?.price, 100000),
    quantity: num(i?.quantity, 999) || 1,
  }));
  if (!Object.hasOwn(CART_EVENTS, String(body?.event)) || !/^evt_[\w-]{6,80}$/.test(String(body?.eventId || "")) || !items.length) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  await dbConnect();
  const sent = await sendPinterestCartEvent(body.event, {
    eventId: body.eventId,
    items,
    value: num(body.value, 1000000),
    currency: /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD",
    path: typeof body.path === "string" && /^\/(?!\/)/.test(body.path) ? body.path.slice(0, 300) : "/",
  }, {
    ...context,
    match: pinterestMatchFromRequest(req),
    clientIp: getClientIp(req),
    clientUserAgent,
  });
  return NextResponse.json({ ok: sent }, { status: sent ? 200 : 400 });
}
