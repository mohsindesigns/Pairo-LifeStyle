import dbConnect from "@/lib/db";
import MarketingContact from "@/models/MarketingContact";
import Order from "@/models/Order";
import AbandonedCart from "@/models/AbandonedCart";
import { captureContact, logActivities, normalizeEmail } from "./contacts";
import { emitMarketingEvent } from "./events";
import { OPT_IN_TEXT } from "./consent-text";
import { CONSENT_METHODS, SUPPRESSED_STATUSES } from "./sources";
import { formatPriceFixed, normalizeCurrency } from "@/lib/money";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

/** A cart total in a timeline label: "$207.00" (USD, as before) or "Rs 39,200". `currency` = the store currency. */
export function cartLabelMoney(amount, currency = "USD") {
  return normalizeCurrency(currency) === "USD" ? `$${(Number(amount) || 0).toFixed(2)}` : formatPriceFixed(amount, currency);
}

// Lead capture: turns every place a lead or customer appears on the site (forms, sign-ups,
// orders, checkouts) into a MarketingContact with the right category. Called from the routes
// through scheduleCapture() (./capture-hook.js), i.e. after the response, never inline.
// The backfill of existing data lives in ./sync.js and follows the same rules.

// ── shared helpers (also used by sync.js) ──

export const STORE_URL = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || "https://pairolifestyle.com").replace(/\/$/, "");

/** "Ada Lovelace King" -> { firstName: "Ada", lastName: "Lovelace King" } */
export function splitName(full) {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || "", lastName: parts.slice(1).join(" ") };
}

export function round2(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

// The contact-form checkbox gets its own consent method once "contact_form_checkbox" is in
// CONSENT_METHODS (requested from core-a); until then it is recorded as a newsletter-form opt-in
// with the checkbox's own wording. Either way the contact route passes keepSuppressed, so this
// opt-in never lifts an unsubscribe. Checked at call time so the dedicated method is used as
// soon as it exists.
function contactFormMethod() {
  return CONSENT_METHODS.includes("contact_form_checkbox") ? "contact_form_checkbox" : "newsletter_form";
}

/** The wording the opt-in box of `kind` shows (fixed text, see ./consent-text.js). */
export async function shownOptInText(kind) {
  return OPT_IN_TEXT[kind] || OPT_IN_TEXT.newsletter;
}

/**
 * The consent object for captureContact() when the person explicitly opted in: the method, the
 * exact wording they agreed to (shownOptInText, plus an optional detail such as the form's page)
 * and their IP. kind: "checkout" | "signup" | "contact" | "newsletter"
 */
export async function optInConsent(kind, ip, detail) {
  const method = {
    checkout: "checkout_checkbox",
    signup: "signup_checkbox",
    contact: contactFormMethod(),
    newsletter: "newsletter_form",
  }[kind];
  if (!method) throw new Error(`Unknown opt-in kind "${kind}"`);
  const cleanIp = ip && ip !== "unknown" ? String(ip).slice(0, 100) : undefined;
  const shown = await shownOptInText(kind);
  const text = detail ? `${shown} (${String(detail).slice(0, 200)})` : shown;
  return { method, text, ip: cleanIp };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Orders that count as a purchase in a contact's stats: not trashed, not cancelled/refunded, not failed. */
export const COUNTED_ORDER_FILTER = {
  isDeleted: { $ne: true },
  status: { $nin: ["Cancelled", "Refunded"] },
  "payment.status": { $nin: ["Failed", "Refunded", "Cancelled"] },
};

/** What an order contributes to "spent": its total minus any partial refund. */
export const ORDER_NET_EXPR = {
  $max: [0, { $subtract: [{ $ifNull: ["$financials.total", 0] }, { $ifNull: ["$payment.refundedAmount", 0] }] }],
};

// Order emails are stored as typed at checkout (not always lowercased), so match case-insensitively.
function orderEmailMatch(email) {
  return { "customer.email": new RegExp(`^\\s*${escapeRegExp(email)}\\s*$`, "i") };
}

/** Order stats for one email, computed from the Order collection (so it is always exact). */
export async function computeOrderStats(email) {
  const [row] = await Order.aggregate([
    { $match: { ...orderEmailMatch(email), ...COUNTED_ORDER_FILTER } },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        spent: { $sum: ORDER_NET_EXPR },
        firstOrderAt: { $min: "$createdAt" },
        lastOrderAt: { $max: "$createdAt" },
      },
    },
  ]);
  return {
    orders: row?.orders || 0,
    spent: round2(row?.spent || 0),
    firstOrderAt: row?.firstOrderAt || null,
    lastOrderAt: row?.lastOrderAt || null,
  };
}

