// How far a shopper got on the way to an order, for Orders › Abandoned Carts ("Stopped at") and
// the visitor-journey drawer (src/components/admin/VisitorJourneyDrawer.js). Client-safe.
//
// The steps, in order. "Stopped at" is the first step not completed: a shopper who entered the
// shipping address but never paid stopped at Payment. Only a placed order is "Converted".

export const JOURNEY_STEPS = [
  { key: "product", short: "Product", long: "Viewed product" },
  { key: "cart", short: "Cart", long: "Added to cart" },
  { key: "checkout", short: "Checkout", long: "Started checkout" },
  { key: "shipping", short: "Shipping", long: "Entered shipping" },
  { key: "payment", short: "Payment", long: "Payment" },
  { key: "ordered", short: "Ordered", long: "Ordered" },
];
const ORDERED = 5;
const PAYMENT = 4;
const SHIPPING = 3;
const CHECKOUT = 2;
const CART = 1;

/** The "Stopped at" filter on the carts list: its options, in step order. */
export const STOP_FILTERS = ["cart", "checkout", "shipping", "payment"];

// Why an attempt failed (src/lib/checkoutErrors.js), in words for a sentence.
const ERROR_WORDS = {
  card_declined: "card declined",
  order_refused: "order refused",
  form: "form not finished",
  security: "security check not passed",
  site_error: "site error",
  connection: "connection error",
  too_many: "too many attempts",
};
export const errorWords = (reason) => ERROR_WORDS[reason] || "an error";

const filled = (v) => typeof v === "string" && v.trim() !== "";
const hasItems = (cart) => Array.isArray(cart?.items) && cart.items.length > 0;
const hasEmail = (cart) => filled(cart?.contact?.email);
const hasAddress = (cart) => filled(cart?.shippingAddress?.street);
const hasError = (cart) => (cart?.errorCount || (cart?.checkoutErrors || []).length) > 0;

function daysBetween(a, b) {
  const day = (d) => { const x = new Date(d); return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()); };
  return Math.round((day(b) - day(a)) / 86400000);
}

/**
 * Where an abandoned cart stopped, from the cart alone (the list does not load journeys).
 * Returns { index, key, short, ordered, error, line }: index is the step it stopped at (ORDERED
 * when an order was placed); line is the few words under it on the list.
 */
export function cartStop(cart) {
  if (cart?.status === "recovered") {
    const days = daysBetween(cart.createdAt, cart.reminderRecovery?.at || cart.updatedAt);
    const line = days <= 0 ? "Ordered the same day" : days === 1 ? "Came back next day" : `Came back ${days} days later`;
    return { index: ORDERED, ...pick(ORDERED), ordered: true, error: false, line };
  }
  if (hasError(cart)) {
    const reason = cart.lastError?.reason || (cart.checkoutErrors || []).at(-1)?.reason;
    return { index: PAYMENT, ...pick(PAYMENT), ordered: false, error: true, line: `Pressed Pay, ${errorWords(reason)}` };
  }
  if (!hasItems(cart)) return { index: CART, ...pick(CART), ordered: false, error: false, line: "Emptied the cart" };
  if (!hasEmail(cart)) return { index: CHECKOUT, ...pick(CHECKOUT), ordered: false, error: false, line: "Opened checkout, no details" };
  if (!hasAddress(cart)) return { index: SHIPPING, ...pick(SHIPPING), ordered: false, error: false, line: "Gave email, no address" };
  return { index: PAYMENT, ...pick(PAYMENT), ordered: false, error: false, line: "Entered shipping, never paid" };
}

function pick(i) {
  const s = JOURNEY_STEPS[i];
  return { key: s.key, short: s.short };
}

/** The Mongo filter for the list's "Stopped at" filter, matching cartStop() above. */
export function stopQuery(stop) {
  const notOrdered = { status: { $ne: "recovered" } };
  const noError = { $or: [{ errorCount: { $exists: false } }, { errorCount: { $lte: 0 } }] };
  const items = { "items.0": { $exists: true } };
  const email = { "contact.email": { $nin: ["", null] } };
  const noEmail = { $or: [{ "contact.email": { $exists: false } }, { "contact.email": { $in: ["", null] } }] };
  const address = { "shippingAddress.street": { $nin: ["", null] } };
  const noAddress = { $or: [{ "shippingAddress.street": { $exists: false } }, { "shippingAddress.street": { $in: ["", null] } }] };
  switch (stop) {
    case "cart": return { $and: [notOrdered, noError, { "items.0": { $exists: false } }] };
    case "checkout": return { $and: [notOrdered, noError, items, noEmail] };
    case "shipping": return { $and: [notOrdered, noError, items, email, noAddress] };
    case "payment": return { $and: [notOrdered, { $or: [{ errorCount: { $gt: 0 } }, { $and: [items, email, address] }] }] };
    default: return null;
  }
}

/**
 * The visitor's progress, from their journey (events of every session, oldest first) and, when
 * there is one, the abandoned cart. Returns
 *   { index, ordered, error, times: [Date|null × 6], pressedPay, emptied, payment, lastError }
 * index: the step they stopped at (ORDERED when they placed an order); times: when each step was
 * first reached (null when unknown); payment: the last payment method they picked or paid with.
 */
