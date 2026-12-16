import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { authOptions } from "../../../../auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import { logAction } from "@/lib/audit";
import { hsCodeError, normalizeProductCustoms } from "@/lib/customs";

// PATCH { hsCode } -> { hsCode }: sets only the product's HS code (Customs tab), from the order's DHL box. The rest of
// the product, its customs description and country included, stays as it is.
export async function PATCH(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.edit")) return NextResponse.json({ error: "You don't have permission to edit products." }, { status: 403 });

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Invalid product id" }, { status: 400 });

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send the HS code as JSON." }, { status: 400 });
  }
  if (typeof body?.hsCode !== "string") return NextResponse.json({ error: "Send the HS code as text." }, { status: 400 });
  const problem = hsCodeError(body.hsCode);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const { hsCode } = normalizeProductCustoms({ hsCode: body.hsCode });

  try {
    await dbConnect();
    const before = await Product.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: { "customs.hsCode": hsCode } },
      { projection: { name: 1, "customs.hsCode": 1 } },
    ).lean();
    if (!before) return NextResponse.json({ error: "That product no longer exists." }, { status: 404 });
    await logAction(req, session, "UPDATE_PRODUCT_HS_CODE", "products", { name: before.name, from: before.customs?.hsCode || "", to: hsCode }, id);
    return NextResponse.json({ hsCode });
  } catch (error) {
    console.error("[products/hs-code]", error);
    return NextResponse.json({ error: "The HS code could not be saved." }, { status: 500 });
  }
}
