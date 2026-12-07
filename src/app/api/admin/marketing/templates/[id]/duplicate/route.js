import EmailTemplate from "@/models/EmailTemplate";
import { requireMarketing, readJson, json, jsonError, errorResponse, isObjectId, badRequest } from "../../_lib/http";
import { serializeTemplate, cleanContent } from "../../_lib/templates";

export const dynamic = "force-dynamic";

// POST /api/admin/marketing/templates/[id]/duplicate  { name? }
// Copies a template (or a read-only starter: "Use template") into a new editable template.
export async function POST(req, { params }) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Template not found.", 404);
    const body = await readJson(req);
    const src = await EmailTemplate.findById(id).lean();
    if (!src) return jsonError("Template not found.", 404);

    let name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length > 120) throw badRequest("Name must be at most 120 characters.");
    if (!name) name = src.isStarter ? src.name : `${src.name} (copy)`.slice(0, 120);

    const content = cleanContent({ blocks: src.blocks, design: src.design });
    const doc = await EmailTemplate.create({
      name,
      description: src.isStarter ? "" : src.description || "",
      category: src.isStarter ? "campaign" : src.category === "automation" ? "automation" : "campaign",
      subject: src.subject || "",
      preheader: src.preheader || "",
      blocks: content.blocks,
      design: content.design,
      isStarter: false,
      createdBy: auth.staffId || undefined,
      updatedBy: auth.staffId || undefined,
    });
    return json({ template: serializeTemplate(doc.toObject()), from: { id: String(src._id), isStarter: Boolean(src.isStarter) } }, 201);
  } catch (e) {
    return errorResponse(e, "templates:duplicate");
  }
}