/** The update that writes `stats` (from computeOrderStats) onto a contact. */
export function orderStatsUpdate(stats) {
  const $set = { "stats.orders": stats.orders, "stats.spent": stats.spent };
  const $unset = {};
  if (stats.firstOrderAt) $set["stats.firstOrderAt"] = stats.firstOrderAt;
  else $unset["stats.firstOrderAt"] = 1;
  if (stats.lastOrderAt) $set["stats.lastOrderAt"] = stats.lastOrderAt;
  else $unset["stats.lastOrderAt"] = 1;
  return Object.keys($unset).length ? { $set, $unset } : { $set };
}

/** Recomputes a contact's order stats from the Order collection (idempotent). No-op without a contact. */
export async function refreshOrderStats(email) {
  const addr = normalizeEmail(email);
  if (!addr) return null;
  await dbConnect();
  const stats = await computeOrderStats(addr);
  await MarketingContact.updateOne({ email: addr }, orderStatsUpdate(stats));
  return stats;
}

// ── form and sign-up leads ──

/**
 * Captures one lead. `consent` only when the person explicitly opted in (see optInConsent).
 * Invalid emails are skipped silently (the forms validate them already).
 * keepSuppressed: an opt-in made outside the newsletter form / preferences page (the contact-form
 * box) never lifts unsubscribed / bounced / complained, whatever consent method records it.
 */
export async function captureLead({ type, refId, label, at, email, firstName, lastName, phone, consent, customerId, keepSuppressed = false }) {
  const addr = normalizeEmail(email);
  if (!addr) return null;
  if (consent && keepSuppressed) {
    await dbConnect();
    const existing = await MarketingContact.findOne({ email: addr }).select("status").lean();
    if (existing && SUPPRESSED_STATUSES.includes(existing.status)) consent = null;
  }
  return captureContact({
    email,
    firstName,
    lastName,
    phone,
    source: { type, refId: refId ? String(refId) : undefined, label, at },
    consent: consent || undefined,
    customerId: customerId || undefined,
  });
}

// ── orders ──

/**
 * A new order: captures the buyer (category `order`, plus `customer` when checkout just created
 * their account), records their opt-in if they ticked the checkout box, recomputes their order
 * stats from the Order collection and, once per order, logs `order_placed` and emits
 * `order.placed` with isFirstOrder. Safe to call twice for the same order.
 *
 * @param {object|string} orderOrId  the order document (or its id); it is re-read from the DB.
 * @param {{ optIn?: boolean, ip?: string, accountCreated?: boolean, emitEvent?: boolean }} options
 */
