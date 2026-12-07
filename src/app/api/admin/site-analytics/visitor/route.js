import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { loadVisitorJourney, loadCart, VISITOR_ID_RE } from "@/lib/visitorJourney-server";

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "analytics.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const visitorId = new URL(req.url).searchParams.get("visitorId") || "";
  if (!VISITOR_ID_RE.test(visitorId)) {
    return NextResponse.json({ error: "Invalid visitorId" }, { status: 400 });
  }

  try {
    await dbConnect();
    const journey = await loadVisitorJourney(visitorId);
    // The visitor's latest abandoned cart, for staff who may see carts: where they stopped.
    const cart = can(session.user, "orders.view") ? await loadCart({ visitorId }) : null;
    return NextResponse.json({ success: true, ...journey, cart });
  } catch (error) {
    console.error("Visitor journey error:", error);
    return NextResponse.json({ error: "Failed to load journey" }, { status: 500 });
  }
}
