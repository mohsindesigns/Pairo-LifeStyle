import crypto from "crypto";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import LeadrixoOrderSync from "@/models/LeadrixoOrderSync";

/**
 * Reports every sale and refund to Leadrixo from the server (its lead webhook, type "sale"), whoever made the order:
 * checkout, staff, a payment link, the CRM or a converted inquiry. The thank-you page also reports checkout orders from the
 * browser, which ties them to the visit; both use the order number, so Leadrixo counts the order once. That is why a new
 * order waits DELAY_MS: the browser goes first and keeps the visit.
 *
 * Instead of hooking into every place an order changes, a scan compares the saved orders with what was last sent
 * (LeadrixoOrderSync), so a restart or an outage never loses one and past orders are sent the first time it runs.
 *
 * LEADRIXO_WEBHOOK_URL     the website's webhook address (Leadrixo > website > Setup). Empty = off.
 * LEADRIXO_WEBHOOK_SECRET  its signing secret, when one is set there.
 */
const MINUTE = 60 * 1000;
export const DELAY_MS = 15 * MINUTE;
const CLAIM_LEASE_MS = 5 * MINUTE;
const MAX_BACKOFF_MS = 6 * 60 * MINUTE;
// An order cancelled before it was ever sent is still sent (sold, then fully refunded) when it is recent: the thank-you
// page may have reported it. Older ones are left out, so old cancelled and test orders never appear.
const REVERSED_MAX_AGE_MS = 30 * 24 * 60 * MINUTE;

const PAID = ["Paid", "Partially Refunded", "Refunded"];
const SALE_FIELDS = "orderNumber status isDeleted createdAt payment.method payment.status payment.paidAt payment.refundedAmount financials.total financials.currency customer.email shippingAddress.fullName shippingAddress.phone";
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** The webhook address, or null when it is missing or not https (http is accepted for this computer only, for testing). */
export function leadrixoWebhookUrl(raw = process.env.LEADRIXO_WEBHOOK_URL) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)) ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * What Leadrixo should know about an order now: { value, refunded }, or null when there is nothing (new) to send. A sale is
 * an order that was paid, or cash on delivery (a sale once placed, as in our own reports). `sent` is what it was last told.
 */
export function leadrixoSaleState(order, sent = null, now = Date.now()) {
  const total = round2(order.financials?.total);
  const payment = order.payment || {};
  const reversed = Boolean(order.isDeleted) || ["Cancelled", "Refunded"].includes(order.status) || ["Refunded", "Cancelled", "Failed"].includes(payment.status);

  if (sent?.sentAt) {
    // Leadrixo keeps the amount first sent; whatever no longer counts is reported as refunded. It only ever goes up.
    const net = reversed ? 0 : Math.max(0, round2(total - round2(payment.refundedAmount)));
    const refunded = Math.min(sent.value, Math.max(0, round2(sent.value - net)));
    return refunded > round2(sent.refunded) ? { value: sent.value, refunded } : null;
  }

  if (total <= 0) return null;
  if (!(PAID.includes(payment.status) || payment.paidAt || payment.method === "Cash on Delivery")) return null;
  const soldAt = new Date(payment.paidAt || order.createdAt).getTime();
  if (now - soldAt < DELAY_MS) return null;
  if (reversed && now - soldAt > REVERSED_MAX_AGE_MS) return null;
  return { value: total, refunded: reversed ? total : Math.min(total, round2(payment.refundedAmount)) };
}

export function leadrixoPayload(order, state) {
  const payload = {
    type: "sale",
    sale_id: order.orderNumber,
    value: state.value.toFixed(2),
    refunded: state.refunded.toFixed(2),
    currency: order.financials?.currency || "USD",
    closed_at: new Date(order.payment?.paidAt || order.createdAt).toISOString(),
    email: order.customer?.email || "",
    phone: order.shippingAddress?.phone || "",
    name: order.shippingAddress?.fullName || "",
    source: "Pairo store",
  };
  return Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== ""));
}

