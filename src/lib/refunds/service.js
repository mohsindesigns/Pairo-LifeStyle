// Item refunds: create (instantly for admins, as a Pending request for other staff), approve / reject, run the
// Stripe refund, restock, and email the receipt. Money math lives in ./calc.js; the receipt PDF in ./receiptPdf.js.
//
// Who can do what (src/lib/rbac.js):
//   orders.refund          — refund straight away, approve or reject requests (super-admin always can)
//   orders.refund_request  — submit a request only; no money moves until someone with orders.refund approves it
// Nobody approves their own request.

import stripe from "@/lib/stripe";
import Order from "@/models/Order";
import Product from "@/models/Product";
import { can } from "@/lib/rbac";
import { CommissionEngine } from "@/lib/affiliate/CommissionEngine";
import { reconcilePromotionUsage, isUsageReleasingTransition } from "@/lib/promotionUsageReconciliation";
import { refundedAmountMatch } from "@/app/api/admin/orders/[id]/refund/helpers";
import { quoteRefund, nextReceiptNumber, round2 } from "./calc";
import { buildRefundReceiptPdf, formatReceiptMoney } from "./receiptPdf";
import { sendRefundReceiptEmail } from "@/lib/email";

export class RefundError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function canRefundNow(user) {
  return can(user, "orders.refund");
}

export function canRequestRefund(user) {
  return can(user, "orders.refund") || can(user, "orders.refund_request");
}

function actorOf(user) {
  const role = user?.role || user?.roleId;
  return {
    staffId: user?.id || undefined,
    name: user?.name || user?.email || "Staff",
    roleName: role?.name || role?.slug || "",
  };
}

export function assertRefundable(order) {
  if (!order) throw new RefundError("Order not found", 404);
  if (order.isDeleted) throw new RefundError("Restore this order from the Trash before refunding it.");
  if (order.payment?.provider !== "stripe" || !order.payment?.stripePaymentIntentId) {
    throw new RefundError("This order has no Stripe payment to refund.");
  }
  if (!["Paid", "Partially Refunded"].includes(order.payment?.status)) {
    throw new RefundError("Only paid orders can be refunded.");
  }
}

function linesSummary(refund) {
  if (!refund.items?.length) return refund.amounts?.shipping > 0 ? "shipping" : "an amount adjustment";
  return refund.items.map((l) => `${l.quantity} × ${l.name}${l.variantTitle ? ` (${l.variantTitle})` : ""}`).join(", ");
}

/**
 * Create a refund on an order. Admins' refunds run right away; other staff's become Pending requests.
 * @returns {{ order, refund, executed: boolean }}
 */
export async function createRefund({ order, user, input }) {
  assertRefundable(order);
  const direct = canRefundNow(user);
  if (!direct && !canRequestRefund(user)) throw new RefundError("You don't have permission to refund orders.", 403);

  const quote = quoteRefund(order, input);
  if (!quote.ok) throw new RefundError(quote.error);

  const actor = actorOf(user);
  const refund = {
    receiptNumber: nextReceiptNumber(order),
    status: "Pending",
    source: "Admin",
    items: quote.lines,
    amounts: quote.amounts,
    amountOverridden: quote.amountOverridden,
    reason: String(input.reason || "").slice(0, 200),
    note: String(input.note || "").slice(0, 1000),
    restock: Boolean(input.restock) && quote.lines.length > 0,
    notifyCustomer: input.notifyCustomer !== false,
    requestedBy: actor,
    requestedAt: new Date(),
  };

  // Push only if nobody changed the order since we read it, so two refunds can't both pass the quantity checks.
  const money = formatReceiptMoney(quote.amounts.total, order.financials?.currency);
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, updatedAt: order.updatedAt },
    {
      $push: {
        refunds: refund,
        ...(direct ? {} : {
          timeline: {
            status: order.status,
            message: `Refund request submitted by ${actor.name}: ${linesSummary(refund)} — ${money}.${refund.reason ? ` Reason: ${refund.reason}.` : ""} Waiting for admin approval.`,
            source: "Admin",
          },
        }),
      },
    },
    { new: true }
  );
  if (!updated) throw new RefundError("This order was just changed by someone else. Reload it and try again.", 409);

  const created = updated.refunds[updated.refunds.length - 1];
  if (!direct) {
    try {
      const { default: pairoEvents } = await import("@/lib/events");
      pairoEvents.dispatch("ORDER_UPDATED", { order: updated, origin: "admin", fields: ["refundRequest"] });
    } catch { /* non-blocking */ }
    return { order: updated, refund: created, executed: false };
  }

  const result = await executeRefund({ orderId: updated._id, refundId: created._id, reviewer: actor });
  return { ...result, executed: true };
}

