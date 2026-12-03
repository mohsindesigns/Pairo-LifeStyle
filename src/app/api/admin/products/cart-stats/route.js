import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { getCartStats, getProductCartHistory } from "@/lib/productCartStats-server";

// GET                      -> { stats: { [productId]: { adds, units, adds30, lastAt, visitors, orderedUnits } }, trackingSince }
// GET ?productId=<id>      -> that product's complete add-to-cart history and summary
export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const productId = new URL(req.url).searchParams.get("productId");
    if (productId) {
      if (!mongoose.isValidObjectId(productId)) return NextResponse.json({ error: "Invalid product id" }, { status: 400 });
      // Customer names are personal data: only staff who may view customers see them; others see "Customer".
      const history = await getProductCartHistory(productId, { showCustomers: can(session.user, "customers.view") });
      if (!history) return NextResponse.json({ error: "Product not found" }, { status: 404 });
      return NextResponse.json(history, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(await getCartStats(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[cart-stats]", error);
    return NextResponse.json({ error: "Could not load cart analytics" }, { status: 500 });
  }
}
