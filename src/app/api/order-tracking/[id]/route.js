import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import "@/models/Category";
import { checkRateLimit } from "@/lib/rateLimit";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { isValidOrderTrackingKey } from "@/lib/orderAccess";
import { trackingProgress, carrierChoice, formatTrackingNumber } from "@/lib/orderTracking";

export async function GET(req, { params }) {
  try {
    const rateCheck = await checkRateLimit(req, { limit: 30, window: 60, keyPrefix: "ORDER_TRACKING" });
    if (!rateCheck.success) {
      return NextResponse.json({ error: `Too many requests. Please wait ${rateCheck.resetIn} seconds before trying again.` }, { status: 429 });
    }

    await dbConnect();

    const { id } = await params;

    // Only the order's own id is accepted. Order numbers (PAI-1001, PAI-1002, ...) are sequential, so looking an order up
    // by number let anyone walk through every customer's address, phone and payment details. The id is only handed to the
    // buyer by checkout, and by /api/track-order after they prove the order's email address.
    if (!/^[0-9a-fA-F]{24}$/.test(String(id))) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // Orders an admin moved to the Trash are not viewable by the customer.
    const order = await Order.findOne({ _id: id, isDeleted: { $ne: true } });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // The id alone is not enough (ids are partly predictable): the link's key, the signed-in owner,
    // or staff. Every refusal looks like "not found", so it doesn't confirm the order exists.
    const key = new URL(req.url).searchParams.get("k");
    if (!isValidOrderTrackingKey(order._id, key)) {
      const session = await getServerSession(authOptions);
      const ownerId = order.customer?.userId ? String(order.customer.userId) : null;
      const allowed = session?.user?.isStaff || (session?.user?.id && ownerId && ownerId === String(session.user.id));
      if (!allowed) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // Only what the success and tracking pages show. Payment-provider ids, older staff-written notes and the
    // promotion rule snapshots stay on the server. Staff entries for the order's CURRENT status (the "Shipped" /
    // "Delivered" milestones the customer is meant to see) are kept: the same rule the tracking page applies.
    const financials = order.financials || {};
    // Each item's category, for the purchase event the success page reports.
    const products = await Product.find({ _id: { $in: (order.items || []).map((i) => i.productId).filter(Boolean) } })
      .select("primaryCategory categories").populate("primaryCategory", "name").populate("categories", "name").lean().catch(() => []);
    const categoryOf = new Map(products.map((p) => [String(p._id), p.primaryCategory?.name || p.categories?.find((c) => c?.name)?.name || ""]));
    const payment = order.payment || {};
    const tracking = order.tracking || {};
    const safeOrder = {
      orderNumber: order.orderNumber,
      status: order.status,
      items: (order.items || []).map((i) => ({ ...i.toObject(), category: categoryOf.get(String(i.productId)) || "" })),
      financials: {
        subtotal: financials.subtotal,
        shippingCost: financials.shippingCost,
        tax: financials.tax,
        discountTotal: financials.discountTotal,
        affiliateDiscountAmount: financials.affiliateDiscountAmount,
        total: financials.total,
        currency: financials.currency,
        promoCode: financials.promoCode,
      },
      shippingAddress: order.shippingAddress,
      payment: { method: payment.method, status: payment.status, paidAt: payment.paidAt, receiptUrl: payment.receiptUrl },
      // Never the staff-only notes (tracking changed, email failed); staff entries only for the current status.
      timeline: (order.timeline || [])
        .filter((entry) => !entry.staffOnly && (entry.source !== "Admin" || entry.status === order.status))
        .map((entry) => ({ status: entry.status, message: entry.message, timestamp: entry.timestamp })),
      createdAt: order.createdAt,
      // The parcel, once there is a tracking number (from the Edit order screen or the CRM).
      shipment: tracking.number ? {
        carrier: tracking.carrier || "",
        carrierKey: carrierChoice(tracking.carrier),
        trackingNumber: tracking.number,
        trackingNumberDisplay: formatTrackingNumber(tracking.number),
        trackingUrl: /^https:\/\//i.test(tracking.url || "") ? tracking.url : "",
        shippedAt: tracking.shippedAt || null,
        estimatedDelivery: tracking.estimatedDelivery || null,
      } : null,
      shippingMethod: order.shippingSnapshot?.methodName || "",
      // Completed refunds: the amount and when, for a refunded order's notice.
      refunded: (order.refunds || []).filter((r) => r.status === "Completed")
        .reduce((acc, r) => ({ amount: acc.amount + (Number(r.amounts?.total) || 0), at: r.completedAt || acc.at }), { amount: 0, at: null }),
      // When each of the five steps was reached (dates only, worked out from the full timeline).
      progress: trackingProgress(order),
    };

    return NextResponse.json({ success: true, order: safeOrder });

  } catch (error) {
    console.error("Order Tracking Fetch Error:", error);
    return NextResponse.json({ error: "Failed to fetch order details" }, { status: 500 });
  }
}
