// GET /api/admin/marketing/campaigns/starting-points
//   → { starters: [...], templates: [...] }  what the Content step can start from (blocks + design included)
import dbConnect from "@/lib/db";
import EmailTemplate from "@/models/EmailTemplate";
import { STARTER_TEMPLATES } from "@/lib/marketing/render";
import { guard, ok, serverError } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  try {
    await dbConnect();
    const saved = await EmailTemplate.find({ isStarter: { $ne: true } })
      .select("name description category subject preheader blocks design thumbnail updatedAt")
      .sort({ updatedAt: -1 }).limit(60).lean();
    return ok({
      starters: STARTER_TEMPLATES.map((s) => ({
        id: `starter:${s.key}`, key: s.key, name: s.name, description: s.description || "",
        subject: s.subject || "", preheader: s.preheader || "", blocks: s.blocks || [], design: s.design || {},
      })),
      templates: saved.map((t) => ({
        id: String(t._id), templateId: String(t._id), name: t.name, description: t.description || "", category: t.category,
        subject: t.subject || "", preheader: t.preheader || "", blocks: Array.isArray(t.blocks) ? t.blocks : [], design: t.design || {},
        thumbnail: t.thumbnail || "", updatedAt: t.updatedAt,
      })),
    });
  } catch (err) {
    return serverError(err, "starting points");
  }
}
