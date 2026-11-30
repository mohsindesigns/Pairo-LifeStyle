import { describe, it, expect } from "vitest";
import { quoteRefund, reservedQuantities, reservedAmount, nextReceiptNumber } from "@/lib/refunds/calc";

// The mockup's example: 2 × biker jacket at 289 + 1 × bomber at 245, 10% promo, $15 shipping, 8% tax.
function makeOrder(overrides = {}) {
  return {
    orderNumber: "PL-10482",
    items: [
      { _id: "a1", name: "Classic Leather Biker Jacket", priceAtPurchase: 289, quantity: 2, refundedQuantity: 0, selectedVariant: { title: "Black / M" } },
      { _id: "b2", name: "Suede Bomber Jacket", priceAtPurchase: 245, quantity: 1, refundedQuantity: 0 },
    ],
    financials: { subtotal: 823, discountTotal: 82.3, affiliateDiscountAmount: 0, shippingCost: 15, tax: 59.26, total: 814.96 },
    payment: { refundedAmount: 0 },
    refunds: [],
    ...overrides,
  };
}

describe("quoteRefund", () => {
  it("refunds one unit with its share of discount and tax", () => {
    const q = quoteRefund(makeOrder(), { items: [{ itemId: "a1", quantity: 1 }] });
    expect(q.ok).toBe(true);
    expect(q.amounts.items).toBe(289);
    expect(q.amounts.discount).toBe(28.9);
    expect(q.amounts.tax).toBe(20.81);
    expect(q.amounts.shipping).toBe(0);
    expect(q.amounts.total).toBe(280.91);
    expect(q.remainingAfter).toBe(534.05);
    expect(q.lines[0]).toMatchObject({ name: "Classic Leather Biker Jacket", variantTitle: "Black / M", quantity: 1, amount: 289 });
  });

  it("refunds the whole remaining balance when nothing is left on the order", () => {
    const q = quoteRefund(makeOrder(), {
      items: [{ itemId: "a1", quantity: 2 }, { itemId: "b2", quantity: 1 }],
      includeShipping: true,
    });
    expect(q.ok).toBe(true);
    expect(q.refundsEverything).toBe(true);
    expect(q.amounts.total).toBe(814.96);
  });

  it("does not refund more units than were ordered or already refunded", () => {
    const order = makeOrder();
    order.items[0].refundedQuantity = 1;
    expect(quoteRefund(order, { items: [{ itemId: "a1", quantity: 2 }] }).ok).toBe(false);
    expect(quoteRefund(order, { items: [{ itemId: "a1", quantity: 1 }] }).ok).toBe(true);
  });

  it("holds units and money for pending requests", () => {
    const order = makeOrder({
      refunds: [{ _id: "r1", status: "Pending", items: [{ orderItemId: "a1", quantity: 2 }], amounts: { total: 561.82, shipping: 0 } }],
    });
    expect(reservedQuantities(order).get("a1")).toBe(2);
    expect(reservedAmount(order)).toBe(561.82);
    expect(quoteRefund(order, { items: [{ itemId: "a1", quantity: 1 }] }).ok).toBe(false);
    // Approving that same request excludes it from the hold.
    expect(quoteRefund(order, { items: [{ itemId: "a1", quantity: 2 }] }, { excludeRefundId: "r1" }).ok).toBe(true);
  });

  it("caps a manual amount at what is still refundable", () => {
    const order = makeOrder({ payment: { refundedAmount: 800 } });
    expect(quoteRefund(order, { amount: 20 }).ok).toBe(false);
    const q = quoteRefund(order, { amount: 14.96 });
    expect(q.ok).toBe(true);
    expect(q.amountOverridden).toBe(true);
    expect(q.amounts.total).toBe(14.96);
  });

  it("refunds shipping only once", () => {
    const order = makeOrder({ refunds: [{ _id: "r0", status: "Completed", items: [], amounts: { shipping: 15, total: 15 } }], payment: { refundedAmount: 15 } });
    const q = quoteRefund(order, { items: [{ itemId: "b2", quantity: 1 }], includeShipping: true });
    expect(q.amounts.shipping).toBe(0);
  });

  it("rejects an empty selection and unknown items", () => {
    expect(quoteRefund(makeOrder(), { items: [] }).ok).toBe(false);
    expect(quoteRefund(makeOrder(), { items: [{ itemId: "zz", quantity: 1 }] }).ok).toBe(false);
    expect(quoteRefund(makeOrder(), { items: [{ itemId: "a1", quantity: 1.5 }] }).ok).toBe(false);
  });
});

describe("nextReceiptNumber", () => {
  it("numbers receipts per order", () => {
    expect(nextReceiptNumber(makeOrder())).toBe("RF-PL-10482-1");
    expect(nextReceiptNumber(makeOrder({ refunds: [{}, {}] }))).toBe("RF-PL-10482-3");
  });
});