/** Approve (runs the Stripe refund) or reject a Pending request. */
export async function reviewRefund({ order, refundId, user, action, reviewNote = "" }) {
  if (!order) throw new RefundError("Order not found", 404);
  if (!canRefundNow(user)) throw new RefundError("Only admins can approve or reject refund requests.", 403);
  const refund = order.refunds?.id(refundId);
  if (!refund) throw new RefundError("Refund request not found", 404);
  if (refund.status !== "Pending") throw new RefundError(`This request is already ${refund.status.toLowerCase()}.`, 409);
  const actor = actorOf(user);
  if (refund.requestedBy?.staffId && String(refund.requestedBy.staffId) === String(actor.staffId)) {
    throw new RefundError("You can't approve or reject your own refund request.", 403);
  }

  if (action === "reject") {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, refunds: { $elemMatch: { _id: refund._id, status: "Pending" } } },
      {
        $set: {
          "refunds.$.status": "Rejected",
          "refunds.$.reviewedBy": { staffId: actor.staffId, name: actor.name },
          "refunds.$.reviewedAt": new Date(),
          "refunds.$.reviewNote": String(reviewNote || "").slice(0, 500),
        },
        $push: {
          timeline: {
            status: order.status,
            message: `Refund request ${refund.receiptNumber} (${linesSummary(refund)}) rejected by ${actor.name}.${reviewNote ? ` Note: ${reviewNote}` : ""}`,
            source: "Admin",
          },
        },
      },
      { new: true }
    );
    if (!updated) throw new RefundError("This request was just handled by someone else.", 409);
    return { order: updated, refund: updated.refunds.id(refund._id), executed: false };
  }

  if (action !== "approve") throw new RefundError("Unknown action.");
  assertRefundable(order);
  // Re-check against the order as it is now (other refunds may have happened since the request was made).
  const quote = quoteRefund(order, {
    items: (refund.items || []).map((l) => ({ itemId: String(l.orderItemId), quantity: l.quantity })),
    includeShipping: (refund.amounts?.shipping || 0) > 0,
    amount: refund.amountOverridden ? refund.amounts.total : undefined,
  }, { excludeRefundId: refund._id });
  if (!quote.ok) throw new RefundError(`This request can no longer be approved: ${quote.error}`, 409);
  if (refund.amounts.total > quote.remainingBefore + 0.001) {
    throw new RefundError("This request is more than what is still refundable on the order.", 409);
  }

  return executeRefund({ orderId: order._id, refundId: refund._id, reviewer: actor, reviewNote });
}

/**
 * Run a Pending refund through Stripe. The money is claimed on the order first (compare-and-set on
 * payment.refundedAmount) so concurrent refunds can never pay out the same balance twice.
 */
