import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import ShipmentDocument from "@/models/ShipmentDocument";
import { orderLookupQuery } from "@/lib/orderLookup";

export const dynamic = "force-dynamic";

const TYPES = ["label", "invoice"];

/** GET ?type=label|invoice: the PDF DHL returned for the order's shipment (the latest one stored). */
export async function GET(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const type = new URL(req.url).searchParams.get("type") || "label";
    if (!TYPES.includes(type)) return NextResponse.json({ error: "Ask for the label or the invoice." }, { status: 400 });

    const order = await orderLookupQuery(id).select("orderNumber").lean();
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const doc = await ShipmentDocument.findOne({ orderId: order._id, carrier: "DHL", typeCode: type }).sort({ createdAt: -1, _id: -1 });
    if (!doc?.content?.length) {
      return NextResponse.json({ error: type === "invoice" ? "There is no DHL commercial invoice for this order." : "There is no DHL label for this order." }, { status: 404 });
    }

    const bytes = new Uint8Array(doc.content);
    const orderNumber = String(order.orderNumber || order._id).replace(/[^A-Za-z0-9_-]/g, "");
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="DHL-${type}-${orderNumber}.pdf"`,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[DHL Document Error]", error);
    return NextResponse.json({ error: "The DHL document could not be loaded. Please try again." }, { status: 500 });
  }
}
