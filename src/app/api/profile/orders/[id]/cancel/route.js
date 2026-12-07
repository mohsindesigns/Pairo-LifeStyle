import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { cancelOrderByCustomer } from "@/lib/customerCancel";

export async function PATCH(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    const { id } = await params;
    // Needs a real account id: a missing id would be sent to MongoDB as null and match every guest order.
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const result = await cancelOrderByCustomer(id, session.user.id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.code });
    return NextResponse.json({ success: true, message: "Order cancelled." });
  } catch (error) {
    console.error("Cancellation Error:", error);
    return NextResponse.json({ error: "The order could not be cancelled. Please try again." }, { status: 500 });
  }
}
