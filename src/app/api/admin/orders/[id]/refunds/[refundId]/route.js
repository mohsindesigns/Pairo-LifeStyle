import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { orderLookupQuery } from "@/lib/orderLookup";
import { reviewRefund, RefundError } from "@/lib/refunds/service";

/** POST { action: "approve" | "reject", reviewNote? } — admins only ("orders.refund"), never on their own request. */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id, refundId } = await params;
    const body = await req.json().catch(() => ({}));
    const order = await orderLookupQuery(id);
    const result = await reviewRefund({ order, refundId, user: session.user, action: body.action, reviewNote: body.reviewNote });
    return NextResponse.json({ success: true, order: result.order, refund: result.refund, emailError: result.emailError || null });
  } catch (error) {
    if (error instanceof RefundError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[Refund review error]", error);
    return NextResponse.json({ error: error.message || "Couldn't update the refund request" }, { status: 500 });
  }
}
