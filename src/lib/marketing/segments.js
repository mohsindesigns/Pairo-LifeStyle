// Audience engine for email marketing (owner: audience).
//
// - compileRules(rules)          pure: segment rules ({ match, conditions }) -> MongoDB filter for MarketingContact.
// - buildAudienceFilter(audience) async: campaign/automation audience -> MongoDB filter, ALWAYS consent-gated.
// - countAudience(audience)       async: number of contacts the audience would reach.
// - previewAudience(audience, n)  async: { count, sample } with a few contacts for previews.
//
// Segments are dynamic: a segment is a MarketingList of type "segment" whose rules are compiled
// again every time it is used, so the result always reflects the contacts as they are right now.
// Static lists are plain membership: MarketingContact.lists holds the list ids.

import mongoose from "mongoose";
import crypto from "crypto";
import { SOURCE_TYPES, CONTACT_STATUSES } from "./sources";
import { SEGMENT_FIELDS, SEGMENT_OPS } from "@/components/admin/marketing/audience/segment-fields";

const DAY = 24 * 60 * 60 * 1000;
const MAX_CONDITIONS = 50;
const MAX_TOTAL_CONDITIONS = 200; // across all nested groups (50^3 would be a 125,000-clause filter)
const MAX_DEPTH = 3;
const MAX_STRING = 200;
const MAX_VALUES = 100;

export class SegmentRuleError extends Error {
  constructor(message) {
    super(message);
    this.name = "SegmentRuleError";
    this.status = 400;
  }
}

// ── field registry ─────────────────────────────────────────────────────────────────────────
// Defined in a client-safe module so the rule builder UI and this compiler always agree.
export { SEGMENT_FIELDS, SEGMENT_OPS, VALUELESS_OPS, FIELD_GROUPS, opLabel } from "@/components/admin/marketing/audience/segment-fields";

// ── helpers ───────────────────────────────────────────────────────────────────────────────
export function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function label(field, op) {
  return `"${SEGMENT_FIELDS[field]?.label || field}" ${SEGMENT_OPS[op] || op}`;
}

function readString(field, op, value) {
  if (typeof value !== "string" && typeof value !== "number") throw new SegmentRuleError(`${label(field, op)} needs a text value.`);
  const s = String(value).trim();
  if (!s) throw new SegmentRuleError(`${label(field, op)} needs a value.`);
  if (s.length > MAX_STRING) throw new SegmentRuleError(`${label(field, op)}: the value is too long (max ${MAX_STRING} characters).`);
  return s;
}

function readList(field, op, value, readOne) {
  const arr = Array.isArray(value) ? value : [value];
  if (arr.length === 0) throw new SegmentRuleError(`${label(field, op)} needs at least one value.`);
  if (arr.length > MAX_VALUES) throw new SegmentRuleError(`${label(field, op)}: too many values (max ${MAX_VALUES}).`);
  return [...new Set(arr.map((v) => readOne(v)).map(String))].map((v) => (readOne.wrap ? readOne.wrap(v) : v));
}

function readEnum(field, op, value, allowed) {
  return readList(field, op, value, (v) => {
    const s = typeof v === "string" ? v.trim() : "";
    if (!allowed.includes(s)) throw new SegmentRuleError(`${label(field, op)}: "${String(v)}" is not a valid option.`);
    return s;
  });
}

function readObjectIds(field, op, value) {
  const reader = (v) => {
    const s = typeof v === "string" ? v.trim() : v && typeof v === "object" && v._bsontype ? String(v) : "";
    if (!mongoose.isValidObjectId(s) || !/^[a-f0-9]{24}$/i.test(s)) throw new SegmentRuleError(`${label(field, op)}: "${String(v)}" is not a valid list.`);
    return s;
  };
  reader.wrap = (s) => new mongoose.Types.ObjectId(s);
  return readList(field, op, value, reader);
}

/** Same normalisation as contacts.js (trimmed, single-spaced, lowercase, max 50) so matching is exact and indexed. */
export function normalizeTag(t) {
  return String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);
}

function readTags(field, op, value) {
  return readList(field, op, value, (v) => {
    const s = normalizeTag(v);
    if (!s) throw new SegmentRuleError(`${label(field, op)} needs a tag.`);
    return s;
  });
}

function readNumber(field, op, value) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new SegmentRuleError(`${label(field, op)} needs a number.`);
  return n;
}

