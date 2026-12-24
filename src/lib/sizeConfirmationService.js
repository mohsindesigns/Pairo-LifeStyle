import crypto from 'crypto';
import dbConnect from './db';
import Order from '@/models/Order';
import SizeConfirmation from '@/models/SizeConfirmation';
import { sendSizeConfirmationEmail, getFromAddress } from './email';
import { resolveOrderSizeCharts } from './orderSizeCharts';

const inFlight = new Set();

function isAutoEnabled() {
  return !['off', 'false', '0', 'disabled'].includes(String(process.env.SIZE_CONFIRMATION_AUTO || '').toLowerCase());
}

const DEFAULT_DELAY_MINUTES = 30;
const CLAIM_LEASE_MS = 10 * 60 * 1000; // a claim older than this is treated as abandoned (process died mid-send)
const RETRY_DELAY_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

/** How long after the order the automatic email waits. SIZE_CONFIRMATION_DELAY_MINUTES, default 30. */
export function getSizeConfirmationDelayMs() {
  const raw = process.env.SIZE_CONFIRMATION_DELAY_MINUTES;
  const n = raw === undefined || raw === '' ? DEFAULT_DELAY_MINUTES : Number(raw);
  const minutes = Number.isFinite(n) && n >= 0 && n <= 7 * 24 * 60 ? n : DEFAULT_DELAY_MINUTES;
  return minutes * 60 * 1000;
}

/**
 * Builds the email (with each ordered product's size chart), sends it, records
 * the SizeConfirmation used for reply tracking, and notes it on the order timeline.
 */
export async function sendSizeConfirmationForOrder(order, { sentBy = 'Admin', auto = false, sizeChartImageUrl, charts } = {}) {
  await dbConnect();
  const resolvedCharts = charts || (await resolveOrderSizeCharts(order));

  // Our own Message-ID so replies can be matched back via In-Reply-To.
  const domainMatch = getFromAddress().match(/@([^>\s]+)/);
  const domain = domainMatch ? domainMatch[1] : 'pairolifestyle.com';
  const messageId = `<sizeconf-${crypto.randomBytes(12).toString('hex')}@${domain}>`;

  const sent = await sendSizeConfirmationEmail(order, { sizeChartImageUrl, charts: resolvedCharts, messageId });

  const confirmation = await SizeConfirmation.create({
    orderId: order._id,
    orderNumber: String(order.orderNumber),
    customerName: order.shippingAddress?.fullName || '',
    customerEmail: order.customer.email,
    subject: sent.subject,
    messageId: sent.messageId,
    sizeChartImageUrl,
    chartLabels: resolvedCharts.map((c) => c.heading),
    sentBy,
    auto,
  });

  await Order.updateOne(
    { _id: order._id },
    {
      $push: {
        timeline: {
          status: order.status,
          message: `Size confirmation ${auto ? 'sent automatically' : 'emailed'} to ${order.customer.email}${resolvedCharts.length ? ` (with ${resolvedCharts.length} size chart${resolvedCharts.length > 1 ? 's' : ''})` : ''}.`,
          source: auto ? 'System' : 'Admin',
        },
      },
    }
  );

  return confirmation;
}

/**
 * Called when an order is received/paid. Does not send anything itself: it stores on the order when the size
 * confirmation email is due (SIZE_CONFIRMATION_DELAY_MINUTES after now, default 30 minutes). The scheduler
 * (src/lib/sizeConfirmationScheduler.js) sends it then, re-checking everything at that moment, so an order that was
 * cancelled/refunded/trashed in the meantime, or that an admin already sent the email for, gets nothing.
 * Calling it again while an email is already scheduled keeps the first time. Never throws.
 */
export async function autoSendSizeConfirmation(orderLike) {
  try {
    if (!isAutoEnabled() || !orderLike?._id) return { scheduled: false, reason: 'disabled' };
    await dbConnect();
    const dueAt = new Date(Date.now() + getSizeConfirmationDelayMs());
    const r = await Order.updateOne(
      { _id: orderLike._id, 'sizeConfirmationEmail.dueAt': null },
      {
        $set: { 'sizeConfirmationEmail.dueAt': dueAt, 'sizeConfirmationEmail.attempts': 0 },
        $unset: { 'sizeConfirmationEmail.doneAt': 1, 'sizeConfirmationEmail.outcome': 1, 'sizeConfirmationEmail.lastError': 1, 'sizeConfirmationEmail.sendingSince': 1 },
      }
    );
    if (!r.modifiedCount) return { scheduled: false, reason: 'already-scheduled' };
    return { scheduled: true, dueAt };
  } catch (err) {
    console.error('[SizeConfirmation] Scheduling failed:', err.message);
    return { scheduled: false, reason: 'error', error: err.message };
  }
}

/**
 * The checks and the send, run when the delay is over. Sends the size confirmation email once per order, but only
 * if the order has a customer email and contains at least one product that has a size chart.
 */
