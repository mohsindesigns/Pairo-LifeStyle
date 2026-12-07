import { NextResponse } from "next/server";
import SignupForm from "@/models/SignupForm";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../contacts/_lib/audience-server";
import { readFormInput, refreshStorefront, shapeForm } from "./_lib/forms-server";
import { blankForm, FORM_TYPE_IDS } from "@/lib/signupForms/defaults";
import { ensureLegacyPopupMigrated, statsByForm, summariseStats } from "@/lib/signupForms/server";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/forms -> { forms, counts: { all, live, draft }, totals: { views, signups, rate, best } }
// (last 30 days). The first load also turns the old Settings › General › Popup into a form, once.
export async function GET() {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    await ensureLegacyPopupMigrated();
    const docs = await SignupForm.find({ isDeleted: { $ne: true } })
      .select("name status type kind contentMode rules.pages rules.trigger rules.priority legacyKey updatedAt createdAt")
      .sort({ updatedAt: -1 })
      .lean();
    const stats = await statsByForm(30);
    const forms = docs.map((d) => shapeForm(d, stats));
    return NextResponse.json({
      forms,
      counts: { all: forms.length, live: forms.filter((f) => f.status === "live").length, draft: forms.filter((f) => f.status !== "live").length },
      totals: summariseStats(forms, stats),
    });
  } catch (e) {
    return errorResponse(e, "forms.list");
  }
}

// POST { type, name } creates a draft; { duplicateOf } copies a form as a draft.
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await req.json().catch(() => ({}));
    let input;
    if (body.duplicateOf) {
      if (!isObjectId(String(body.duplicateOf))) return jsonError("Form not found.", 404);
      const src = await SignupForm.findOne({ _id: body.duplicateOf, isDeleted: { $ne: true } }).lean();
      if (!src) return jsonError("Form not found.", 404);
      const { _id, legacyKey, createdAt, updatedAt, __v, createdBy, updatedBy, ...rest } = src;
      void _id; void legacyKey; void createdAt; void updatedAt; void __v; void createdBy; void updatedBy;
      input = readFormInput({ ...rest, name: `${src.name} (copy)`.slice(0, 120), status: "draft" });
    } else {
      const type = FORM_TYPE_IDS.includes(body.type) ? body.type : "popup";
      input = readFormInput({ ...blankForm(type), name: body.name || "", status: "draft" });
    }
    const doc = await SignupForm.create({ ...input, createdBy: auth.staffId || null, updatedBy: auth.staffId || null });
    refreshStorefront();
    return NextResponse.json({ success: true, form: shapeForm(doc.toObject()) }, { status: 201 });
  } catch (e) {
    if (e?.field) return jsonError(e.message, e.status || 400, { field: e.field });
    return errorResponse(e, "forms.create");
  }
}