export async function captureOrderPlaced(orderOrId, { optIn = false, ip, accountCreated = false, emitEvent = true } = {}) {
  await dbConnect();
  const id = orderOrId && typeof orderOrId === "object" ? orderOrId._id : orderOrId;
  if (!id) return null;
  const order = await Order.findById(id)
    .select("orderNumber customer shippingAddress financials createdAt isDeleted idempotencyKey marketingOptIn")
    .lean();
  if (!order || order.isDeleted) return null;
  const email = normalizeEmail(order.customer?.email);
  if (!email) return null;

  const refId = String(order._id);
  const { firstName, lastName } = splitName(order.shippingAddress?.fullName);
  const customerId = order.customer?.userId || undefined;
  const ticked = optIn === true || order.marketingOptIn === true;

  const { contact } = await captureContact({
    email,
    firstName,
    lastName,
    phone: order.shippingAddress?.phone,
    source: { type: "order", refId, label: `Order ${order.orderNumber}`, at: order.createdAt },
    consent: ticked ? await optInConsent("checkout", ip && ip !== "unknown" ? ip : order.customer?.ipAddress) : undefined,
    customerId,
  });

  if (accountCreated && customerId) {
    await captureContact({
      email,
      source: { type: "customer", refId: String(customerId), label: "Account created at checkout", at: order.createdAt },
      customerId,
    });
  }

  // This checkout finished, so its autosaved cart is not an abandoned checkout any more.
  if (order.idempotencyKey) {
    const cart = await AbandonedCart.findOne({ sessionKey: order.idempotencyKey }).select("_id").lean();
    if (cart) {
      const cartRef = String(cart._id);
      await MarketingContact.updateMany(
        { sources: { $elemMatch: { type: "abandoned_cart", refId: cartRef } } },
        { $pull: { sources: { type: "abandoned_cart", refId: cartRef } } }
      );
    }
  }

  // Once per order (core-a's orderRefs list), then stats straight from the Order collection.
  const claim = await MarketingContact.updateOne(
    { _id: contact._id, orderRefs: { $ne: refId } },
    { $push: { orderRefs: { $each: [refId], $slice: -1000 } } }
  );
  const stats = await computeOrderStats(email);
  await MarketingContact.updateOne({ _id: contact._id }, orderStatsUpdate(stats));
  if (claim.modifiedCount !== 1) return { contact, counted: false, stats };

  const prior = await Order.countDocuments({
    ...orderEmailMatch(email),
    ...COUNTED_ORDER_FILTER,
    _id: { $ne: order._id },
    createdAt: { $lt: order.createdAt },
  });
  const isFirstOrder = prior === 0;
  const total = round2(order.financials?.total);
  await logActivities([
    { contactId: contact._id, type: "order_placed", data: { refId, orderNumber: order.orderNumber, total, isFirstOrder }, at: order.createdAt },
  ]);
  const fresh = (await MarketingContact.findById(contact._id).lean()) || contact;
  if (emitEvent) {
    await emitMarketingEvent("order.placed", {
      contact: fresh,
      order: { refId, number: order.orderNumber, total, currency: order.financials?.currency || "USD", at: order.createdAt },
      isFirstOrder,
    });
  }
  return { contact: fresh, counted: true, isFirstOrder, stats };
}

// ── abandoned checkouts ──

/**
 * Called after every checkout autosave. The first time a cart carries a valid email it captures
 * the shopper (category `abandoned_cart`) and emits `cart.abandoned` once. If the shopper then
 * corrects the email on the same cart, the corrected address is captured once too (the
 * automation re-checks the cart's current email and status before each step).
 * The claim marker lives on the cart document (raw collection write: it does not touch
 * updatedAt, which the built-in recovery email uses to measure the quiet period).
 */
export async function captureAbandonedCart(sessionKey) {
  if (!sessionKey) return null;
  await dbConnect();
  const cart = await AbandonedCart.findOne({ sessionKey: String(sessionKey) }).lean();
  if (!cart || cart.status !== "active") return null;
  const email = normalizeEmail(cart.contact?.email);
  if (!email) return null;

  const claim = await AbandonedCart.collection.updateOne(
    { _id: cart._id, status: "active", marketingCapturedEmail: { $ne: email } },
    { $set: { marketingCapturedEmail: email, marketingCapturedAt: new Date() } }
  );
  if (claim.modifiedCount !== 1) return null;

  const fromAddress = splitName(cart.shippingAddress?.fullName);
  const items = (cart.items || []).map((i) => ({
    productId: i.productId ? String(i.productId) : null,
    name: i.name || "",
    image: i.image || "",
    price: round2(i.price),
    quantity: Number(i.quantity) || 1,
  }));
  const total = round2(cart.cartTotal || cart.cartSubtotal);
  const { contact } = await captureContact({
    email,
    firstName: cart.contact?.firstName || fromAddress.firstName,
    lastName: cart.contact?.lastName || fromAddress.lastName,
    phone: cart.contact?.phone || cart.shippingAddress?.phone,
    source: {
      type: "abandoned_cart",
      refId: String(cart._id),
      label: `Checkout started: ${items.length} item${items.length === 1 ? "" : "s"}, ${cartLabelMoney(total, await getStoreCurrency())}`,
    },
  });

  await emitMarketingEvent("cart.abandoned", {
    contact,
    cart: { id: String(cart._id), total, items, recoveryUrl: `${STORE_URL}/cart` },
  });
  return { contact, cartId: String(cart._id) };
}
