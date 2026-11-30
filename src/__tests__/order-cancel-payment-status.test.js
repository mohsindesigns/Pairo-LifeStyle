import { describe, it, expect } from "vitest";
import { syncPaymentWithCancellation } from "@/models/Order";

describe("syncPaymentWithCancellation", () => {
  it("cancels the payment of an unpaid cancelled order", () => {
    const order = { status: "Cancelled", payment: { status: "Pending", method: "Cash on Delivery" } };
    expect(syncPaymentWithCancellation(order)).toBe(null);
    expect(order.payment.status).toBe("Cancelled");
  });

  it("switches off an open payment link", () => {
    const order = { status: "Cancelled", payment: { status: "Pending" }, paymentLink: { stripePaymentLinkId: "plink_1", active: true } };
    expect(syncPaymentWithCancellation(order)).toBe("plink_1");
    expect(order.paymentLink.active).toBe(false);
  });

  it("leaves a paid cancelled order as Paid (money still to refund)", () => {
    const order = { status: "Cancelled", payment: { status: "Paid" } };
    syncPaymentWithCancellation(order);
    expect(order.payment.status).toBe("Paid");
  });

  it("puts the payment back to Pending when an order is un-cancelled", () => {
    const order = { status: "Confirmed", payment: { status: "Cancelled" } };
    syncPaymentWithCancellation(order);
    expect(order.payment.status).toBe("Pending");
  });
});
