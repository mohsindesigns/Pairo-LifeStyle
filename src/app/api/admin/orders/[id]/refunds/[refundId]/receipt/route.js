import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { orderLookupQuery } from "@/lib/orderLookup";
import { buildRefundReceiptPdf } from "@/lib/refunds/receiptPdf";
import { sendRefundReceipt, RefundError } from "@/lib/refunds/service";

export const runtime = "nodejs";

async function load(params) {
  await dbConnect();
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) throw new RefundError("Unauthorized", 401);
  const { id, refundId } = await params;
  const order = await orderLookupQuery(id);
  if (!order) throw new RefundError("Order not found", 404);
  const refund = order.refunds?.id(refundId);
  if (!refund) throw new RefundError("Refund not found", 404);
  if (refund.status !== "Completed") throw new RefundError("A receipt is only available once the refund is completed.");
  return { session, order, refund };
}

/** GET — the refund receipt PDF (anyone who can view orders). `?download=1` saves instead of opening. */
export async function GET(req, { params }) {
  try {
    const { session, order, refund } = await load(params);
    if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const pdf = await buildRefundReceiptPdf({ order, refund });
    const download = new URL(req.url).searchParams.get("download") === "1";
    return new NextResponse(pdf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="refund-receipt-${refund.receiptNumber || order.orderNumber}.pdf"`,
        "Content-Length": String(pdf.length),
      },
    });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[Refund receipt error]", error);
    return NextResponse.json({ error: "Failed to generate the refund receipt" }, { status: 500 });
  }
}

/** POST — email the receipt (PDF attached) to the customer. */
export async function POST(req, { params }) {
  try {
    const { session, order, refund } = await load(params);
    if (!can(session.user, "orders.update") && !can(session.user, "orders.refund")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    await sendRefundReceipt({ order, refundId: refund._id });
    const fresh = await orderLookupQuery(String(order._id));
    return NextResponse.json({ success: true, order: fresh });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[Refund receipt email error]", error);
    return NextResponse.json({ error: error.message || "Failed to send the refund receipt" }, { status: 500 });
  }
}
