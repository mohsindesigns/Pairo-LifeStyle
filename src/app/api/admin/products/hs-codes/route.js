import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import SiteConfig from "@/models/SiteConfig";
import { summarizeHsCodes } from "@/lib/customs";

// GET -> { codes: [{ code, digits, products, description }], storeDefault: "4203.10" | "" }
// The HS codes already added to products (Customs tab), for the product editor's HS code picker.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    await dbConnect();
    const [rows, config] = await Promise.all([
      Product.find({ isDeleted: { $ne: true }, "customs.hsCode": { $nin: ["", null] } }).select("name customs").lean(),
      // Only the default HS code: never the rest of the DHL settings (credentials).
      SiteConfig.findOne({ key: "main" }).select("commerce.dhl.hsCode").lean(),
    ]);
    return NextResponse.json(
      { codes: summarizeHsCodes(rows), storeDefault: String(config?.commerce?.dhl?.hsCode || "").trim() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[products/hs-codes]", error);
    return NextResponse.json({ error: "Could not load the HS codes" }, { status: 500 });
  }
}
