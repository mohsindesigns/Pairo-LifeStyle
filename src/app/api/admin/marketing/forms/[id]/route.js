import { NextResponse } from "next/server";
import SignupForm from "@/models/SignupForm";
import FormSignup from "@/models/FormSignup";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../../contacts/_lib/audience-server";
import { readFormInput, refreshStorefront, shapeForm } from "../_lib/forms-server";
import { statsByForm } from "@/lib/signupForms/server";

export const dynamic = "force-dynamic";

async function load(id) {
  if (!isObjectId(id)) return null;
  return SignupForm.findOne({ _id: id, isDeleted: { $ne: true } }).lean();
}

// GET -> { form (with 30-day stats), signupCount }
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("Form not found.", 404);
    const [stats, signupCount] = await Promise.all([statsByForm(30), FormSignup.countDocuments({ formId: doc._id })]);
    return NextResponse.json({ form: shapeForm(doc, stats), signupCount });
  } catch (e) {
    return errorResponse(e, "forms.get");
  }
}

// PUT { ...form } saves the whole form (the editor sends everything it has).
export async function PUT(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("Form not found.", 404);
    const body = await req.json().catch(() => null);
    const input = readFormInput(body, doc);
    const updated = await SignupForm.findOneAndUpdate(
      { _id: doc._id, isDeleted: { $ne: true } },
      { $set: { ...input, updatedBy: auth.staffId || null } },
      { returnDocument: "after" }
    ).lean();
    if (!updated) return jsonError("This form was deleted while you were editing it.", 404);
    refreshStorefront();
    const stats = await statsByForm(30);
    return NextResponse.json({ success: true, form: shapeForm(updated, stats) });
  } catch (e) {
    if (e?.field) return jsonError(e.message, e.status || 400, { field: e.field });
    return errorResponse(e, "forms.update");
  }
}

// DELETE moves the form to the trash (it stops showing at once; its sign-ups and contacts stay).
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("delete");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("Form not found.", 404);
    await SignupForm.updateOne({ _id: doc._id }, { $set: { isDeleted: true, deletedAt: new Date(), status: "draft", updatedBy: auth.staffId || null } });
    refreshStorefront();
    return NextResponse.json({ success: true });
  } catch (e) {
    return errorResponse(e, "forms.delete");
  }
}
