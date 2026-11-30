import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { orderLookupQuery } from "@/lib/orderLookup";
import { can } from "@/lib/rbac";
import { createRefund, RefundError } from "@/lib/refunds/service";
import { reservedAmount } from "@/lib/refunds/calc";

/**
 * Amount-only refund (admins only), used by "Process Refund" on a cancelled order. With no `amount` it refunds the
 * whole remaining balance. It goes through the same refund service as item refunds
 * (/api/admin/orders/[id]/refunds), so it is recorded with a receipt like any other refund.
 */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session || !session.user.isStaff) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!can(session.user, "orders.refund")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const order = await orderLookupQuery(id);
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    // Everything not yet refunded or held by a pending refund request.
    const remaining = Math.max(0, (order.financials?.total || 0) - reservedAmount(order));
    const amount = body?.amount !== undefined && body?.amount !== null ? Number(body.amount) : remaining;

    const result = await createRefund({
      order,
      user: session.user,
      input: {
        items: [],
        amount,
        reason: body?.reason || (order.status === "Cancelled" ? "Order cancelled" : "Refund"),
        notifyCustomer: body?.notifyCustomer !== false,
      },
    });

    return NextResponse.json({ success: true, order: result.order, refundId: result.refund?.stripeRefundId, emailError: result.emailError || null });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Refund Error:", error);
    return NextResponse.json({ error: error.message || "Refund failed" }, { status: 500 });
  }
}
