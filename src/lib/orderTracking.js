// Order tracking, courier style: the five steps the customer sees (/order-tracking/<id>), how each
// order status maps onto them, the carriers staff pick on the Edit order screen ("Shipment
// tracking" box) and their tracking links. Pure functions only: used by the tracking API, the
// admin shipment route, the shipment email and both pages.
//
// The parcel lives in order.tracking: { number, carrier, url, updatedAt } (also written by the
// CRM) plus shippedAt, estimatedDelivery and emailedAt. `carrier` is the carrier's name as the
// customer reads it: one of the known carriers below, or whatever name was typed / sent by the CRM.

/** Carriers staff can choose. `url` + the tracking number is the carrier's own tracking page. */
export const SHIPMENT_CARRIERS = {
  USPS: { name: "USPS", url: "https://tools.usps.com/go/TrackConfirmAction?tLabels=" },
  UPS: { name: "UPS", url: "https://www.ups.com/track?tracknum=" },
  FedEx: { name: "FedEx", url: "https://www.fedex.com/fedextrack/?trknbr=" },
  DHL: { name: "DHL", url: "https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=" },
  Other: { name: "", url: "" },
};
const KNOWN_CARRIERS = ["USPS", "UPS", "FedEx", "DHL"];

/** The carrier choice for a stored name: a known carrier (any case, "DHL Express" too), else "Other". */
export function carrierChoice(name) {
  const n = String(name || "").trim().toLowerCase();
  if (!n) return "";
  return KNOWN_CARRIERS.find((k) => n === k.toLowerCase() || n.startsWith(`${k.toLowerCase()} `)) || "Other";
}

/** The carrier's own tracking page for a stored name and number ("" when there is none). */
export function trackingUrlFor(name, number) {
  const key = carrierChoice(name);
  return key && key !== "Other" ? carrierTrackingUrl(key, number) : "";
}
export const SHIPMENT_CARRIER_KEYS = Object.keys(SHIPMENT_CARRIERS);

/** "9400 1118 9922…" as typed: spaces are ignored. */
export function normalizeTrackingNumber(raw) {
  return String(raw ?? "").replace(/\s+/g, "");
}

/** Letters, digits and dashes, 4 to 40 of them. */
export function isValidTrackingNumber(number) {
  return /^[A-Za-z0-9-]{4,40}$/.test(number);
}

/** The carrier's tracking page for a known carrier, "" for Other or without a number. */
export function carrierTrackingUrl(carrier, number) {
  const c = SHIPMENT_CARRIERS[carrier];
  const n = normalizeTrackingNumber(number);
  if (!c?.url || !n) return "";
  return c.url + encodeURIComponent(n);
}

/** A link typed for "Other": only an absolute https:// address. Returns the cleaned URL or "". */
export function cleanHttpsUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s.length > 500) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname ? u.href : "";
  } catch {
    return "";
  }
}

/** The number in groups of four, as printed on a label: "9400 1118 9922 3456 7890 12". */
export function formatTrackingNumber(number) {
  return normalizeTrackingNumber(number).replace(/(.{4})(?=.)/g, "$1 ");
}

/** "2026-11-29" (a date input) as a Date at noon UTC, so it reads as the same day almost everywhere. */
export function dateInputToDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

/** A stored date-only value back as "2026-11-29" for a date input. */
export function dateToInput(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

// ── Steps ──────────────────────────────────────────────────────────────────────
export const TRACKING_STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"];

// How far along each status is. Out for Delivery sits between Shipped and Delivered: the customer
// sees the Delivered step as the current one, worded "Out for delivery today".
const STATUS_RANK = {
  Pending: 0,
  Confirmed: 1,
  Processing: 1,
  Packed: 2,
  Shipped: 3,
  "Out for Delivery": 3.5,
  Delivered: 4,
  Completed: 4,
};

/** Statuses at which the order has not left yet (staff may still set it to Shipped). */
export const PRE_SHIPMENT_STATUSES = ["Pending", "Confirmed", "Processing", "Packed"];

/**
 * Where the stepper stands for a status: `current` is the index of the step shown as in progress
 * (5 once delivered: every step done), `outForDelivery` marks the Delivered step as "Out for
 * delivery today", `ended` is true for Cancelled / Refunded (a notice instead of the steps).
 */
export function trackingPosition(status) {
  if (status === "Cancelled" || status === "Refunded") return { current: -1, outForDelivery: false, ended: true };
  if (status === "Delivered" || status === "Completed") return { current: 5, outForDelivery: false, ended: false };
  if (status === "Out for Delivery") return { current: 4, outForDelivery: true, ended: false };
  const rank = STATUS_RANK[status];
  return { current: rank === undefined ? 0 : Math.floor(rank), outForDelivery: false, ended: false };
}

/**
 * When each step was reached, worked out on the server from the whole timeline (staff-only entries
 * left out). Only dates leave the server, never the entries' wording. Returns
 *   { steps: [{ at, dateOnly }] x5 (null for a step not reached), reached, endedAt }
 * where `reached` is the last step reached (for a cancelled order's history) and `endedAt` when it
 * was cancelled / refunded. A step's date is the first entry that reached it (a skipped step takes
 * the date of the entry that went past it); Order placed is when the order was created; Shipped
 * takes the "Shipped on" date staff entered when that is a different day from the status change.
 */
export function trackingProgress(order) {
  const status = order?.status;
  const entries = (order?.timeline || [])
    .filter((e) => e && !e.staffOnly && e.timestamp)
    .map((e) => ({ status: e.status, at: new Date(e.timestamp) }))
    .filter((e) => !Number.isNaN(e.at.getTime()))
    .sort((a, b) => a.at - b.at);
  const rankOf = (s) => STATUS_RANK[s];
  const firstAt = (min) => entries.find((e) => rankOf(e.status) !== undefined && rankOf(e.status) >= min)?.at || null;

  const pos = trackingPosition(status);
  let reached;
  if (pos.ended) {
    const ranks = entries.map((e) => rankOf(e.status)).filter((r) => r !== undefined);
    reached = Math.floor(Math.max(0, ...ranks));
  } else {
    reached = Math.min(pos.current, 4);
  }

  const placedAt = order?.createdAt ? new Date(order.createdAt) : entries[0]?.at || null;
  const steps = TRACKING_STEPS.map((_, i) => {
    if (i > reached) return null;
    if (i === 0) return placedAt ? { at: placedAt.toISOString(), dateOnly: false } : null;
    let at;
    if (i === 4) at = status === "Out for Delivery" ? firstAt(3.5) : firstAt(4);
    else at = firstAt(i);
    if (i === 3 && order?.tracking?.shippedAt) {
      const shipped = new Date(order.tracking.shippedAt);
      if (!at || shipped.toISOString().slice(0, 10) !== at.toISOString().slice(0, 10)) {
        return { at: shipped.toISOString(), dateOnly: true };
      }
    }
    return at ? { at: at.toISOString(), dateOnly: false } : { at: null, dateOnly: false };
  });

  let endedAt = null;
  if (pos.ended) {
    const last = [...entries].reverse().find((e) => e.status === status);
    endedAt = (last?.at || (order?.updatedAt ? new Date(order.updatedAt) : null))?.toISOString() || null;
  }
  return { steps, reached, endedAt };
}
