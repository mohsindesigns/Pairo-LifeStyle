import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import Order from "@/models/Order";

const STATUSES = ["Pending", "Completed", "Rejected", "Failed"];

/** GET ?status=Pending — refunds and refund requests across all orders, newest first, plus a count per status. */
export async function GET(req) {
  await dbConnect();
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const requested = new URL(req.url).searchParams.get("status");
  const status = STATUSES.includes(requested) ? requested : null;

  const base = [
    { $match: { isDeleted: { $ne: true }, "refunds.0": { $exists: true } } },
    { $unwind: "$refunds" },
  ];
  const [rows, counts] = await Promise.all([
    Order.aggregate([
      ...base,
      ...(status ? [{ $match: { "refunds.status": status } }] : []),
      { $sort: { "refunds.requestedAt": -1 } },
      { $limit: 200 },
      {
        $project: {
          orderId: "$_id",
          orderNumber: 1,
          customerName: "$shippingAddress.fullName",
          customerEmail: "$customer.email",
          orderTotal: "$financials.total",
          currency: "$financials.currency",
          refundedAmount: "$payment.refundedAmount",
          refund: "$refunds",
        },
      },
    ]),
    Order.aggregate([...base, { $group: { _id: "$refunds.status", n: { $sum: 1 } } }]),
  ]);

  return NextResponse.json({
    success: true,
    rows,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
    canApprove: can(session.user, "orders.refund"),
    currentUserId: session.user.id,
  });
}
