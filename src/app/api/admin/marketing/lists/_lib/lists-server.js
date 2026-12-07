// Helpers for the lists / segments API. Not a route.
import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import { compileRules, NOT_ERASED } from "@/lib/marketing/segments";
import { LIST_COLORS } from "@/components/admin/marketing/audience/constants";
import { HttpError, cleanName } from "../../contacts/_lib/audience-server";

const HEX = /^#[0-9a-f]{6}$/i;

/** Validate a create/update body. `partial` = PATCH (only given keys). Returns the $set object. */
export function readListInput(body, { partial = false, type } = {}) {
  if (!body || typeof body !== "object") throw new HttpError("The request body must be JSON.");
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = cleanName(body.name, 120);
    if (!name) throw Object.assign(new HttpError("Give it a name."), { field: "name" });
    out.name = name;
  }
  if (body.description !== undefined) out.description = String(body.description || "").trim().slice(0, 500);
  if (body.color !== undefined) {
    const c = String(body.color || "").trim();
    if (c && !HEX.test(c)) throw Object.assign(new HttpError("Colour must be a hex value like #2271b1."), { field: "color" });
    out.color = c || LIST_COLORS[0];
  }
  const t = type || body.type || "static";
  if (!partial) {
    if (!["static", "segment"].includes(t)) throw new HttpError('type must be "static" or "segment".');
    out.type = t;
  }
  if (t === "segment" && (!partial || body.rules !== undefined)) {
    const rules = body.rules && typeof body.rules === "object" ? body.rules : null;
    if (!rules || !Array.isArray(rules.conditions) || rules.conditions.length === 0) {
      throw Object.assign(new HttpError("Add at least one condition."), { field: "rules" });
    }
    compileRules(rules); // throws SegmentRuleError (400) with a readable message
    out.rules = { match: rules.match === "any" ? "any" : "all", conditions: rules.conditions };
  } else if (t === "static" && body.rules !== undefined && body.rules !== null) {
    throw new HttpError("Static lists have no rules.");
  }
  return out;
}

/** Live member counts: static lists from contact.lists, segments by evaluating their rules now. */
export async function countLists(lists) {
  const statics = lists.filter((l) => l.type !== "segment");
  const segments = lists.filter((l) => l.type === "segment");
  const result = new Map();
  if (statics.length) {
    const agg = await MarketingContact.aggregate([
      { $match: { ...NOT_ERASED, lists: { $in: statics.map((l) => new mongoose.Types.ObjectId(String(l._id))) } } },
      { $unwind: "$lists" },
      { $group: { _id: "$lists", n: { $sum: 1 }, subscribed: { $sum: { $cond: [{ $eq: ["$status", "subscribed"] }, 1, 0] } } } },
    ]);
    const by = new Map(agg.map((a) => [String(a._id), a]));
    for (const l of statics) {
      const a = by.get(String(l._id));
      result.set(String(l._id), { count: a?.n || 0, subscribed: a?.subscribed || 0 });
    }
  }
  await Promise.all(
    segments.map(async (s) => {
      try {
        const f = { $and: [compileRules(s.rules || {}), NOT_ERASED] };
        const [count, subscribed] = await Promise.all([
          MarketingContact.countDocuments(f),
          MarketingContact.countDocuments({ $and: [f, { status: "subscribed" }] }),
        ]);
        result.set(String(s._id), { count, subscribed });
      } catch (e) {
        result.set(String(s._id), { count: 0, subscribed: 0, error: e.message });
      }
    })
  );
  return result;
}

/** Campaigns / automations that reference a list or segment (raw collections: those models belong to others). */
export async function usagesOf(listId) {
  const oid = new mongoose.Types.ObjectId(String(listId));
  const sid = String(listId);
  const out = [];
  try {
    const camps = await mongoose.connection
      .collection("emailcampaigns")
      .find(
        { $or: [{ "audience.lists": { $in: [oid, sid] } }, { "audience.segments": { $in: [oid, sid] } }, { "audience.excludeLists": { $in: [oid, sid] } }] },
        { projection: { name: 1, status: 1 } }
      )
      .limit(50)
      .toArray();
    for (const c of camps) out.push({ kind: "campaign", _id: String(c._id), name: c.name || "Untitled campaign", status: c.status });
  } catch {
    /* campaigns not installed */
  }
  try {
    const autos = await mongoose.connection
      .collection("emailautomations")
      .find(
        {
          $or: [
            { "trigger.config.listId": { $in: [oid, sid] } },
            { "trigger.config.segmentId": { $in: [oid, sid] } },
            { "steps.config.listId": { $in: [oid, sid] } },
            { "steps.config.segmentId": { $in: [oid, sid] } },
          ],
        },
        { projection: { name: 1, status: 1 } }
      )
      .limit(50)
      .toArray();
    for (const a of autos) out.push({ kind: "automation", _id: String(a._id), name: a.name || "Untitled automation", status: a.status });
  } catch {
    /* automations not installed */
  }
  return out;
}

export function shapeList(l, counts) {
  const c = counts?.get(String(l._id));
  return {
    _id: String(l._id),
    name: l.name,
    description: l.description || "",
    type: l.type || "static",
    color: l.color || LIST_COLORS[0],
    rules: l.type === "segment" ? l.rules || { match: "all", conditions: [] } : undefined,
    count: c ? c.count : l.contactCount || 0,
    subscribed: c ? c.subscribed : undefined,
    error: c?.error,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}
