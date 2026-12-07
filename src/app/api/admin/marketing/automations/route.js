import { NextResponse } from "next/server";
import EmailAutomation from "@/models/EmailAutomation";
import Product from "@/models/Product";
import Order from "@/models/Order";
import { RECIPE_KEYS, buildRecipe } from "@/components/admin/marketing/automations/recipes";
import {
  requireMarketing,
  errorResponse,
  readJson,
  HttpError,
  isObjectId,
  computeStats,
  cacheStats,
  summarize,
} from "./_lib/server";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/automations?status=
// -> { automations: [summary + stats], counts: { all, active, paused, draft }, totals }
export async function GET(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const status = new URL(req.url).searchParams.get("status");
    const docs = await EmailAutomation.find({}).select("-stepRedirects").sort({ updatedAt: -1 }).lean();
    const stats = await computeStats(docs.map((d) => d._id));
    cacheStats(stats);
    const counts = { all: docs.length, active: 0, paused: 0, draft: 0 };
    for (const d of docs) counts[d.status] = (counts[d.status] || 0) + 1;
    const rows = docs
      .filter((d) => !status || status === "all" || d.status === status)
      .map((d) => ({ ...summarize(d), stats: stats.get(String(d._id)) }));
    const totals = { inFlow: 0, emailsSent: 0, opens: 0, clicks: 0, goal: 0 };
    for (const s of stats.values()) {
      totals.inFlow += s.inFlow;
      totals.emailsSent += s.emailsSent;
      totals.opens += s.opens;
      totals.clicks += s.clicks;
      totals.goal += s.goal;
    }
    return NextResponse.json({ automations: rows, counts, totals });
  } catch (e) {
    return errorResponse(e, "list");
  }
}

/** Real best sellers (by units ordered) when there is order history, else featured / newest products. */
async function pickProducts() {
  const published = { status: "Published", isDeleted: { $ne: true } };
  let bestSellerIds = [];
  let bestSellersAreReal = false;
  try {
    const top = await Order.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $sort: { createdAt: -1 } },
      { $limit: 2000 },
      { $unwind: "$items" },
      { $match: { "items.productId": { $ne: null } } },
      { $group: { _id: "$items.productId", units: { $sum: { $ifNull: ["$items.quantity", 1] } } } },
      { $sort: { units: -1 } },
      { $limit: 12 },
    ]);
    if (top.length >= 2) {
      const live = await Product.find({ _id: { $in: top.map((t) => t._id) }, ...published }).select("_id").lean();
      const liveSet = new Set(live.map((p) => String(p._id)));
      bestSellerIds = top.map((t) => String(t._id)).filter((id) => liveSet.has(id)).slice(0, 4);
      bestSellersAreReal = bestSellerIds.length >= 2;
    }
  } catch {
    // no order history: the recipe shows featured products instead
  }
  return { bestSellerIds, bestSellersAreReal };
}

// POST /api/admin/marketing/automations
//   { recipe: "welcome" | ... }      -> a draft built from the recipe
//   { name, description? }           -> an empty draft
//   { duplicateOf: id }              -> a draft copy of another flow
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await readJson(req);
    let data;
    if (body.recipe) {
      if (!RECIPE_KEYS.includes(body.recipe)) throw new HttpError(`Unknown recipe "${body.recipe}".`, 400);
      const products = await pickProducts();
      data = buildRecipe(body.recipe, products);
      // Keep names unique so two drafts from the same recipe can be told apart.
      const same = await EmailAutomation.countDocuments({ recipe: body.recipe });
      if (same > 0) data.name = `${data.name} (${same + 1})`;
    } else if (body.duplicateOf) {
      if (!isObjectId(String(body.duplicateOf))) throw new HttpError("Automation not found", 404);
      const src = await EmailAutomation.findById(body.duplicateOf).lean();
      if (!src) throw new HttpError("Automation not found", 404);
      data = {
        name: `${src.name} (copy)`.slice(0, 120),
        description: src.description,
        recipe: src.recipe,
        trigger: src.trigger,
        steps: src.steps,
        consentMode: src.consentMode,
        reEnroll: src.reEnroll,
        goal: src.goal,
      };
    } else {
      const name = String(body.name || "").trim().slice(0, 120);
      if (!name) throw new HttpError("Give the flow a name.", 400);
      data = { name, description: String(body.description || "").trim().slice(0, 500), trigger: { type: null, config: {} }, steps: [] };
    }
    const doc = await EmailAutomation.create({ ...data, status: "draft", createdBy: auth.staffId, updatedBy: auth.staffId });
    return NextResponse.json({ automation: summarize(doc.toObject()) }, { status: 201 });
  } catch (e) {
    return errorResponse(e, "create");
  }
}
