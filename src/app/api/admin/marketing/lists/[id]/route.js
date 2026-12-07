import { NextResponse } from "next/server";
import mongoose from "mongoose";
import MarketingList from "@/models/MarketingList";
import MarketingContact from "@/models/MarketingContact";
import { escapeRegex } from "@/lib/marketing/segments";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../../contacts/_lib/audience-server";
import { readListInput, countLists, shapeList, usagesOf } from "../_lib/lists-server";

export const dynamic = "force-dynamic";

async function load(id) {
  if (!isObjectId(id)) return null;
  return MarketingList.findById(id).lean();
}

// GET -> { list, usedBy: [{ kind, _id, name, status }] }
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("List not found.", 404);
    const [counts, usedBy] = await Promise.all([countLists([doc]), usagesOf(id)]);
    return NextResponse.json({ list: shapeList(doc, counts), usedBy });
  } catch (e) {
    return errorResponse(e, "lists.get");
  }
}

// PATCH { name?, description?, color?, rules? (segments) }
export async function PATCH(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("List not found.", 404);
    const body = await req.json().catch(() => null);
    const set = readListInput(body, { partial: true, type: doc.type || "static" });
    if (set.name && set.name.toLowerCase() !== doc.name.toLowerCase()) {
      const clash = await MarketingList.findOne({
        _id: { $ne: doc._id },
        type: doc.type === "segment" ? "segment" : { $ne: "segment" },
        name: new RegExp(`^${escapeRegex(set.name)}$`, "i"),
      }).select("_id").lean();
      if (clash) return jsonError(`A ${doc.type === "segment" ? "segment" : "list"} called "${set.name}" already exists.`, 409, { field: "name" });
    }
    const updated = await MarketingList.findByIdAndUpdate(doc._id, { $set: set }, { returnDocument: "after", runValidators: true }).lean();
    const counts = await countLists([updated]);
    return NextResponse.json({ success: true, list: shapeList(updated, counts) });
  } catch (e) {
    if (e?.field) return jsonError(e.message, e.status || 400, { field: e.field });
    return errorResponse(e, "lists.patch");
  }
}

// DELETE -> removes the list (static: also from every member; the contacts themselves stay).
// Refused while a scheduled or sending campaign / an active automation uses it.
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("delete");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await load(id);
    if (!doc) return jsonError("List not found.", 404);
    const usedBy = await usagesOf(id);
    const blocking = usedBy.filter((u) => (u.kind === "campaign" && ["scheduled", "sending"].includes(u.status)) || (u.kind === "automation" && u.status === "active"));
    if (blocking.length) {
      return jsonError(
        `It is used by ${blocking.map((b) => `the ${b.status} ${b.kind} "${b.name}"`).join(", ")}. Change or stop ${blocking.length > 1 ? "those" : "it"} first.`,
        409,
        { usedBy }
      );
    }
    let removedFrom = 0;
    if (doc.type !== "segment") {
      const r = await MarketingContact.updateMany({ lists: doc._id }, { $pull: { lists: new mongoose.Types.ObjectId(String(doc._id)) } });
      removedFrom = r.modifiedCount || 0;
    }
    await MarketingList.deleteOne({ _id: doc._id });
    return NextResponse.json({ success: true, removedFrom });
  } catch (e) {
    return errorResponse(e, "lists.delete");
  }
}
