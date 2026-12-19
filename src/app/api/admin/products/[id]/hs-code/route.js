import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { authOptions } from "../../../../auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import { logAction } from "@/lib/audit";
import { hsCodeError, normalizeProductCustoms } from "@/lib/customs";

// PATCH { hsCode?, description? } -> { hsCode, description }: sets the product's HS code and/or customs description
// (Customs tab), from the order's DHL box. A field left out, and the rest of the product, stays as it is.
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
    return NextResponse.json({ error: "Send the customs details as JSON." }, { status: 400 });
  }
  const fields = ["hsCode", "description"].filter((k) => body?.[k] !== undefined);
  if (fields.length === 0 || fields.some((k) => typeof body[k] !== "string")) {
    return NextResponse.json({ error: "Send the HS code or the customs description as text." }, { status: 400 });
  }
  const problem = hsCodeError(body.hsCode);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const clean = normalizeProductCustoms(body);

  try {
    await dbConnect();
    const before = await Product.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: Object.fromEntries(fields.map((k) => [`customs.${k}`, clean[k]])) },
      { projection: { name: 1, "customs.hsCode": 1, "customs.description": 1 } },
    ).lean();
    if (!before) return NextResponse.json({ error: "That product no longer exists." }, { status: 404 });
    const was = { hsCode: before.customs?.hsCode || "", description: before.customs?.description || "" };
    const now = { ...was, ...Object.fromEntries(fields.map((k) => [k, clean[k]])) };
    if (now.hsCode !== was.hsCode) {
      await logAction(req, session, "UPDATE_PRODUCT_HS_CODE", "products", { name: before.name, from: was.hsCode, to: now.hsCode }, id);
    }
    if (now.description !== was.description) {
      await logAction(req, session, "UPDATE_PRODUCT_CUSTOMS_DESCRIPTION", "products", { name: before.name, from: was.description, to: now.description }, id);
    }
    return NextResponse.json(now);
  } catch (error) {
    console.error("[products/hs-code]", error);
    return NextResponse.json({ error: "The customs details could not be saved." }, { status: 500 });
  }
}
