import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { customerOrderView } from "@/lib/customerOrderView";

export async function GET(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);

    // Needs a real account id: a missing id would be sent to MongoDB as null and match every guest order.
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const order = await Order.findOne({ 
      _id: id, 
      "customer.userId": session.user.id,
      isDeleted: { $ne: true }
    }).populate('items.productId', 'images image').lean();

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const enrichedOrder = {
      // Internal notes, refund reviews and payment ids never reach the customer.
      ...customerOrderView(order),
      items: (order.items || []).map(item => ({
        ...item,
        image: item.image || item.productId?.images?.[0] || item.productId?.image || "/images/placeholder.jpg"
      }))
    };

    return NextResponse.json({ success: true, order: enrichedOrder });

  } catch (error) {
    console.error("Profile Order Fetch Error:", error);
    return NextResponse.json({ error: "Failed to fetch order details" }, { status: 500 });
  }
}
