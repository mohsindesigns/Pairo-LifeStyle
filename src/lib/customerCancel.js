import Order from "@/models/Order";
import Product from "@/models/Product";
import pairoEvents from "@/lib/events";
import { reconcilePromotionUsage, isUsageReleasingTransition } from "@/lib/promotionUsageReconciliation";

// A customer cancelling their own order from My Account. Both cancel buttons (the order list and
// the order page) use this, so they follow the same rules.
export const CUSTOMER_CANCELLABLE = ["Pending", "Confirmed"];

/**
 * Cancels the order if it still belongs to this customer and has not moved on. The status change
 * is one atomic update, so two clicks (or two tabs) can't both pass the check and give the stock
 * back twice. Returns { ok, status?, error?, code? }.
 */
export async function cancelOrderByCustomer(orderId, userId) {
  if (!userId) return { ok: false, code: 401, error: "Unauthorized" };
  const owner = { _id: orderId, "customer.userId": userId, isDeleted: { $ne: true } };
  const order = await Order.findOneAndUpdate(
    { ...owner, status: { $in: CUSTOMER_CANCELLABLE } },
    { $set: { status: "Cancelled" } },
    { new: false }
  );
  if (!order) {
    const existing = await Order.findOne(owner).select("status").lean();
    if (!existing) return { ok: false, code: 404, error: "Order not found" };
    return { ok: false, code: 400, error: `This order can no longer be cancelled (it is ${existing.status}).` };
  }
  const oldStatus = order.status;

  // Give the stock back (a duplicated draft never took any; refunded units were already restocked).
  if (order.stockDeducted !== false) {
    await Promise.all((order.items || []).map((item) => {
      const units = (item.quantity || 0) - (item.refundedQuantity || 0);
      if (units <= 0) return null;
      const variantTitle = item.selectedVariant?.title || "Standard";
      return variantTitle !== "Standard"
        ? Product.updateOne({ _id: item.productId, "variantCombinations.title": variantTitle }, { $inc: { "variantCombinations.$.stock": units, stock: units } })
        : Product.updateOne({ _id: item.productId }, { $inc: { stock: units } });
    }));
  }

  const paid = order.payment?.status === "Paid" || order.payment?.status === "Partially Refunded";
  const timeline = [{ status: "Cancelled", message: "Order cancelled by customer", source: "Customer" }];
  // The money was taken: staff see that it needs refunding (the customer doesn't see this note).
  if (paid) timeline.push({ status: "Cancelled", message: "The customer cancelled a paid order: refund the payment.", source: "System", staffOnly: true });
  const set = order.stockDeducted !== false ? { stockRestockedAt: new Date() } : {};
  const updated = await Order.findByIdAndUpdate(order._id, { $set: set, $push: { timeline: { $each: timeline } } }, { new: true });

  if (isUsageReleasingTransition(oldStatus, "Cancelled")) {
    try { await reconcilePromotionUsage(updated, -1); } catch (e) { console.error("[Customer cancel promotion usage]", e); }
  }
  pairoEvents.dispatch("ORDER_CANCELLED", { order: updated, origin: "customer" });
  return { ok: true, status: "Cancelled" };
}
