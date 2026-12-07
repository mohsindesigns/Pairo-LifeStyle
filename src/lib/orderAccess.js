import crypto from "crypto";

// Who may open an order's tracking page (/order-tracking/<id>): the link carries a key made from
// the order id and the server secret, so knowing (or guessing) an order id is not enough to read
// the buyer's name and address. Checkout, Track order (after the email check) and the shipment
// email hand out links with the key; the signed-in owner and staff need no key.

function secret() {
  const s = process.env.ORDER_LINK_SECRET || process.env.NEXTAUTH_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("NEXTAUTH_SECRET is not set");
    return "dev-order-link-secret";
  }
  return s;
}

/** The key for one order's tracking link (32 hex characters). */
export function orderTrackingKey(orderId) {
  return crypto.createHmac("sha256", secret()).update(`order-tracking:${String(orderId)}`).digest("hex").slice(0, 32);
}

export function isValidOrderTrackingKey(orderId, key) {
  if (typeof key !== "string" || key.length !== 32) return false;
  const want = Buffer.from(orderTrackingKey(orderId));
  const got = Buffer.from(key);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** "/order-tracking/<id>?k=<key>" */
export function orderTrackingPath(orderId) {
  return `/order-tracking/${String(orderId)}?k=${orderTrackingKey(orderId)}`;
}
