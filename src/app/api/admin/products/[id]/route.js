import { getServerSession } from "next-auth";
import { authOptions } from "../../../auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import { can } from "@/lib/rbac";
import { NextResponse } from "next/server";
import { planProductRedirects, applyProductRedirects } from "@/lib/product-redirects";
import { slugify, uniqueSlug } from "@/lib/admin-products-utils";
import { hsCodeError, normalizeProductCustoms } from "@/lib/customs";

// GET single product with relations
export async function GET(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  await dbConnect();
  try {
    const product = await Product.findById(id)
      .populate('categories')
      .populate('primaryCategory')
      .populate('collections')
      .populate('relatedProducts')
      .populate('upsellProducts');
      
    if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(product);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// PUT update product with full schema support
export async function PUT(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  await dbConnect();
  try {
    const data = await req.json();
    // A plain save never trashes or restores: that goes through DELETE and the restore action (which also record the
    // status the product had). Without this, anyone with products.edit could trash any product, or bring one back
    // from the Trash as Published, by adding the trash fields to the body.
    delete data.isDeleted; delete data.deletedAt; delete data.statusBeforeTrash;
    if ("customs" in data) {
      const problem = hsCodeError(data.customs?.hsCode);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      data.customs = normalizeProductCustoms(data.customs);
    }
    
    const oldProduct = await Product.findById(id).populate('categories').populate('primaryCategory');
    if (!oldProduct) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Resolve slug: if manually edited by admin keep as-is; otherwise auto-generate from name
    let slug = data.slug;
    const slugManuallyEdited = data.slugManuallyEdited === true;
    if (!slugManuallyEdited && data.name && (!slug || slug === "")) {
      slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    }
    if (!slug) slug = oldProduct.slug || "product";

    // Unique across ALL products (trashed ones still hold their slug in the unique index)
    const finalSlug = slugify(slug) === oldProduct.slug
      ? oldProduct.slug
      : await uniqueSlug(slugify(slug) || "product", (candidate) => Product.exists({ slug: candidate, _id: { $ne: id } }));
    data.slug = finalSlug;

    // Old URLs 301 to the new one when the slug or primary category changes
    const redirects = await planProductRedirects(id, data);

    const product = await Product.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true });
    await applyProductRedirects(redirects);
    return NextResponse.json(product);
  } catch (error) {
    console.error("PUT Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// DELETE (Move to Trash)
export async function DELETE(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "products.delete")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  await dbConnect();
  try {
    const product = await Product.findById(id);
    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    if (product.isDeleted) {
      // Clean up media usage references
      try {
        const { removeMediaUsage, findMediaByUrl } = await import("@/lib/mediaUsage");
        const productImages = [
          ...(product.images || []),
          product.seo?.ogImage,
          ...(product.variantCombinations || []).map(v => v.image)
        ].filter(Boolean);

        for (const url of productImages) {
          const media = await findMediaByUrl(url);
          if (media) {
            await removeMediaUsage(media._id, 'Product', id);
          }
        }
      } catch (mediaErr) {
        console.error("Failed to clean up media usage references:", mediaErr);
      }

      // Clean related and upsell product references
      await Product.updateMany({ relatedProducts: id }, { $pull: { relatedProducts: id } });
      await Product.updateMany({ upsellProducts: id }, { $pull: { upsellProducts: id } });

      await Product.findByIdAndDelete(id);
      return NextResponse.json({ message: "Product permanently deleted" });
    } else {
      // Remember the pre-trash status so a restore can put it back (not a schema field → strict:false).
      const trashed = await Product.findByIdAndUpdate(
        id,
        { $set: { isDeleted: true, deletedAt: new Date(), status: 'Draft', statusBeforeTrash: product.status || 'Draft' } },
        { new: true, strict: false }
      );
      return NextResponse.json({ message: "Product moved to trash", product: trashed });
    }
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