function readDays(field, op, value) {
  const n = readNumber(field, op, value);
  if (!Number.isInteger(n) || n < 1 || n > 36500) throw new SegmentRuleError(`${label(field, op)} needs a whole number of days between 1 and 36500.`);
  return n;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function readDate(field, op, value) {
  let d;
  let dateOnly = false;
  if (value instanceof Date) d = new Date(value.getTime());
  else if (typeof value === "string" && DATE_ONLY.test(value.trim())) {
    d = new Date(`${value.trim()}T00:00:00.000Z`);
    dateOnly = true;
  } else if (typeof value === "string" && value.trim()) d = new Date(value.trim());
  else if (typeof value === "number") d = new Date(value);
  if (!d || Number.isNaN(d.getTime())) throw new SegmentRuleError(`${label(field, op)} needs a valid date.`);
  return { date: d, dateOnly };
}

/** "x OR the field is missing/null" (missing numbers count as 0, missing dates as "never"). */
function orMissing(path, clause) {
  return { $or: [clause, { [path]: null }] };
}

// ── single condition ──────────────────────────────────────────────────────────────────────
function compileCondition(cond, now) {
  if (!cond || typeof cond !== "object" || Array.isArray(cond)) throw new SegmentRuleError("Each condition must be an object { field, op, value }.");
  const { field, op, value } = cond;
  const def = typeof field === "string" && Object.prototype.hasOwnProperty.call(SEGMENT_FIELDS, field) ? SEGMENT_FIELDS[field] : null;
  if (!def) throw new SegmentRuleError(`Unknown field "${String(field)}".`);
  if (typeof op !== "string" || !def.ops.includes(op)) throw new SegmentRuleError(`"${def.label}" does not support the operator "${String(op)}".`);
  const path = def.path;

  switch (def.kind) {
    case "enum": {
      const allowed = def.options === "statuses" ? CONTACT_STATUSES : SOURCE_TYPES;
      const vals = readEnum(field, op, value, allowed);
      if (op === "is") return vals.length === 1 ? { [path]: vals[0] } : { [path]: { $in: vals } };
      return vals.length === 1 && path === "status" ? { [path]: { $ne: vals[0] } } : { [path]: { $nin: vals } };
    }

    case "tag": {
      if (op === "exists") return { [`${path}.0`]: { $exists: true } };
      if (op === "not_exists") return { [`${path}.0`]: { $exists: false } };
      if (op === "contains" || op === "not_contains") {
        const rx = new RegExp(escapeRegex(readString(field, op, value)), "i");
        return op === "contains" ? { [path]: { $regex: rx } } : { [path]: { $not: rx } };
      }
      const tags = readTags(field, op, value);
      if (op === "is") return tags.length === 1 ? { [path]: tags[0] } : { [path]: { $in: tags } };
      return { [path]: { $nin: tags } };
    }

    case "list": {
      if (op === "exists") return { [`${path}.0`]: { $exists: true } };
      if (op === "not_exists") return { [`${path}.0`]: { $exists: false } };
      const ids = readObjectIds(field, op, value);
      if (op === "is") return ids.length === 1 ? { [path]: ids[0] } : { [path]: { $in: ids } };
      return { [path]: { $nin: ids } };
    }

    case "email":
    case "string": {
      if (op === "exists") return { [path]: { $nin: [null, ""] } };
      if (op === "not_exists") return { [path]: { $in: [null, ""] } };
      let s = readString(field, op, value);
      if (def.kind === "email") s = s.toLowerCase();
      const esc = escapeRegex(s);
      switch (op) {
        case "is":
          return def.kind === "email" ? { [path]: s } : { [path]: { $regex: new RegExp(`^${esc}$`, "i") } };
        case "is_not":
          return def.kind === "email" ? { [path]: { $ne: s } } : { [path]: { $not: new RegExp(`^${esc}$`, "i") } };
        case "contains":
          return { [path]: { $regex: new RegExp(esc, "i") } };
        case "not_contains":
          return { [path]: { $not: new RegExp(esc, "i") } };
        case "ends_with":
          return { [path]: { $regex: new RegExp(`${esc}$`, "i") } };
        default:
          break;
      }
      break;
    }

    case "number": {
      const n = readNumber(field, op, value);
      // A contact without the stat has 0 of it, so include missing values whenever 0 satisfies the test.
      const zeroOk = { is: n === 0, is_not: n !== 0, gt: 0 > n, gte: 0 >= n, lt: 0 < n, lte: 0 <= n }[op];
      if (op === "is") return zeroOk ? { [path]: { $in: [0, null] } } : { [path]: n };
      if (op === "is_not") return zeroOk ? { [path]: { $ne: n } } : { [path]: { $nin: [0, null] } };
      const clause = { [path]: { [`$${op}`]: n } };
      return zeroOk ? orMissing(path, clause) : clause;
    }

    case "date": {
      if (op === "exists") return { [path]: { $ne: null } };
      if (op === "not_exists") return { [path]: null };
      if (op === "in_last_days" || op === "not_in_last_days") {
        const cutoff = new Date(now.getTime() - readDays(field, op, value) * DAY);
        if (op === "in_last_days") return { [path]: { $gte: cutoff } };
        // "not in the last N days" is the exact opposite of "in the last N days": older, or never.
        const older = { [path]: { $lt: cutoff } };
        return def.required ? older : orMissing(path, older);
      }
      const { date, dateOnly } = readDate(field, op, value);
      // A bare calendar date means the whole day (UTC): "before 2026-11-01" ends at 00:00 that day,
      // "after 2026-11-01" starts at 00:00 the next day.
      if (op === "before") return { [path]: { $lt: date } };
      return dateOnly ? { [path]: { $gte: new Date(date.getTime() + DAY) } } : { [path]: { $gt: date } };
    }

    default:
      break;
  }
  throw new SegmentRuleError(`Cannot compile "${String(field)}" ${String(op)}.`);
}

function compileGroup(rules, now, depth, budget = { left: MAX_TOTAL_CONDITIONS }) {
  if (rules == null) return {};
  if (typeof rules !== "object" || Array.isArray(rules)) throw new SegmentRuleError("Rules must be an object { match, conditions }.");
  if (depth > MAX_DEPTH) throw new SegmentRuleError(`Rule groups can be nested at most ${MAX_DEPTH} levels deep.`);
  const match = rules.match == null ? "all" : rules.match;
  if (match !== "all" && match !== "any") throw new SegmentRuleError(`"match" must be "all" or "any".`);
  const conditions = rules.conditions == null ? [] : rules.conditions;
  if (!Array.isArray(conditions)) throw new SegmentRuleError(`"conditions" must be an array.`);
  if (conditions.length > MAX_CONDITIONS) throw new SegmentRuleError(`A segment can have at most ${MAX_CONDITIONS} conditions.`);
  budget.left -= conditions.length;
  if (budget.left < 0) throw new SegmentRuleError(`A segment can have at most ${MAX_TOTAL_CONDITIONS} conditions across all its groups.`);

  const clauses = conditions.map((c) =>
    c && typeof c === "object" && !Array.isArray(c) && Array.isArray(c.conditions) && c.field === undefined
      ? compileGroup(c, now, depth + 1, budget)
      : compileCondition(c, now)
  );
  // An empty sub-group matches everyone; inside "all" it is a no-op, inside "any" it makes the whole group match all.
  const real = clauses.filter((c) => Object.keys(c).length > 0);
  if (match === "any" && real.length < clauses.length) return {};
  if (real.length === 0) return {};
  if (real.length === 1) return real[0];
  return match === "all" ? { $and: real } : { $or: real };
}

/**
 * Compile segment rules to a MongoDB filter for MarketingContact. Pure (no DB access).
 * @param {{ match?: "all"|"any", conditions?: Array<{ field: string, op: string, value?: any } | { match, conditions }> }} rules
 * @param {{ now?: Date }} [options] now is injectable for tests.
 * @returns {object} filter ({} = everyone)
 * @throws {SegmentRuleError} (status 400) on an unknown field/op or a bad value.
 */
export function compileRules(rules, { now = new Date() } = {}) {
  return compileGroup(rules, now instanceof Date ? now : new Date(now), 1);
}

/** Like compileRules but never throws: { ok: true, filter } or { ok: false, error }. */
export function validateRules(rules) {
  try {
    return { ok: true, filter: compileRules(rules) };
  } catch (e) {
    if (e instanceof SegmentRuleError) return { ok: false, error: e.message };
    throw e;
  }
}

// ── GDPR erase + suppression ──────────────────────────────────────────────────────────────
// Deleting a contact erases their personal data and activity but keeps one anonymous record
// (status "unsubscribed", unsubscribeReason "erased", email replaced by sha256(email)@erased.invalid)
// so the same address cannot be re-imported or re-added as subscribed later.
export const ERASED_DOMAIN = "erased.invalid";
export const ERASED_REASON = "erased";
/** Filter that hides erased (anonymised) contacts from admin lists and counts. */
export const NOT_ERASED = { unsubscribeReason: { $ne: ERASED_REASON } };

export function emailHash(email) {
  return crypto.createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex");
}

/** The anonymised placeholder address an erased contact keeps. */
export function suppressionAddress(email) {
  return `${emailHash(email)}@${ERASED_DOMAIN}`;
}

/** true if this address was erased on request and must not be re-added. */
export async function isEmailSuppressed(email) {
  const MarketingContact = await loadContactModel();
  return !!(await MarketingContact.exists({ email: suppressionAddress(email) }));
}

// ── audiences ─────────────────────────────────────────────────────────────────────────────
async function loadContactModel() {
  return (await import("@/models/MarketingContact")).default;
}

async function loadListModel() {
  return (await import("@/models/MarketingList")).default;
}

function toIdStrings(v, what) {
  if (v == null) return [];
  const arr = Array.isArray(v) ? v : [v];
  return [
    ...new Set(
      arr
        .filter((x) => x !== "" && x != null)
        .map((x) => {
          const s = String(x && x._id ? x._id : x);
          if (!/^[a-f0-9]{24}$/i.test(s)) throw new SegmentRuleError(`Invalid ${what} id "${s}".`);
          return s;
        })
    ),
  ];
}

function toStrings(v) {
  if (v == null) return [];
  return [...new Set((Array.isArray(v) ? v : [v]).map(normalizeTag).filter(Boolean))];
}

/**
 * Normalise an audience object (campaign/automation `audience`) and validate it.
 * Unknown categories / bad ids throw SegmentRuleError.
 */
export function normalizeAudience(audience = {}) {
  const a = audience && typeof audience === "object" ? audience : {};
  const categories = [...new Set((Array.isArray(a.categories) ? a.categories : a.categories ? [a.categories] : []).map(String))];
  for (const c of categories) if (!SOURCE_TYPES.includes(c)) throw new SegmentRuleError(`Unknown category "${c}".`);
  const consentMode = a.consentMode === "all_eligible" ? "all_eligible" : "opted_in";
  return {
    categories,
    lists: toIdStrings(a.lists, "list"),
    segments: toIdStrings(a.segments, "segment"),
    tags: toStrings(a.tags),
    excludeLists: toIdStrings(a.excludeLists, "list"),
    excludeSegments: toIdStrings(a.excludeSegments, "segment"),
    excludeTags: toStrings(a.excludeTags),
    consentMode,
  };
}

/** Status filter for a consent mode. Unsubscribed / bounced / complained are never included. */
export function consentFilter(consentMode) {
  return consentMode === "all_eligible" ? { status: { $in: ["subscribed", "not_subscribed"] } } : { status: "subscribed" };
}

const MATCH_NOTHING = { _id: { $in: [] } };

/**
 * Build the MarketingContact filter for an audience:
 *   consent gate (opted_in -> subscribed only; all_eligible -> subscribed + not_subscribed; never
 *   unsubscribed/bounced/complained)
 *   AND (in ANY of the chosen categories / static lists / segments / tags)   -- nothing chosen = everyone
 *   AND NOT in excludeLists / excludeSegments / excludeTags.
 * Ids in `lists` that belong to segments are treated as segments (and vice versa), deleted lists
 * contribute nothing (an audience made only of deleted lists matches nobody).
 * @returns {Promise<object>} MongoDB filter
 */
export async function buildAudienceFilter(audience = {}) {
  const a = normalizeAudience(audience);
  const and = [consentFilter(a.consentMode)];

  const allIds = [...new Set([...a.lists, ...a.segments, ...a.excludeLists, ...a.excludeSegments])];
  const byId = new Map();
  if (allIds.length) {
    const MarketingList = await loadListModel();
    const docs = await MarketingList.find({ _id: { $in: allIds } }).select("type rules").lean();
    for (const d of docs) byId.set(String(d._id), d);
  }
  const resolve = (ids) => {
    const staticIds = [];
    const segmentFilters = [];
    for (const id of ids) {
      const d = byId.get(id);
      if (!d) continue;
      if (d.type === "segment") segmentFilters.push(compileRules(d.rules || {}));
      else staticIds.push(new mongoose.Types.ObjectId(id));
    }
    return { staticIds, segmentFilters };
  };

  const include = [];
  if (a.categories.length) include.push({ "sources.type": a.categories.length === 1 ? a.categories[0] : { $in: a.categories } });
  if (a.tags.length) include.push({ tags: a.tags.length === 1 ? a.tags[0] : { $in: a.tags } });
  const inc = resolve([...new Set([...a.lists, ...a.segments])]);
  if (inc.staticIds.length) include.push({ lists: { $in: inc.staticIds } });
  include.push(...inc.segmentFilters);

  const hasInclusion = a.categories.length || a.tags.length || a.lists.length || a.segments.length;
  if (hasInclusion) {
    if (include.length === 0) and.push(MATCH_NOTHING);
    else if (include.some((f) => Object.keys(f).length === 0)) {
      // a segment with no conditions matches everyone: the union is everyone, nothing to add
    } else and.push(include.length === 1 ? include[0] : { $or: include });
  }

  if (a.excludeTags.length) and.push({ tags: { $nin: a.excludeTags } });
  const exc = resolve([...new Set([...a.excludeLists, ...a.excludeSegments])]);
  if (exc.staticIds.length) and.push({ lists: { $nin: exc.staticIds } });
  if (exc.segmentFilters.length) and.push({ $nor: exc.segmentFilters });

  return and.length === 1 ? and[0] : { $and: and };
}

/** Number of contacts an audience reaches right now. @returns {Promise<number>} */
export async function countAudience(audience = {}) {
  const MarketingContact = await loadContactModel();
  return MarketingContact.countDocuments(await buildAudienceFilter(audience));
}

export const PREVIEW_FIELDS = "email firstName lastName status sources.type tags stats.orders stats.spent createdAt";

/**
 * Count + a small sample (newest first) for previews.
 * @returns {Promise<{ count: number, sample: Array<{ _id, email, firstName, lastName, status, categories: string[], tags, orders, spent, createdAt }> }>}
 */
export async function previewAudience(audience = {}, limit = 10) {
  const MarketingContact = await loadContactModel();
  const filter = await buildAudienceFilter(audience);
  return runPreview(MarketingContact, filter, limit);
}

/** Preview raw segment rules (no consent gate: shows every matching contact, whatever their status). */
export async function previewRules(rules, limit = 10) {
  const MarketingContact = await loadContactModel();
  const filter = { $and: [compileRules(rules), NOT_ERASED] };
  const [base, subscribed] = await Promise.all([
    runPreview(MarketingContact, filter, limit),
    MarketingContact.countDocuments({ $and: [filter, { status: "subscribed" }] }),
  ]);
  return { ...base, subscribed };
}

async function runPreview(MarketingContact, filter, limit) {
  const n = Math.max(0, Math.min(100, Number(limit) || 0));
  const [count, docs] = await Promise.all([
    MarketingContact.countDocuments(filter),
    n ? MarketingContact.find(filter).select(PREVIEW_FIELDS).sort({ createdAt: -1 }).limit(n).lean() : [],
  ]);
  return {
    count,
    sample: docs.map((d) => ({
      _id: String(d._id),
      email: d.email,
      firstName: d.firstName || "",
      lastName: d.lastName || "",
      status: d.status,
      categories: [...new Set((d.sources || []).map((s) => s.type))],
      tags: d.tags || [],
      orders: d.stats?.orders || 0,
      spent: d.stats?.spent || 0,
      createdAt: d.createdAt,
    })),
  };
}

/**
 * Does one contact match segment rules (or a saved segment id)? For automation condition steps.
 * @param {string|ObjectId} contactId
 * @param {object|string} rulesOrSegmentId rules object, or the _id of a MarketingList of type segment
 * @returns {Promise<boolean>}
 */
export async function contactMatches(contactId, rulesOrSegmentId) {
  if (!mongoose.isValidObjectId(contactId)) return false;
  let rules = rulesOrSegmentId;
  if (typeof rulesOrSegmentId === "string" || rulesOrSegmentId instanceof mongoose.Types.ObjectId) {
    const MarketingList = await loadListModel();
    const seg = await MarketingList.findById(rulesOrSegmentId).select("type rules").lean();
    if (!seg || seg.type !== "segment") return false;
    rules = seg.rules || {};
  }
  const MarketingContact = await loadContactModel();
  return !!(await MarketingContact.exists({ $and: [{ _id: new mongoose.Types.ObjectId(String(contactId)) }, compileRules(rules)] }));
}