export async function executeRefund({ orderId, refundId, reviewer, reviewNote = "" }) {
  const order = await Order.findById(orderId);
  const refund = order?.refunds?.id(refundId);
  if (!refund) throw new RefundError("Refund not found", 404);
  assertRefundable(order);

  const amount = round2(refund.amounts.total);
  const already = round2(order.payment.refundedAmount || 0);
  const newRefunded = round2(already + amount);
  if (newRefunded > round2(order.financials.total) + 0.001) throw new RefundError("Refund exceeds the amount paid.", 409);

  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      "payment.refundedAmount": refundedAmountMatch(already),
      refunds: { $elemMatch: { _id: refund._id, status: "Pending" } },
    },
    { $set: { "payment.refundedAmount": newRefunded, "refunds.$.status": "Processing" } },
    { new: true }
  );
  if (!claimed) throw new RefundError("Another refund was just recorded for this order. Reload and try again.", 409);

  let stripeRefund;
  try {
    stripeRefund = await stripe.refunds.create(
      {
        payment_intent: order.payment.stripePaymentIntentId,
        amount: Math.round(amount * 100),
        metadata: { orderNumber: order.orderNumber, receiptNumber: refund.receiptNumber || "", refundId: String(refund._id) },
      },
      { idempotencyKey: `order-refund:${order._id}:${refund._id}` }
    );
  } catch (err) {
    await Order.updateOne(
      { _id: order._id, refunds: { $elemMatch: { _id: refund._id, status: "Processing" } } },
      {
        $set: { "refunds.$.status": "Failed", "refunds.$.failureReason": String(err.message || "Stripe refused the refund").slice(0, 500) },
        $inc: { "payment.refundedAmount": -amount },
        $push: { timeline: { status: order.status, message: `Refund ${refund.receiptNumber} failed at Stripe: ${err.message}`, source: "System" } },
      }
    ).catch((e) => console.error("[Refund release error]", e));
    throw new RefundError(`Stripe refused the refund: ${err.message}`, 502);
  }

  // Card details for the receipt (best effort).
  let cardBrand, cardLast4;
  try {
    if (stripeRefund.charge) {
      const charge = await stripe.charges.retrieve(typeof stripeRefund.charge === "string" ? stripeRefund.charge : stripeRefund.charge.id);
      cardBrand = charge.payment_method_details?.card?.brand;
      cardLast4 = charge.payment_method_details?.card?.last4;
    }
  } catch { /* receipt falls back to "original payment method" */ }

  // Finish on the claimed document.
  const doc = await Order.findById(order._id);
  const r = doc.refunds.id(refund._id);
  const oldStatus = doc.status;
  const oldPaymentStatus = doc.payment.status;
  r.status = "Completed";
  r.stripeRefundId = stripeRefund.id;
  r.completedAt = new Date();
  r.cardBrand = cardBrand;
  r.cardLast4 = cardLast4;
  r.reviewedBy = { staffId: reviewer?.staffId, name: reviewer?.name };
  r.reviewedAt = new Date();
  if (reviewNote) r.reviewNote = String(reviewNote).slice(0, 500);

  for (const line of r.items || []) {
    const item = doc.items.id(line.orderItemId);
    if (item) item.refundedQuantity = Math.min(item.quantity || 0, (item.refundedQuantity || 0) + line.quantity);
  }

  // Put units back in stock (same rule as cancelling: skip drafts that never took stock, and orders already restocked).
  let restockedUnits = 0;
  if (r.restock && doc.stockDeducted !== false && !doc.stockRestockedAt) {
    for (const line of r.items || []) {
      const item = doc.items.id(line.orderItemId);
      if (!item?.productId) continue;
      try {
        if (item.selectedVariant?.title && item.selectedVariant.title !== "Standard") {
          await Product.updateOne(
            { _id: item.productId, "variantCombinations.title": item.selectedVariant.title },
            { $inc: { "variantCombinations.$.stock": line.quantity, stock: line.quantity } }
          );
        } else {
          await Product.updateOne({ _id: item.productId }, { $inc: { stock: line.quantity } });
        }
        restockedUnits += line.quantity;
      } catch (e) {
        console.error("[Refund restock error]", e);
      }
    }
    if (restockedUnits) r.restockedAt = new Date();
  }

  const fullyRefunded = round2(doc.payment.refundedAmount) >= round2(doc.financials.total) - 0.01;
  doc.payment.status = fullyRefunded ? "Refunded" : "Partially Refunded";
  if (fullyRefunded) doc.status = "Refunded";

  const money = formatReceiptMoney(amount, doc.financials?.currency);
  const by = r.requestedBy?.staffId && String(r.requestedBy.staffId) !== String(reviewer?.staffId)
    ? `Approved by ${reviewer?.name}, requested by ${r.requestedBy.name}.`
    : `By ${reviewer?.name}.`;
  doc.timeline.push({
    status: doc.status,
    message: `Refund of ${money} sent through Stripe (${stripeRefund.id}) for ${linesSummary(r)}.${restockedUnits ? ` ${restockedUnits} unit${restockedUnits === 1 ? "" : "s"} put back in stock.` : ""} ${by} Receipt ${r.receiptNumber}.`,
    source: "Admin",
  });
  await doc.save();

  if (fullyRefunded && isUsageReleasingTransition(oldStatus, doc.status)) {
    try { await reconcilePromotionUsage(doc, -1); } catch (e) { console.error("[Refund promotion usage error]", e); }
  }
  if (doc.affiliateId) {
    try { await CommissionEngine.reverseCommission(doc._id, "Refunded", fullyRefunded ? null : amount); } catch (e) { console.error("[Refund commission reversal error]", e); }
  }
  try {
    const { default: pairoEvents } = await import("@/lib/events");
    pairoEvents.dispatch("ORDER_PAYMENT_UPDATED", { order: doc, origin: "admin", oldPaymentStatus, newPaymentStatus: doc.payment.status });
    if (oldStatus !== doc.status) pairoEvents.dispatch("ORDER_STATUS_UPDATED", { order: doc, origin: "admin", oldStatus, newStatus: doc.status });
  } catch (e) {
    console.error("[Refund event error]", e);
  }

  let emailError = null;
  if (r.notifyCustomer) {
    try {
      await sendRefundReceipt({ order: doc, refundId: r._id });
    } catch (e) {
      emailError = e.message;
    }
  }

  const fresh = await Order.findById(doc._id);
  return { order: fresh, refund: fresh.refunds.id(r._id), emailError };
}

