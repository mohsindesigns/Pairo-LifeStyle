import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Category from "@/models/Category";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  MAX_QUERY_LENGTH,
  tokenize,
  tokenRegex,
  productTokenClause,
  scoreProduct,
  VISIBLE_PRODUCT,
} from "./searchQuery";

// Lightweight storefront search. Public, rate limited, card fields only.
// Deliberately separate from /api/products (which returns the full catalog).
// Every word must match somewhere: name, SKU, descriptions, tags, category, colour/material options.

const MAX_PRODUCTS = 12;
const MAX_CATEGORIES = 4;
const CANDIDATE_LIMIT = 60;
const CARD_FIELDS = "name slug price compareAtPrice image images category categories primaryCategory isFeatured";

function topCategories(categories) {
  return [...categories]
    .sort((a, b) => (b.productCount || 0) - (a.productCount || 0) || a.name.localeCompare(b.name))
    .slice(0, 8)
    .map((c) => ({ name: c.name, slug: c.slug }));
}

export async function GET(req) {
  try {
    const rate = await checkRateLimit(req, { limit: 60, window: 60, keyPrefix: "SEARCH" });
    if (!rate.success) {
      return Response.json(
        { products: [], categories: [], message: "Too many searches. Please slow down." },
        { status: 429, headers: { "Retry-After": String(rate.resetIn || 60) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const rawQ = (searchParams.get("q") || "").slice(0, MAX_QUERY_LENGTH);
    const tokens = tokenize(rawQ);

    await dbConnect();

    const allCategories = await Category.find({
      isDeleted: { $ne: true },
      status: { $ne: "Draft" },
      type: { $ne: "blog" },
    })
      .select("name slug productCount")
      .lean();

    const headers = { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60" };

    if (tokens.length === 0) {
      return Response.json({ products: [], categories: [], topCategories: topCategories(allCategories) }, { headers });
    }

    const regexes = tokens.map(tokenRegex);
    const catById = new Map(allCategories.map((c) => [String(c._id), c]));

    // Categories whose name matches every word
    const matchedCategories = allCategories
      .filter((c) => regexes.every((re) => re.test(c.name || "")))
      .sort((a, b) => (b.productCount || 0) - (a.productCount || 0))
      .slice(0, MAX_CATEGORIES);

    // Products whose name holds every word come first, so description-only matches can't crowd them out.
    const byName = await Product.find({ ...VISIBLE_PRODUCT, $and: regexes.map((re) => ({ name: re })) })
      .select(CARD_FIELDS)
      .sort({ isFeatured: -1, createdAt: -1 })
      .limit(CANDIDATE_LIMIT)
      .lean();

    let candidates = byName;
    if (byName.length < CANDIDATE_LIMIT) {
      const perToken = regexes.map((re) =>
        productTokenClause(
          re,
          allCategories.filter((c) => re.test(c.name || "")).map((c) => c._id)
        )
      );
      const rest = await Product.find({
        ...VISIBLE_PRODUCT,
        _id: { $nin: byName.map((p) => p._id) },
        $and: perToken,
      })
        .select(CARD_FIELDS)
        .sort({ isFeatured: -1, createdAt: -1 })
        .limit(CANDIDATE_LIMIT - byName.length)
        .lean();
      candidates = byName.concat(rest);
    }

    const categoryNamesOf = (p) =>
      [p.primaryCategory, ...(p.categories || [])].map((id) => catById.get(String(id || ""))?.name).filter(Boolean);

    const scored = candidates.map((p) => ({ p, score: scoreProduct(p, regexes, rawQ, categoryNamesOf(p)) }));
    scored.sort((a, b) => b.score - a.score);

    const products = scored.slice(0, MAX_PRODUCTS).map(({ p }) => {
      const cat =
        catById.get(String(p.primaryCategory || "")) ||
        (p.categories && catById.get(String(p.categories[0]))) ||
        null;
      return {
        _id: String(p._id),
        name: p.name,
        slug: p.slug || null,
        price: p.price,
        compareAtPrice: p.compareAtPrice || null,
        image: (p.images && p.images[0]) || p.image || null,
        categoryName: cat?.name || p.category || "",
      };
    });

    return Response.json(
      { products, categories: matchedCategories.map((c) => ({ name: c.name, slug: c.slug })) },
      { headers }
    );
  } catch (error) {
    console.error("GET Search Error:", error);
    return Response.json({ products: [], categories: [], message: "Search unavailable" }, { status: 500 });
  }
}
