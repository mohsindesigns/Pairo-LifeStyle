import EmailTemplate from "@/models/EmailTemplate";
import { requireMarketing, readJson, json, jsonError, errorResponse, templateFields, isObjectId } from "../_lib/http";
import { serializeTemplate, cleanContent, STARTER_READ_ONLY } from "../_lib/templates";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/templates/[id]
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Template not found.", 404);
    const doc = await EmailTemplate.findById(id).lean();
    if (!doc) return jsonError("Template not found.", 404);
    return json({ template: serializeTemplate(doc) });
  } catch (e) {
    return errorResponse(e, "templates:get");
  }
}

// PUT (or PATCH) /api/admin/marketing/templates/[id]
// { name?, subject?, preheader?, description?, blocks?, design?, category?, thumbnail?, expectedUpdatedAt? }
async function update(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Template not found.", 404);
    const body = await readJson(req);
    const set = cleanContent(templateFields(body));
    const doc = await EmailTemplate.findById(id).select("isStarter updatedAt").lean();
    if (!doc) return jsonError("Template not found.", 404);
    if (doc.isStarter) return jsonError(STARTER_READ_ONLY, 409);
    if (body.expectedUpdatedAt) {
      const expected = new Date(body.expectedUpdatedAt).getTime();
      if (Number.isFinite(expected) && doc.updatedAt && new Date(doc.updatedAt).getTime() > expected + 1) {
        return jsonError("Someone else saved this template after you opened it. Reload to see their changes, or save again to overwrite them.", 409, {
          conflict: true,
        });
      }
    }
    if (!Object.keys(set).length) return jsonError("Nothing to update.", 400);
    if (auth.staffId) set.updatedBy = auth.staffId;
    const saved = await EmailTemplate.findOneAndUpdate({ _id: id, isStarter: { $ne: true } }, { $set: set }, { returnDocument: "after", runValidators: true }).lean();
    if (!saved) return jsonError("Template not found.", 404);
    return json({ template: serializeTemplate(saved) });
  } catch (e) {
    return errorResponse(e, "templates:update");
  }
}

export const PUT = update;
export const PATCH = update;

// DELETE /api/admin/marketing/templates/[id]
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("delete");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Template not found.", 404);
    const doc = await EmailTemplate.findById(id).select("isStarter").lean();
    if (!doc) return jsonError("Template not found.", 404);
    if (doc.isStarter) return jsonError("Starter templates cannot be deleted.", 409);
    await EmailTemplate.deleteOne({ _id: id, isStarter: { $ne: true } });
    return json({ ok: true, id });
  } catch (e) {
    return errorResponse(e, "templates:delete");
  }
}