/** Email the PDF receipt for a Completed refund to the customer and record that it was sent. */
export async function sendRefundReceipt({ order, refundId }) {
  const refund = order.refunds?.id(refundId);
  if (!refund) throw new RefundError("Refund not found", 404);
  if (refund.status !== "Completed") throw new RefundError("A receipt is only available once the refund is completed.");
  if (!order.customer?.email) throw new RefundError("This order has no customer email address.");
  const pdf = await buildRefundReceiptPdf({ order, refund });
  await sendRefundReceiptEmail(order, refund, pdf);
  await Order.updateOne(
    { _id: order._id, "refunds._id": refund._id },
    {
      $set: { "refunds.$.receiptSentAt": new Date() },
      $inc: { "refunds.$.receiptSentCount": 1 },
      $push: { timeline: { status: order.status, message: `Refund receipt ${refund.receiptNumber} emailed to ${order.customer.email}.`, source: "System" } },
    }
  );
}

/**
 * Stripe webhook `charge.refunded`: a refund made in the Stripe dashboard (not through this site) is recorded on
 * the order so the two never disagree. Refunds made here already raised payment.refundedAmount before Stripe was
 * called, so they are a no-op.
 */
export async function syncStripeChargeRefund(charge, log = console) {
  const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!paymentIntentId) return;
  const order = await Order.findOne({ "payment.stripePaymentIntentId": paymentIntentId });
  if (!order) return;

  const stripeTotal = round2((charge.amount_refunded || 0) / 100);
  const known = round2(order.payment.refundedAmount || 0);
  const diff = round2(stripeTotal - known);
  if (diff <= 0.009) return;

  const fullyRefunded = stripeTotal >= round2(order.financials.total) - 0.01;
  const oldStatus = order.status;
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, "payment.refundedAmount": refundedAmountMatch(known) },
    {
      $set: {
        "payment.refundedAmount": stripeTotal,
        "payment.status": fullyRefunded ? "Refunded" : "Partially Refunded",
        ...(fullyRefunded ? { status: "Refunded" } : {}),
      },
      $push: {
        refunds: {
          receiptNumber: nextReceiptNumber(order),
          status: "Completed",
          source: "Stripe",
          items: [],
          amounts: { items: 0, discount: 0, tax: 0, shipping: 0, total: diff },
          amountOverridden: true,
          reason: "Refunded in the Stripe dashboard",
          notifyCustomer: false,
          requestedBy: { name: "Stripe dashboard" },
          reviewedBy: { name: "Stripe dashboard" },
          reviewedAt: new Date(),
          completedAt: new Date(),
          cardBrand: charge.payment_method_details?.card?.brand,
          cardLast4: charge.payment_method_details?.card?.last4,
          stripeRefundId: charge.refunds?.data?.[0]?.id,
        },
        timeline: {
          status: fullyRefunded ? "Refunded" : order.status,
          message: `Refund of ${formatReceiptMoney(diff, order.financials?.currency)} was made directly in the Stripe dashboard and synced to this order. No items were marked as refunded and no stock was changed.`,
          source: "System",
        },
      },
    },
    { new: true }
  );
  if (!updated) {
    log.warn?.({ orderId: String(order._id) }, "charge.refunded sync lost a race; will retry on Stripe's next delivery");
    throw new Error("Refund sync conflict");
  }
  if (fullyRefunded && isUsageReleasingTransition(oldStatus, updated.status)) {
    try { await reconcilePromotionUsage(updated, -1); } catch (e) { console.error("[Stripe refund sync promotion error]", e); }
  }
  if (updated.affiliateId) {
    try { await CommissionEngine.reverseCommission(updated._id, "Refunded", fullyRefunded ? null : diff); } catch (e) { console.error("[Stripe refund sync commission error]", e); }
  }
}
