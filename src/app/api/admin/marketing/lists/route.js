import { NextResponse } from "next/server";
import MarketingList from "@/models/MarketingList";
import { escapeRegex } from "@/lib/marketing/segments";
import { requireMarketing, errorResponse, jsonError } from "../contacts/_lib/audience-server";
import { readListInput, countLists, shapeList } from "./_lib/lists-server";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/lists?type=static|segment&counts=0
// -> { lists: [static lists], segments: [segments] } each with a live member count (unless counts=0).
export async function GET(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const sp = new URL(req.url).searchParams;
    const type = sp.get("type");
    const filter = type === "static" || type === "segment" ? (type === "static" ? { type: { $ne: "segment" } } : { type: "segment" }) : {};
    const docs = await MarketingList.find(filter).sort({ name: 1 }).lean();
    const counts = sp.get("counts") === "0" ? null : await countLists(docs);
    if (counts) {
      // refresh the cached counts (display only)
      const now = new Date();
      const ops = docs
        .filter((d) => counts.get(String(d._id)) && counts.get(String(d._id)).count !== d.contactCount)
        .map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $set: { contactCount: counts.get(String(d._id)).count, countedAt: now } } } }));
      if (ops.length) MarketingList.bulkWrite(ops, { ordered: false }).catch(() => {});
    }
    const all = docs.map((d) => shapeList(d, counts));
    return NextResponse.json({ lists: all.filter((l) => l.type !== "segment"), segments: all.filter((l) => l.type === "segment") });
  } catch (e) {
    return errorResponse(e, "lists.list");
  }
}

// POST /api/admin/marketing/lists { name, description?, color?, type: "static"|"segment", rules? (segment) }
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await req.json().catch(() => null);
    const input = readListInput(body);
    const clash = await MarketingList.findOne({
      type: input.type === "segment" ? "segment" : { $ne: "segment" },
      name: new RegExp(`^${escapeRegex(input.name)}$`, "i"),
    }).select("_id").lean();
    if (clash) return jsonError(`A ${input.type === "segment" ? "segment" : "list"} called "${input.name}" already exists.`, 409, { field: "name" });
    const doc = await MarketingList.create({ ...input, createdBy: auth.staffId || undefined });
    const counts = await countLists([doc.toObject()]);
    return NextResponse.json({ success: true, list: shapeList(doc.toObject(), counts) }, { status: 201 });
  } catch (e) {
    if (e?.field) return jsonError(e.message, e.status || 400, { field: e.field });
    return errorResponse(e, "lists.create");
  }
}