/** Posts one sale. Resolves to { ok } or { ok: false, error, stop }: stop = the next order would fail the same way. */
async function deliver(url, payload) {
  const body = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json", "User-Agent": "Pairo-Lifestyle-Webhook/1.0" };
  const secret = process.env.LEADRIXO_WEBHOOK_SECRET;
  if (secret) {
    const ts = String(Math.floor(Date.now() / 1000));
    headers["X-LeadOS-Timestamp"] = ts;
    headers["X-LeadOS-Signature"] = `sha256=${crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
  }
  try {
    const res = await fetch(url, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(10000) });
    if (res.ok) return { ok: true };
    // The status only: the reply could quote the customer's details back. 400 is about this order; the rest about the link.
    return { ok: false, error: `HTTP ${res.status}`, stop: res.status !== 400 };
  } catch (err) {
    return { ok: false, error: err?.name === "TimeoutError" ? "timed out" : "could not connect", stop: true };
  }
}

/** Takes the order for this process, or returns null when another one is sending it. */
async function claim(order, now) {
  try {
    return await LeadrixoOrderSync.findOneAndUpdate(
      { orderId: order._id, $or: [{ sendingSince: null }, { sendingSince: { $lt: new Date(now - CLAIM_LEASE_MS) } }] },
      { $set: { sendingSince: new Date(now), orderNumber: order.orderNumber } },
      { upsert: true, returnDocument: "after" }
    ).lean();
  } catch (err) {
    if (err?.code === 11000) return null;
    throw err;
  }
}

/**
 * Sends what changed. `since` limits the scan to orders changed after it (plus failed deliveries now due); without it every
 * order is compared. Returns { sent, failed, more }: more = the limit was reached.
 */
export async function syncLeadrixoOrders({ since = null, limit = 25 } = {}) {
  const summary = { sent: 0, failed: 0, more: false };
  const url = leadrixoWebhookUrl();
  if (!url) return summary;
  await dbConnect();
  await LeadrixoOrderSync.init(); // the unique index is what makes the claim safe
  const now = Date.now();

  const due = since ? await LeadrixoOrderSync.find({ nextAttemptAt: { $lte: new Date(now) } }).distinct("orderId") : [];
  const orders = await Order.find(since ? { $or: [{ updatedAt: { $gte: since } }, { _id: { $in: due } }] } : {}).select(SALE_FIELDS).sort({ createdAt: 1 }).lean();
  const rows = await LeadrixoOrderSync.find(since ? { orderId: { $in: orders.map((o) => o._id) } } : {}).lean();
  const sentById = new Map(rows.map((r) => [String(r.orderId), r]));

  for (const order of orders) {
    const known = sentById.get(String(order._id));
    if (known?.nextAttemptAt && known.nextAttemptAt.getTime() > now) continue;
    if (!leadrixoSaleState(order, known, now)) {
      if (known?.nextAttemptAt) await LeadrixoOrderSync.updateOne({ _id: known._id }, { $unset: { nextAttemptAt: 1 } }); // nothing left to send
      continue;
    }
    if (summary.sent + summary.failed >= limit) { summary.more = true; break; }

    const row = await claim(order, now);
    if (!row) continue;
    const state = leadrixoSaleState(order, row, now); // again: another process may have sent it since the scan
    const result = state ? await deliver(url, leadrixoPayload(order, state)) : null;
    if (!result) {
      await LeadrixoOrderSync.updateOne({ _id: row._id }, { $unset: { sendingSince: 1 } });
    } else if (result.ok) {
      summary.sent += 1;
      await LeadrixoOrderSync.updateOne({ _id: row._id }, { $set: { value: state.value, refunded: state.refunded, sentAt: new Date(), attempts: 0 }, $unset: { sendingSince: 1, nextAttemptAt: 1, lastError: 1 } });
    } else {
      summary.failed += 1;
      const wait = Math.min(MAX_BACKOFF_MS, 5 * MINUTE * 2 ** (row.attempts || 0));
      await LeadrixoOrderSync.updateOne({ _id: row._id }, { $set: { lastError: result.error, nextAttemptAt: new Date(now + wait) }, $inc: { attempts: 1 }, $unset: { sendingSince: 1 } });
      console.error(`[Leadrixo] Order ${order.orderNumber} not accepted (${result.error}); trying again later.`);
      if (result.stop) break;
    }
  }
  return summary;
}
