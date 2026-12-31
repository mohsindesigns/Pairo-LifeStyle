import Product from "@/models/Product";
import { productCard } from "@/lib/marketing/render";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import { requireMarketing, json, errorResponse } from "../_lib/http";

export const dynamic = "force-dynamic";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FIELDS = "name slug price compareAtPrice images image variantCombinations.price status";

/**
 * GET /api/admin/marketing/products-lookup?q=jacket&limit=24   search published products by name
 * GET /api/admin/marketing/products-lookup?ids=a,b,c         the given products, in that order
 * -> { items: [{ id, name, slug, photo, price, priceLabel }] } (published, not deleted, only)
 */
export async function GET(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { searchParams } = new URL(req.url);
    const published = { status: "Published", isDeleted: { $ne: true } };
    const currency = await getStoreCurrency();
    const shape = (p) => {
      const c = productCard(p, currency);
      return { id: c.id, name: c.name, slug: c.slug, photo: c.image, price: c.price, priceLabel: c.priceLabel };
    };
    const idsParam = searchParams.get("ids");
    if (idsParam !== null) {
      const ids = idsParam.split(",").map((s) => s.trim()).filter((s) => /^[0-9a-f]{24}$/i.test(s)).slice(0, 50);
      if (!ids.length) return json({ items: [] });
      const docs = await Product.find({ _id: { $in: ids }, ...published }).select(FIELDS).lean();
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      return json({ items: ids.map((id) => byId.get(id)).filter(Boolean).map(shape) });
    }
    const q = String(searchParams.get("q") || "").trim().slice(0, 80);
    const limit = Math.max(1, Math.min(48, parseInt(searchParams.get("limit") || "24", 10) || 24));
    const filter = { ...published };
    if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: "i" } }, { sku: { $regex: `^${escapeRegex(q)}`, $options: "i" } }];
    const docs = await Product.find(filter).select(FIELDS).sort({ name: 1 }).limit(limit).lean();
    return json({ items: docs.map(shape) });
  } catch (e) {
    return errorResponse(e, "products-lookup");
  }
}
