import { NextResponse } from "next/server";
import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import { addTags, removeTags, addToList, removeFromList, logActivities, normalizeTags } from "@/lib/marketing/contacts";
import { NOT_ERASED } from "@/lib/marketing/segments";
import { logAction } from "@/lib/audit";
import { requireMarketing, buildContactFilter, errorResponse, jsonError, isObjectId, cleanName } from "../_lib/audience-server";
import { eraseContacts } from "../_lib/erase";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ACTIONS = ["tag", "untag", "add_to_list", "remove_from_list", "unsubscribe", "delete"];
const MAX_TARGETS = 50000;
const CHUNK = 10000; // contacts.js helpers accept at most 10,000 ids per call

/**
 * POST /api/admin/marketing/contacts/bulk
 * { action: tag|untag|add_to_list|remove_from_list|unsubscribe|delete,
 *   ids?: string[]  -- the selected rows, or
 *   filter?: { q, category, status, tag, list, segment }  -- "all contacts matching the current filters",
 *   tags?: string[] (tag/untag), listId? (lists), reason? (unsubscribe), confirm?: true (delete) }
 * -> { success, action, matched, modified }
 */
export async function POST(req) {
  const body = await req.json().catch(() => null);
  const action = body?.action;
  const auth = await requireMarketing(action === "delete" ? "delete" : "edit");
  if (auth.response) return auth.response;
  if (!body || typeof body !== "object") return jsonError("The request body must be JSON.", 400);
  if (!ACTIONS.includes(action)) return jsonError(`Unknown bulk action. Use one of: ${ACTIONS.join(", ")}.`, 400);

  try {
    let targetFilter;
    if (Array.isArray(body.ids)) {
      const ids = [...new Set(body.ids.map(String))];
      if (!ids.length) return jsonError("Select at least one contact.", 400);
      if (ids.length > MAX_TARGETS) return jsonError(`At most ${MAX_TARGETS.toLocaleString()} contacts per bulk action.`, 400);
      if (ids.some((i) => !isObjectId(i))) return jsonError("Invalid contact id in the selection.", 400);
      targetFilter = { $and: [NOT_ERASED, { _id: { $in: ids.map((i) => new mongoose.Types.ObjectId(i)) } }] };
    } else if (body.filter && typeof body.filter === "object") {
      targetFilter = (await buildContactFilter(body.filter)).filter;
    } else {
      return jsonError("Send the selected contact ids or the current filters.", 400);
    }

    const targets = await MarketingContact.find(targetFilter).select("_id email status unsubscribeReason").limit(MAX_TARGETS + 1).lean();
    if (targets.length > MAX_TARGETS) return jsonError(`That filter matches more than ${MAX_TARGETS.toLocaleString()} contacts. Narrow it down first.`, 400);
    const ids = targets.map((t) => t._id);
    let modified = 0;

    const inChunks = async (fn) => {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const r = await fn(ids.slice(i, i + CHUNK));
        modified += r?.modified || 0;
      }
    };

    switch (action) {
      case "tag":
      case "untag": {
        const tags = normalizeTags(Array.isArray(body.tags) ? body.tags : String(body.tags || "").split(","));
        if (!tags.length) return jsonError("Enter at least one tag.", 400, { field: "tags" });
        if (ids.length) await inChunks((chunk) => (action === "tag" ? addTags(chunk, tags) : removeTags(chunk, tags)));
        break;
      }
      case "add_to_list":
      case "remove_from_list": {
        if (!isObjectId(String(body.listId || ""))) return jsonError("Choose a list.", 400, { field: "listId" });
        if (ids.length) await inChunks((chunk) => (action === "add_to_list" ? addToList(chunk, body.listId) : removeFromList(chunk, body.listId)));
        else await (action === "add_to_list" ? addToList([], body.listId) : removeFromList([], body.listId)); // validates the list
        break;
      }
      case "unsubscribe": {
        const reason = cleanName(body.reason, 300) || `Unsubscribed in bulk by ${auth.session.user.email || "an admin"}`;
        const eligible = targets.filter((t) => t.status === "subscribed" || t.status === "not_subscribed");
        const now = new Date();
        for (let i = 0; i < eligible.length; i += 1000) {
          const chunk = eligible.slice(i, i + 1000);
          const r = await MarketingContact.updateMany(
            { _id: { $in: chunk.map((c) => c._id) }, status: { $in: ["subscribed", "not_subscribed"] } },
            { $set: { status: "unsubscribed", unsubscribedAt: now, unsubscribeReason: reason, "consent.marketing": false } }
          );
          modified += r.modifiedCount || 0;
          await logActivities(chunk.map((c) => ({ contactId: c._id, type: "unsubscribed", data: { reason, method: "admin_bulk", from: c.status }, at: now })));
        }
        break;
      }
      case "delete": {
        if (body.confirm !== true) return jsonError("Confirm the deletion.", 400, { field: "confirm" });
        const r = await eraseContacts(targets);
        modified = r.erased;
        await logAction(req, auth.session, "ERASE_MARKETING_CONTACTS", "marketing", { message: "Contacts erased in bulk (GDPR)", count: r.erased });
        break;
      }
      default:
        break;
    }

    return NextResponse.json({ success: true, action, matched: ids.length, modified });
  } catch (e) {
    return errorResponse(e, `contacts.bulk.${action}`);
  }
}
