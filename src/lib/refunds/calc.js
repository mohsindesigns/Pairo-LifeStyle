// Pure refund math for the item refund flow — no DB or Stripe access, so it is shared by the API routes, the
// admin dialog (live preview) and unit tests (src/__tests__/refund-calc.test.js).
//
// An order's total is subtotal − promo discount − referral discount + shipping + tax
// (src/lib/checkoutPricing.js). Refunding some items gives back their price minus their proportional share of
// the discounts, plus their proportional share of the tax. Shipping is only refunded when asked for. When the
// refund leaves nothing on the order (every unit and the shipping refunded), the whole remaining balance is
// refunded instead, so rounding never strands a few cents.

import { formatPriceFixed, normalizeCurrency } from "../money.js";

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const ACTIVE_REFUND = new Set(["Pending", "Processing"]);

function itemKey(item, index) {
  return item?._id ? String(item._id) : String(index);
}

/** Units of each order line that are already refunded or held by a pending request. */
export function reservedQuantities(order, { excludeRefundId = null } = {}) {
  const reserved = new Map();
  (order.items || []).forEach((item, i) => reserved.set(itemKey(item, i), Number(item.refundedQuantity) || 0));
  for (const refund of order.refunds || []) {
    if (!ACTIVE_REFUND.has(refund.status)) continue;
    if (excludeRefundId && String(refund._id) === String(excludeRefundId)) continue;
    for (const line of refund.items || []) {
      const key = String(line.orderItemId);
      if (reserved.has(key)) reserved.set(key, reserved.get(key) + (Number(line.quantity) || 0));
    }
  }
  return reserved;
}

/** Money already refunded plus money held by pending requests. */
export function reservedAmount(order, { excludeRefundId = null } = {}) {
  let amount = Number(order.payment?.refundedAmount) || 0;
  for (const refund of order.refunds || []) {
    // Processing refunds are already counted in payment.refundedAmount (claimed before Stripe is called).
    if (refund.status !== "Pending") continue;
    if (excludeRefundId && String(refund._id) === String(excludeRefundId)) continue;
    amount += Number(refund.amounts?.total) || 0;
  }
  return round2(amount);
}

export function shippingAlreadyRefunded(order, { excludeRefundId = null } = {}) {
  let amount = 0;
  for (const refund of order.refunds || []) {
    if (refund.status !== "Completed" && !ACTIVE_REFUND.has(refund.status)) continue;
    if (excludeRefundId && String(refund._id) === String(excludeRefundId)) continue;
    amount += Number(refund.amounts?.shipping) || 0;
  }
  return round2(amount);
}

/**
 * Work out what a refund of the selected units would give back.
 *
 * @param {object} order  Order (plain object or Mongoose doc).
 * @param {object} input  { items: [{ itemId, quantity }], includeShipping, amount? (manual override) }
 * @returns {{ ok: boolean, error?: string, lines, amounts, remainingBefore, remainingAfter, refundsEverything }}
 */
export function quoteRefund(order, input = {}, { excludeRefundId = null } = {}) {
  const items = order.items || [];
  const fin = order.financials || {};
  const paid = round2(fin.total);
  const reserved = reservedQuantities(order, { excludeRefundId });
  const remainingBefore = round2(Math.max(0, paid - reservedAmount(order, { excludeRefundId })));

  const fail = (error) => ({ ok: false, error, lines: [], amounts: { items: 0, discount: 0, tax: 0, shipping: 0, total: 0 }, remainingBefore, remainingAfter: remainingBefore, refundsEverything: false });

  const lines = [];
  const seen = new Map(); // order line key -> quantity being refunded now
  for (const sel of input.items || []) {
    const quantity = Number(sel?.quantity);
    if (!quantity) continue;
    if (!Number.isInteger(quantity) || quantity < 0) return fail("Refund quantities must be whole numbers.");
    const index = items.findIndex((it, i) => itemKey(it, i) === String(sel.itemId));
    if (index === -1) return fail("One of the selected items is not on this order.");
    const key = itemKey(items[index], index);
    if (seen.has(key)) return fail("An item was selected twice.");
    seen.set(key, quantity);
    const item = items[index];
    const available = (Number(item.quantity) || 0) - (reserved.get(key) || 0);
    if (quantity > available) {
      return fail(available > 0
        ? `Only ${available} of "${item.name}" can still be refunded.`
        : `"${item.name}" has already been refunded or is waiting on a refund request.`);
    }
    const unitPrice = round2(item.priceAtPurchase);
    lines.push({
      orderItemId: item._id,
      name: item.name,
      variantTitle: item.selectedVariant?.title && item.selectedVariant.title !== "Standard" ? item.selectedVariant.title : "",
      sku: item.sku || "",
      unitPrice,
      quantity,
      amount: round2(unitPrice * quantity),
    });
  }

  const shippingLeft = round2(Math.max(0, (Number(fin.shippingCost) || 0) - shippingAlreadyRefunded(order, { excludeRefundId })));
  const shipping = input.includeShipping ? shippingLeft : 0;

  const itemsAmount = round2(lines.reduce((s, l) => s + l.amount, 0));
  const subtotal = Number(fin.subtotal) > 0
    ? Number(fin.subtotal)
    : items.reduce((s, it) => s + (Number(it.priceAtPurchase) || 0) * (Number(it.quantity) || 0), 0);
  const share = subtotal > 0 ? itemsAmount / subtotal : 0;
  const discount = round2(((Number(fin.discountTotal) || 0) + (Number(fin.affiliateDiscountAmount) || 0)) * share);
  const tax = round2((Number(fin.tax) || 0) * share);

  // Does this refund leave nothing on the order?
  const unitsLeftAfter = items.reduce((s, it, i) => {
    const key = itemKey(it, i);
    return s + (Number(it.quantity) || 0) - (reserved.get(key) || 0) - (seen.get(key) || 0);
  }, 0);
  const refundsEverything = lines.length > 0 && unitsLeftAfter <= 0 && round2(shippingLeft - shipping) <= 0;

  let total = round2(itemsAmount - discount + tax + shipping);
  if (refundsEverything) total = remainingBefore;
  total = Math.min(Math.max(0, total), remainingBefore);

  let amountOverridden = false;
  if (input.amount !== undefined && input.amount !== null && input.amount !== "") {
    const override = round2(input.amount);
    if (!Number.isFinite(Number(input.amount)) || override <= 0) return fail("Enter a refund amount greater than zero.");
    // In the order's own currency (old orders without one are USD); USD keeps its old "12.50".
    const cur = normalizeCurrency(fin.currency || "USD");
    if (override > remainingBefore + 0.001) return fail(`The most that can still be refunded is ${cur === "USD" ? remainingBefore.toFixed(2) : formatPriceFixed(remainingBefore, cur)}.`);
    amountOverridden = override !== total;
    total = override;
  }

  if (!lines.length && !shipping && !amountOverridden) return fail("Select at least one item, the shipping, or enter an amount.");
  if (total <= 0) return fail("There is nothing left to refund on this order.");

  return {
    ok: true,
    lines,
    amounts: { items: itemsAmount, discount, tax, shipping, total: round2(total) },
    amountOverridden,
    remainingBefore,
    remainingAfter: round2(remainingBefore - total),
    refundsEverything,
  };
}

/** Receipt numbers read RF-<order number>-<n>, counting every refund record on the order. */
export function nextReceiptNumber(order) {
  return `RF-${order.orderNumber}-${(order.refunds || []).length + 1}`;
}
