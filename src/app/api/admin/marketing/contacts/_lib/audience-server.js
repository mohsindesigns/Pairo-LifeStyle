// Shared server helpers for the audience admin API (contacts, lists, segments). Not a route.
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import MarketingList from "@/models/MarketingList";
import { SOURCE_TYPES, CONTACT_STATUSES } from "@/lib/marketing/sources";
import { compileRules, escapeRegex, normalizeTag, NOT_ERASED, SegmentRuleError } from "@/lib/marketing/segments";

export function jsonError(error, status = 400, extra = {}) {
  return NextResponse.json({ error, ...extra }, { status });
}

/**
 * Staff session + marketing permission. Returns { session, staffId } or { response } to return as is.
 * @param {"view"|"create"|"edit"|"delete"|"publish"|"settings"} action
 */
export async function requireMarketing(action) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) return { response: jsonError("Unauthorized", 401) };
  if (!can(session.user, `marketing.${action}`)) return { response: jsonError("You don't have permission to do this.", 403) };
  await dbConnect();
  const staffId = mongoose.isValidObjectId(session.user.id) ? session.user.id : null;
  return { session, staffId };
}

/** Turns thrown errors into JSON responses (validation -> 400, everything else -> 500). */
export function errorResponse(e, where) {
  if (e instanceof SegmentRuleError || e?.status === 400) return jsonError(e.message, 400);
  if (e?.status && e.status >= 400 && e.status < 500) return jsonError(e.message, e.status);
  if (e?.name === "ValidationError" || e?.name === "CastError") return jsonError(e.message, 400);
  console.error(`[marketing:${where}]`, e);
  return jsonError("Something went wrong. Please try again.", 500);
}

export class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const isObjectId = (v) => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);
export const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  email: { email: 1 },
  "-email": { email: -1 },
  name: { firstName: 1, lastName: 1, email: 1 },
  "-name": { firstName: -1, lastName: -1, email: 1 },
  orders: { "stats.orders": 1, _id: 1 },
  "-orders": { "stats.orders": -1, _id: -1 },
  spent: { "stats.spent": 1, _id: 1 },
  "-spent": { "stats.spent": -1, _id: -1 },
  activity: { lastActivityAt: 1, _id: 1 },
  "-activity": { lastActivityAt: -1, _id: -1 },
};

/** last activity = latest of added / last order / last email / last open / last click / last source. */
export const LAST_ACTIVITY_EXPR = {
  $max: ["$createdAt", "$stats.lastOrderAt", "$stats.lastEmailedAt", "$stats.lastOpenAt", "$stats.lastClickAt", { $max: "$sources.at" }],
};

/**
 * Read the contact filters (from URLSearchParams or a plain object) and build the MarketingContact filter.
 * Supported: q, category, status, tag, list, segment, ids. Erased contacts are always hidden.
 * Returns { filter, parts } where parts holds each piece separately (used for the faceted tab counts).
 */
export async function buildContactFilter(input) {
  const get = (k) => {
    const v = input instanceof URLSearchParams ? input.get(k) : input?.[k];
    return v == null ? "" : Array.isArray(v) ? v : String(v).trim();
  };
  const parts = { base: [NOT_ERASED], category: null, status: null };

  const q = get("q");
  if (q && typeof q === "string") {
    const words = q.slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 4);
    if (words.length === 1) {
      const rx = new RegExp(escapeRegex(words[0]), "i");
      parts.base.push({ $or: [{ email: rx }, { firstName: rx }, { lastName: rx }] });
    } else {
      // "jane doe": every word must appear in the email or the first/last name
      for (const w of words) {
        const rx = new RegExp(escapeRegex(w), "i");
        parts.base.push({ $or: [{ email: rx }, { firstName: rx }, { lastName: rx }] });
      }
    }
  }

  const category = get("category");
  if (category && category !== "all") {
    if (!SOURCE_TYPES.includes(category)) throw new HttpError(`Unknown category "${category}".`);
    parts.category = { "sources.type": category };
  }

  const status = get("status");
  if (status && status !== "all") {
    const list = String(status).split(",").map((s) => s.trim()).filter(Boolean);
    for (const s of list) if (!CONTACT_STATUSES.includes(s)) throw new HttpError(`Unknown status "${s}".`);
    parts.status = list.length === 1 ? { status: list[0] } : { status: { $in: list } };
  }

  const tag = get("tag");
  if (tag && typeof tag === "string") parts.base.push({ tags: normalizeTag(tag) });

  for (const key of ["list", "segment"]) {
    const id = get(key);
    if (!id) continue;
    if (!isObjectId(id)) throw new HttpError(`Invalid ${key} id.`);
    const doc = await MarketingList.findById(id).select("type rules name").lean();
    if (!doc) throw new HttpError(`That ${key} no longer exists.`, 404);
    if (doc.type === "segment") parts.base.push(compileRules(doc.rules || {}));
    else parts.base.push({ lists: new mongoose.Types.ObjectId(id) });
  }

  const ids = get("ids");
  if (ids && ids.length) {
    const arr = (Array.isArray(ids) ? ids : String(ids).split(",")).map(String).filter(isObjectId).slice(0, 50000);
    parts.base.push({ _id: { $in: arr.map((i) => new mongoose.Types.ObjectId(i)) } });
  }

  const all = [...parts.base, parts.category, parts.status].filter(Boolean);
  return { filter: all.length === 1 ? all[0] : { $and: all }, parts };
}

export function andOf(...clauses) {
  const c = clauses.flat().filter(Boolean);
  return c.length === 0 ? {} : c.length === 1 ? c[0] : { $and: c };
}

/** Shape a contact for the admin table. */
export function shapeRow(d) {
  return {
    _id: String(d._id),
    email: d.email,
    firstName: d.firstName || "",
    lastName: d.lastName || "",
    status: d.status,
    categories: [...new Set((d.sources || []).map((s) => s.type).filter(Boolean))],
    tags: d.tags || [],
    lists: (d.lists || []).map(String),
    orders: d.stats?.orders || 0,
    spent: d.stats?.spent || 0,
    lastActivityAt: d.lastActivityAt || d.createdAt,
    createdAt: d.createdAt,
    isSeed: !!d.isSeed,
  };
}

export const ROW_PROJECTION = {
  email: 1, firstName: 1, lastName: 1, status: 1, "sources.type": 1, "sources.at": 1, tags: 1, lists: 1,
  "stats.orders": 1, "stats.spent": 1, "stats.lastOrderAt": 1, "stats.lastEmailedAt": 1, "stats.lastOpenAt": 1,
  "stats.lastClickAt": 1, createdAt: 1, isSeed: 1,
};

/** Optional dynamic import of a module someone else owns (returns null if it is not there yet). */
export async function optionalImport(loader) {
  try {
    return await loader();
  } catch (e) {
    if (e?.code === "MODULE_NOT_FOUND" || /Cannot find module|Module not found/i.test(String(e?.message))) return null;
    throw e;
  }
}

export function readJson(req) {
  return req.json().catch(() => {
    throw new HttpError("The request body must be JSON.");
  });
}

export function cleanName(v, max = 100) {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanTags(v) {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[;,|]/) : [];
  return [...new Set(arr.map(normalizeTag).filter(Boolean))].slice(0, 50);
}
