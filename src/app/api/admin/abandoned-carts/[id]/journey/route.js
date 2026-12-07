import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { loadVisitorJourney, loadCart, VISITOR_ID_RE } from "@/lib/visitorJourney-server";

/**
 * GET /api/admin/abandoned-carts/:id/journey
 * The cart and, when it is linked to one, the shopper's visitor journey (Orders › Abandoned Carts
 * › View journey). Needs the same permission as the carts list.
 */
export async function GET(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Cart not found" }, { status: 404 });

  try {
    await dbConnect();
    const cart = await loadCart({ _id: id });
    if (!cart) return NextResponse.json({ error: "Cart not found" }, { status: 404 });
    const journey = cart.visitorId && VISITOR_ID_RE.test(cart.visitorId)
      ? await loadVisitorJourney(cart.visitorId)
      : { visitorId: null, user: null, sessions: [] };
    return NextResponse.json({ success: true, ...journey, cart });
  } catch (error) {
    console.error("[abandoned-carts/journey]", error);
    return NextResponse.json({ error: "Failed to load the journey" }, { status: 500 });
  }
}