async function sendSizeConfirmationIfStillWanted(orderId) {
  const key = String(orderId);
  if (inFlight.has(key)) return { sent: false, reason: 'in-flight', retry: true };
  inFlight.add(key);

  try {
    await dbConnect();
    const order = await Order.findById(orderId);
    if (!order) return { sent: false, reason: 'no-order' };
    if (order.isDeleted) return { sent: false, reason: 'deleted' };
    if (!order.customer?.email) return { sent: false, reason: 'no-email' };
    // Fire on order creation regardless of payment status for real customer-facing payment
    // methods (COD orders are created with payment.status 'Pending' and otherwise never got
    // this email automatically) — but skip a payment that's already known to have failed
    // outright, and skip an admin-created Manual/Gift order still awaiting payment, since
    // asking a customer to confirm their size before the admin has even confirmed the order
    // will actually be fulfilled is premature (COD doesn't have this ambiguity — the order is
    // already committed to shipping regardless of payment status).
    if (order.payment?.status === 'Failed') return { sent: false, reason: 'payment-failed' };
    if (order.payment?.method === 'Manual/Gift' && order.payment?.status === 'Pending') {
      return { sent: false, reason: 'manual-order-pending-payment' };
    }
    if (['Cancelled', 'Refunded'].includes(order.status)) return { sent: false, reason: 'cancelled' };
    if (await SizeConfirmation.exists({ orderId: order._id })) return { sent: false, reason: 'already-sent' };

    const charts = await resolveOrderSizeCharts(order);
    if (charts.length === 0) return { sent: false, reason: 'no-size-chart' };

    await sendSizeConfirmationForOrder(order, { sentBy: 'Automatic', auto: true, charts });
    console.log(`[SizeConfirmation] Auto-sent for order #${order.orderNumber}`);
    return { sent: true };
  } finally {
    inFlight.delete(key);
  }
}

/**
 * Sends every size confirmation email whose delay is over. Each order is claimed atomically before sending, so
 * overlapping runs (or several server processes) never email a customer twice. A failed send is retried a few
 * times, 5 minutes apart. Never throws.
 */
export async function sendDueSizeConfirmations({ limit = 25 } = {}) {
  const summary = { due: 0, sent: 0, skipped: 0, failed: 0 };
  try {
    await dbConnect();
    const now = new Date();
    const due = await Order.find({ 'sizeConfirmationEmail.dueAt': { $lte: now } })
      .select('_id')
      .sort({ 'sizeConfirmationEmail.dueAt': 1 })
      .limit(limit)
      .lean();
    summary.due = due.length;

    for (const { _id } of due) {
      const claimed = await Order.findOneAndUpdate(
        {
          _id,
          'sizeConfirmationEmail.dueAt': { $lte: new Date() },
          $or: [{ 'sizeConfirmationEmail.sendingSince': null }, { 'sizeConfirmationEmail.sendingSince': { $lt: new Date(Date.now() - CLAIM_LEASE_MS) } }],
        },
        { $set: { 'sizeConfirmationEmail.sendingSince': new Date() }, $inc: { 'sizeConfirmationEmail.attempts': 1 } },
        { returnDocument: 'after', projection: { sizeConfirmationEmail: 1 } }
      ).lean();
      if (!claimed) continue; // someone else has it

      let result;
      try {
        result = await sendSizeConfirmationIfStillWanted(_id);
      } catch (err) {
        result = { sent: false, reason: 'error', error: err.message };
      }

      if (result.sent || (result.reason !== 'error' && !result.retry)) {
        if (result.sent) summary.sent += 1; else summary.skipped += 1;
        await Order.updateOne(
          { _id },
          {
            $set: { 'sizeConfirmationEmail.doneAt': new Date(), 'sizeConfirmationEmail.outcome': result.sent ? 'sent' : result.reason },
            $unset: { 'sizeConfirmationEmail.dueAt': 1, 'sizeConfirmationEmail.sendingSince': 1, 'sizeConfirmationEmail.lastError': 1 },
          }
        );
        continue;
      }

      const attempts = claimed.sizeConfirmationEmail?.attempts || 1;
      const giveUp = result.reason === 'error' && attempts >= MAX_ATTEMPTS;
      if (result.reason === 'error') {
        summary.failed += 1;
        console.error(`[SizeConfirmation] Auto-send failed (attempt ${attempts}${giveUp ? ', giving up' : ''}):`, result.error);
      }
      await Order.updateOne(
        { _id },
        giveUp
          ? {
              $set: { 'sizeConfirmationEmail.doneAt': new Date(), 'sizeConfirmationEmail.outcome': 'error', 'sizeConfirmationEmail.lastError': String(result.error || '').slice(0, 300) },
              $unset: { 'sizeConfirmationEmail.dueAt': 1, 'sizeConfirmationEmail.sendingSince': 1 },
            }
          : {
              $set: { 'sizeConfirmationEmail.dueAt': new Date(Date.now() + RETRY_DELAY_MS), 'sizeConfirmationEmail.lastError': String(result.error || result.reason || '').slice(0, 300) },
              $unset: { 'sizeConfirmationEmail.sendingSince': 1 },
            }
      );
    }
  } catch (err) {
    console.error('[SizeConfirmation] Due scan failed:', err.message);
    summary.error = err.message;
  }
  return summary;
}