export function journeyProgress(events = [], cart = null) {
  const first = (name) => events.find((e) => e.name === name)?.createdAt || null;
  const firstField = (re) => events.find((e) => e.name === "field_interaction" && e.filled && re.test(e.fieldName || ""))?.createdAt || null;
  const lastOf = (name) => [...events].reverse().find((e) => e.name === name) || null;

  const times = [
    first("view_item"),
    first("add_to_cart"),
    first("begin_checkout") || cart?.createdAt || null,
    firstField(/^(street|city|zip)$/i) || (hasAddress(cart) ? cart.updatedAt : null),
    first("add_payment_info"),
    first("purchase") || (cart?.status === "recovered" ? (cart.reminderRecovery?.at || cart.updatedAt) : null),
  ];
  const reached = times.map(Boolean);
  if (cart) {
    reached[CHECKOUT] = true;
    if (hasItems(cart)) reached[CART] = true;
    if (hasAddress(cart)) reached[SHIPPING] = true;
  }

  const pay = lastOf("add_payment_info");
  const choice = lastOf("checkout_choice");
  const errors = cart?.checkoutErrors || [];
  const lastError = errors.length ? errors[errors.length - 1] : null;
  const ordered = reached[ORDERED];
  const pressedPay = Boolean(pay) || errors.length > 0;

  // Same rules as cartStop(): checkout counts as done once an email is given, shipping once the
  // address is, payment only with an order.
  const gaveEmail = hasEmail(cart) || Boolean(firstField(/^email$/i));
  let index;
  if (ordered) index = ORDERED;
  else if (pressedPay || reached[SHIPPING]) index = PAYMENT;
  else if (cart && !hasItems(cart)) index = CART;
  else if (gaveEmail) index = SHIPPING;
  else if (reached[CHECKOUT] || reached[CART]) index = CHECKOUT;
  else if (reached[0]) index = CART;
  else index = 0;
  return {
    index,
    ordered,
    error: !ordered && lastError != null,
    times,
    pressedPay,
    emptied: Boolean(cart) && !hasItems(cart) && !ordered,
    payment: pay?.payment_type || choice?.variant || lastError?.method || "",
    lastError,
  };
}

/** The sentence under "Stopped at: …" in the drawer. Plain text; `bold` marks words to emphasise. */
export function progressSentence(p, { orderNumber } = {}) {
  if (p.ordered) return [{ text: orderNumber ? `Placed order #${orderNumber}.` : "Placed an order." }];
  if (p.index === PAYMENT && p.error) {
    const e = p.lastError;
    return [
      { text: "Pressed " }, { text: "Pay", bold: true },
      { text: e.method ? ` with ${e.method}` : "" },
      { text: `, then stopped after ${errorWords(e.reason)}` },
      { text: e.message ? `: “${e.message}”` : "." },
    ];
  }
  if (p.index === PAYMENT && p.pressedPay) {
    return [{ text: "Pressed " }, { text: "Pay", bold: true }, { text: p.payment ? ` with ${p.payment}` : "" }, { text: " but no order was placed. No error was shown." }];
  }
  if (p.index === PAYMENT) {
    return [
      { text: "Entered the shipping address" },
      ...(p.payment ? [{ text: ", chose " }, { text: p.payment, bold: true }] : []),
      { text: ", then left without pressing " }, { text: "Pay", bold: true }, { text: ". No error was shown." },
    ];
  }
  if (p.index === SHIPPING) return [{ text: "Gave an email address, then left before entering the shipping address." }];
  if (p.index === CHECKOUT) return [{ text: "Opened checkout, then left before entering any details." }];
  if (p.index === CART && p.emptied) return [{ text: "Emptied the cart at checkout, then left." }];
  if (p.index === CART) return [{ text: "Viewed a product, then left without adding it to the cart." }];
  return [{ text: "Browsed the site without viewing a product." }];
}

/** "on the payment step. Pay was never pressed." — the end of the "Left the site here" line. */
export function leftSiteLine(p, exitPath) {
  if (p.index >= CHECKOUT && !p.ordered) {
    const step = JOURNEY_STEPS[p.index].long.toLowerCase();
    const tail = p.error ? `The last try failed: ${errorWords(p.lastError?.reason)}.`
      : p.pressedPay ? "Pay was pressed but no order was placed."
      : p.index === PAYMENT ? "Pay was never pressed."
      : "";
    return `on the ${step} step.${tail ? ` ${tail}` : ""}`;
  }
  return exitPath ? `on ${exitPath}.` : "";
}

/**
 * The events that tell this cart's story: from the start of the visit the cart was filled in on
 * (analyticsSessionId, else 15 minutes before the cart was saved), without "purchase" events, so
 * an order from another visit never makes this cart look converted. Whether this cart turned into
 * an order is the cart's own status (recovered). `sessions`: [{ sessionId, startedAt }].
 */
export function cartScopedEvents(events, cart, sessions = []) {
  if (!cart) return events;
  const own = sessions.find((s) => s.sessionId && s.sessionId === cart.analyticsSessionId);
  const start = own ? new Date(own.startedAt).getTime() : new Date(cart.createdAt).getTime() - 15 * 60000;
  return events.filter((e) => e.name !== "purchase" && new Date(e.createdAt).getTime() >= start);
}
