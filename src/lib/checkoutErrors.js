import dbConnect from "@/lib/db";
import AbandonedCart from "@/models/AbandonedCart";

/**
 * Why a checkout attempt failed, recorded on the shopper's abandoned-cart snapshot (matched by the
 * checkout page's idempotencyKey = the cart's sessionKey) so staff can see it on Orders › Abandoned
 * Carts ("Why not completed"). Best-effort: never throws, never creates a cart (the page's autosave
 * does that), and never touches updatedAt, which is the cart's "last activity" that recovery emails
 * are timed from.
 *
 * Where each reason comes from:
 *   card_declined  the Stripe webhook (payment_intent.payment_failed), so the server's word, not the browser's
 *   order_refused  /api/checkout turned the order down (e.g. a product is no longer available)
 *   site_error     /api/checkout failed on our side
 *   too_many       /api/checkout rate limit
 *   security       the CAPTCHA was missing or not accepted (server) or not finished (browser)
 *   form           the checkout form had missing or invalid fields (browser)
 *   connection     the order request never completed in the browser
 */

export const CHECKOUT_ERROR_REASONS = {
  card_declined: "Card declined",
  order_refused: "Order refused",
  form: "Form not finished",
  security: "Security check",
  site_error: "Site error",
  connection: "Connection error",
  too_many: "Too many attempts",
};

/** Reasons the browser may report: the ones the server never sees. */
export const BROWSER_REASONS = ["form", "security", "connection"];

const MAX_KEPT = 30;
const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** The payment method's name as staff know it, from the checkout payload. */
export function paymentLabel(body = {}) {
  if (body?.expectedFree === true) return "Free order";
  const m = String(body?.paymentMethod || "");
  if (m === "cod") return "Cash on Delivery";
  if (m === "card") return "Card";
  return m ? clip(m, 40) : "";
}

/**
 * @param {string} sessionKey - the checkout's idempotencyKey
 * @param {{ reason: string, method?: string, message?: string, summary?: string, detail?: string, source?: "server"|"browser" }} entry
 *   message: what the shopper saw · summary: the short line for the list · detail: for staff only
 */
export async function recordCheckoutError(sessionKey, { reason, method = "", message = "", summary = "", detail = "", source = "server" } = {}) {
  try {
    const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
    if (!key || key.length > 120 || !CHECKOUT_ERROR_REASONS[reason]) return false;
    await dbConnect();
    const entry = {
      at: new Date(),
      reason,
      method: clip(method, 40),
      message: clip(message, 300),
      summary: clip(summary, 200),
      detail: clip(detail, 400),
      source: source === "browser" ? "browser" : "server",
    };
    // Raw collection write: Mongoose timestamps would bump updatedAt.
    const res = await AbandonedCart.collection.updateOne(
      { sessionKey: key },
      {
        $push: { checkoutErrors: { $each: [entry], $slice: -MAX_KEPT } },
        $set: { lastError: entry },
        $inc: { errorCount: 1 },
      }
    );
    return res.matchedCount > 0;
  } catch (err) {
    console.error("[checkoutErrors] could not record:", err?.message || err);
    return false;
  }
}
