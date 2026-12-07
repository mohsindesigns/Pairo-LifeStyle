// An order as the customer's own account shows it: no staff notes, internal timeline entries,
// payment-provider ids, shopper IP/location, promotion rule snapshots or the staff side of refunds.

export function customerOrderView(order) {
  if (!order) return order;
  const {
    adminNotes: _adminNotes, appliedPromotions: _promos, idempotencyKey: _idem, affiliateId: _aff,
    paymentLink: _link, feedbackEmail: _feedback, shippingSnapshot: _snapshot, refunds = [], ...rest
  } = order;
  const payment = order.payment || {};
  const customer = order.customer || {};
  return {
    ...rest,
    payment: { method: payment.method, status: payment.status, paidAt: payment.paidAt, receiptUrl: payment.receiptUrl, refundedAmount: payment.refundedAmount },
    customer: { name: customer.name, email: customer.email, phone: customer.phone, isGuest: customer.isGuest },
    financials: { ...(order.financials || {}) },
    // What was refunded and when; not who asked, who approved or why.
    refunds: (refunds || [])
      .filter((r) => r.status === "Completed" || r.status === "completed")
      .map((r) => ({ receiptNumber: r.receiptNumber, amounts: r.amounts, completedAt: r.completedAt })),
    timeline: (order.timeline || []).filter((entry) => !entry.staffOnly),
  };
}
