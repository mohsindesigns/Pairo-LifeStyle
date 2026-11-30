import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { orderLookupQuery } from "@/lib/orderLookup";
import { quoteRefund } from "@/lib/refunds/calc";
import { createRefund, canRequestRefund, canRefundNow, RefundError } from "@/lib/refunds/service";

/**
 * POST — refund selected items of an order.
 *   body: { items: [{ itemId, quantity }], includeShipping, amount?, reason, note, restock, notifyCustomer, preview? }
 *   preview: true only returns the calculated amounts. Otherwise admins ("orders.refund") refund right away through
 *   Stripe, and staff with "orders.refund_request" create a Pending request for an admin to approve.
 */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!canRequestRefund(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const order = await orderLookupQuery(id);
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const input = {
      items: Array.isArray(body.items) ? body.items : [],
      includeShipping: Boolean(body.includeShipping),
      amount: body.amount,
      reason: body.reason,
      note: body.note,
      restock: body.restock,
      notifyCustomer: body.notifyCustomer,
    };

    if (body.preview) {
      const quote = quoteRefund(order, input);
      return NextResponse.json({ success: quote.ok, quote, willRunNow: canRefundNow(session.user) });
    }

    const result = await createRefund({ order, user: session.user, input });
    return NextResponse.json({
      success: true,
      executed: result.executed,
      order: result.order,
      refund: result.refund,
      emailError: result.emailError || null,
    });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[Item refund error]", error);
    return NextResponse.json({ error: error.message || "Refund failed" }, { status: 500 });
  }
}
