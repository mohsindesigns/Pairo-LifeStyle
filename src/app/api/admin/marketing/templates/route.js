import EmailTemplate from "@/models/EmailTemplate";
import { ensureStarterTemplates, STARTER_ORDER } from "@/lib/marketing/render";
import { requireMarketing, readJson, json, errorResponse, templateFields } from "./_lib/http";
import { serializeTemplate, cleanContent, blankContent } from "./_lib/templates";

export const dynamic = "force-dynamic";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/admin/marketing/templates?q=&kind=all|mine|starters&category=campaign|automation
export async function GET(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    try {
      await ensureStarterTemplates();
    } catch (err) {
      console.error("[marketing:builder:templates] starter seeding failed:", err?.message);
    }
    const { searchParams } = new URL(req.url);
    const q = String(searchParams.get("q") || "").trim().slice(0, 100);
    const kind = searchParams.get("kind") || "all";
    const category = searchParams.get("category");

    const filter = {};
    if (kind === "mine") filter.isStarter = { $ne: true };
    else if (kind === "starters") filter.isStarter = true;
    if (category === "campaign" || category === "automation") filter.$or = [{ category }, { isStarter: true }];
    if (q) {
      const rx = { $regex: escapeRegex(q), $options: "i" };
      filter.$and = [{ $or: [{ name: rx }, { subject: rx }, { description: rx }] }];
    }

    const [docs, mine, starters] = await Promise.all([
      EmailTemplate.find(filter).sort({ updatedAt: -1 }).limit(300).lean(),
      EmailTemplate.countDocuments({ isStarter: { $ne: true } }),
      EmailTemplate.countDocuments({ isStarter: true }),
    ]);
    const order = (t) => {
      const i = STARTER_ORDER.indexOf(t.starterKey);
      return i < 0 ? 999 : i;
    };
    const own = docs.filter((t) => !t.isStarter);
    const starterDocs = docs.filter((t) => t.isStarter).sort((a, b) => order(a) - order(b));
    return json({ templates: [...own, ...starterDocs].map(serializeTemplate), counts: { mine, starters } });
  } catch (e) {
    return errorResponse(e, "templates:list");
  }
}

// POST /api/admin/marketing/templates  { name, subject?, preheader?, blocks?, design?, category? }
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await readJson(req);
    const set = cleanContent(templateFields(body, { requireName: true }));
    const blank = blankContent();
    const doc = await EmailTemplate.create({
      category: "campaign",
      blocks: blank.blocks,
      design: blank.design,
      ...set,
      isStarter: false,
      createdBy: auth.staffId || undefined,
      updatedBy: auth.staffId || undefined,
    });
    return json({ template: serializeTemplate(doc.toObject()) }, 201);
  } catch (e) {
    return errorResponse(e, "templates:create");
  }
}
