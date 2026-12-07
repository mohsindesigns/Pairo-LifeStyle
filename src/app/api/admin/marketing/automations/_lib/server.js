import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import EmailAutomation from "@/models/EmailAutomation";
import AutomationEnrollment from "@/models/AutomationEnrollment";
import EmailMessage from "@/models/EmailMessage";
import {
  TRIGGERS,
  STEP_TYPES,
  validateFlow,
  sanitizeSteps,
  stepsToTree,
  flattenTree,
  describeTrigger,
} from "@/components/admin/marketing/automations/flow-model";
import { sourceLabel, SOURCE_TYPES } from "@/lib/marketing/sources";

// Shared server helpers for the automations API (auth, validation, stats, serialisation).

export function jsonError(error, status = 400, extra = {}) {
  return NextResponse.json({ error, ...extra }, { status });
}

/**
 * Staff session + marketing permission. Returns { session, staffId } or { response }.
 * @param {"view"|"create"|"edit"|"delete"|"publish"} action
 */
export async function requireMarketing(action) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) return { response: jsonError("Unauthorized", 401) };
  if (!can(session.user, `marketing.${action}`)) return { response: jsonError("You don't have permission to do this.", 403) };
  await dbConnect();
  const staffId = mongoose.isValidObjectId(session.user.id) ? session.user.id : null;
  return { session, staffId };
}

export function userCan(session, action) {
  return can(session?.user, `marketing.${action}`);
}

export class HttpError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function errorResponse(e, where) {
  if (e?.status && e.status >= 400 && e.status < 500) return jsonError(e.message, e.status, e.extra || {});
  if (e?.name === "ValidationError" || e?.name === "CastError") return jsonError(e.message, 400);
  if (e?.name === "SegmentRuleError") return jsonError(e.message, 400);
  console.error(`[marketing:automations:${where}]`, e);
  return jsonError("Something went wrong. Please try again.", 500);
}

export async function readJson(req) {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    throw new HttpError("The request body must be JSON.", 400);
  }
}

export const isObjectId = (v) => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);

export async function loadAutomation(id) {
  if (!isObjectId(id)) throw new HttpError("Automation not found", 404);
  const doc = await EmailAutomation.findById(id).lean();
  if (!doc) throw new HttpError("Automation not found", 404);
  return doc;
}

// ───────────────────────── input cleaning ─────────────────────────

const clean = (v, max) => String(v ?? "").trim().slice(0, max);
// Tags are stored lowercased (contacts.js normalizeTag): store trigger/condition/action tags the same way.
const normTag = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);

/** Cleans a trigger from the client. Throws HttpError on unknown types / bad values. */
export function cleanTrigger(input) {
  const t = input && typeof input === "object" ? input : {};
  const type = t.type ? String(t.type) : null;
  if (type && !TRIGGERS[type]) throw new HttpError(`Unknown trigger "${type}".`, 400);
  const c = t.config && typeof t.config === "object" ? t.config : {};
  const config = {};
  if (["contact.created", "contact.subscribed", "source.added"].includes(type)) {
    const cats = (Array.isArray(c.categories) ? c.categories : []).map(String).filter(Boolean);
    for (const cat of cats) if (!SOURCE_TYPES.includes(cat)) throw new HttpError(`Unknown category "${cat}".`, 400);
    config.categories = [...new Set(cats)];
  }
  if (type === "order.placed") config.firstOrderOnly = Boolean(c.firstOrderOnly);
  if (type === "tag.added") config.tag = normTag(c.tag);
  if (type === "inactivity") {
    const d = Math.round(Number(c.days));
    config.days = Number.isFinite(d) ? d : null;
  }
  return { type, config };
}

function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  if (blocks.length > 200) throw new HttpError("An email can have at most 200 blocks.", 400);
  return blocks.filter((b) => b && typeof b === "object" && typeof b.type === "string");
}

/** Cleans one step's config by type (unknown keys are dropped). */
function cleanStepConfig(type, c) {
  const cfg = c && typeof c === "object" ? c : {};
  switch (type) {
    case "email":
      return {
        subject: clean(cfg.subject, 300),
        preheader: clean(cfg.preheader, 300),
        blocks: cleanBlocks(cfg.blocks),
        design: cfg.design && typeof cfg.design === "object" && !Array.isArray(cfg.design) ? cfg.design : null,
        templateId: isObjectId(String(cfg.templateId || "")) ? String(cfg.templateId) : null,
      };
    case "wait":
      if (cfg.mode === "until") {
        return {
          mode: "until",
          weekdays: [...new Set((Array.isArray(cfg.weekdays) ? cfg.weekdays : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(),
          time: clean(cfg.time, 5),
          timezone: clean(cfg.timezone, 64) || "America/New_York",
        };
      }
      return {
        mode: "duration",
        amount: Number.isFinite(Number(cfg.amount)) ? Number(cfg.amount) : null,
        unit: ["minutes", "hours", "days"].includes(cfg.unit) ? cfg.unit : "days",
      };
    case "condition":
      return {
        kind: clean(cfg.kind, 40),
        value: cfg.kind === "has_tag" ? normTag(cfg.value) : clean(cfg.value, 120),
        emailStepId: clean(cfg.emailStepId, 64) || null,
      };
    case "action":
      return { action: clean(cfg.action, 40), value: /_tag$/.test(String(cfg.action)) ? normTag(cfg.value) : clean(cfg.value, 120) };
    case "exit":
      return {};
    default:
      return {};
  }
}

/** Cleans a flat step list from the client (types checked, configs cleaned). */
export function cleanSteps(input) {
  const steps = sanitizeSteps(input);
  for (const s of steps) {
    if (!s.id || !/^[A-Za-z0-9_-]{1,64}$/.test(s.id)) throw new HttpError("Every step needs a valid id.", 400);
    if (!STEP_TYPES[s.type]) throw new HttpError(`Unknown step type "${s.type}".`, 400);
    s.config = cleanStepConfig(s.type, s.config);
  }
  const size = Buffer.byteLength(JSON.stringify(steps), "utf8");
  if (size > 4 * 1024 * 1024) throw new HttpError("This flow is too large to save (over 4 MB). Remove some images or blocks.", 413);
  return steps;
}

/** Errors that make a flow impossible to save at all (broken structure, not just unfinished content). */
export function structuralErrors(validation) {
  const structural = /does not exist|loops back|same step|never be reached|share the same id|missing its id|Unknown step|at most/;
  return validation.errors.filter((e) => structural.test(e.message));
}

// ───────────────────────── stats ─────────────────────────

const rate = (n, d) => (d > 0 ? n / d : 0);

/** Live counters per automation from enrollments and the message log. */
export async function computeStats(ids) {
  const objIds = ids.map((id) => new mongoose.Types.ObjectId(String(id)));
  const out = new Map(objIds.map((id) => [String(id), { enrolled: 0, active: 0, waiting: 0, inFlow: 0, completed: 0, exited: 0, failed: 0, goal: 0, emailsSent: 0, queued: 0, opens: 0, clicks: 0, openRate: 0, clickRate: 0 }]));
  if (!objIds.length) return out;
  const [enr, goals, msgs] = await Promise.all([
    AutomationEnrollment.aggregate([
      { $match: { automationId: { $in: objIds } } },
      { $group: { _id: { a: "$automationId", s: "$status" }, n: { $sum: 1 } } },
    ]),
    AutomationEnrollment.aggregate([
      { $match: { automationId: { $in: objIds }, exitReason: "goal_reached" } },
      { $group: { _id: "$automationId", n: { $sum: 1 } } },
    ]),
    EmailMessage.aggregate([
      { $match: { automationId: { $in: objIds }, kind: "automation" } },
      {
        $group: {
          _id: "$automationId",
          sent: { $sum: { $cond: [{ $eq: ["$status", "sent"] }, 1, 0] } },
          queued: { $sum: { $cond: [{ $in: ["$status", ["queued", "sending"]] }, 1, 0] } },
          opens: { $sum: { $cond: [{ $ifNull: ["$openedAt", false] }, 1, 0] } },
          clicks: { $sum: { $cond: [{ $ifNull: ["$clickedAt", false] }, 1, 0] } },
        },
      },
    ]),
  ]);
  for (const r of enr) {
    const s = out.get(String(r._id.a));
    if (!s) continue;
    s.enrolled += r.n;
    if (s[r._id.s] !== undefined) s[r._id.s] += r.n;
  }
  for (const r of goals) {
    const s = out.get(String(r._id));
    if (s) s.goal = r.n;
  }
  for (const r of msgs) {
    const s = out.get(String(r._id));
    if (!s) continue;
    s.emailsSent = r.sent;
    s.queued = r.queued;
    s.opens = r.opens;
    s.clicks = r.clicks;
  }
  for (const s of out.values()) {
    s.inFlow = s.active + s.waiting;
    s.openRate = rate(s.opens, s.emailsSent);
    s.clickRate = rate(s.clicks, s.emailsSent);
  }
  return out;
}

/** Per-step counters: people on the step now, messages sent / opened / clicked, condition splits. */
export async function computeStepStats(automationId) {
  const aid = new mongoose.Types.ObjectId(String(automationId));
  const [now, msgs, hist] = await Promise.all([
    AutomationEnrollment.aggregate([
      { $match: { automationId: aid, status: { $in: ["active", "waiting"] } } },
      { $group: { _id: "$currentStepId", n: { $sum: 1 } } },
    ]),
    EmailMessage.aggregate([
      { $match: { automationId: aid, kind: "automation" } },
      {
        $group: {
          _id: "$stepId",
          total: { $sum: 1 },
          sent: { $sum: { $cond: [{ $eq: ["$status", "sent"] }, 1, 0] } },
          queued: { $sum: { $cond: [{ $in: ["$status", ["queued", "sending"]] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $in: ["$status", ["failed", "skipped"]] }, 1, 0] } },
          opens: { $sum: { $cond: [{ $ifNull: ["$openedAt", false] }, 1, 0] } },
          clicks: { $sum: { $cond: [{ $ifNull: ["$clickedAt", false] }, 1, 0] } },
        },
      },
    ]),
    AutomationEnrollment.aggregate([
      { $match: { automationId: aid } },
      { $unwind: "$history" },
      { $match: { "history.stepId": { $ne: null }, "history.result": { $in: ["yes", "no", "waiting", "done", "exited", "queued"] } } },
      { $group: { _id: { s: "$history.stepId", r: "$history.result" }, n: { $sum: 1 } } },
    ]),
  ]);
  const out = {};
  const get = (id) => (out[id] = out[id] || { now: 0, total: 0, sent: 0, queued: 0, failed: 0, opens: 0, clicks: 0, yes: 0, no: 0, passed: 0 });
  for (const r of now) if (r._id) get(r._id).now = r.n;
  for (const r of msgs) {
    if (!r._id) continue;
    Object.assign(get(r._id), { total: r.total, sent: r.sent, queued: r.queued, failed: r.failed, opens: r.opens, clicks: r.clicks });
  }
  for (const r of hist) {
    const s = get(r._id.s);
    if (r._id.r === "yes") s.yes += r.n;
    else if (r._id.r === "no") s.no += r.n;
    s.passed += r.n;
  }
  for (const s of Object.values(out)) {
    s.openRate = rate(s.opens, s.sent);
    s.clickRate = rate(s.clicks, s.sent);
  }
  return out;
}

/** Writes the computed counters back onto the documents (so other screens can read them cheaply). */
export async function cacheStats(statsMap) {
  const ops = [];
  for (const [id, s] of statsMap) {
    ops.push({
      updateOne: {
        filter: { _id: new mongoose.Types.ObjectId(id) },
        // emailsSent/opens/clicks are counted by the mailer and tracking; only the journey counters are refreshed here.
        update: { $set: { "stats.enrolled": s.enrolled, "stats.active": s.inFlow, "stats.completed": s.completed, "stats.exited": s.exited } },
        timestamps: false,
      },
    });
  }
  if (ops.length) await EmailAutomation.bulkWrite(ops, { ordered: false }).catch(() => {});
}

// ───────────────────────── serialisation ─────────────────────────

export function summarize(doc) {
  const tree = stepsToTree(doc.steps || []);
  const all = flattenTree(tree);
  const validation = validateFlow(doc);
  return {
    _id: String(doc._id),
    name: doc.name,
    description: doc.description || "",
    status: doc.status,
    trigger: doc.trigger || { type: null, config: {} },
    triggerSummary: describeTrigger(doc.trigger, { categoryLabel: sourceLabel }),
    consentMode: doc.consentMode,
    reEnroll: doc.reEnroll,
    goal: doc.goal,
    recipe: doc.recipe || null,
    stepCount: all.length,
    emailCount: all.filter((n) => n.type === "email").length,
    errors: validation.errors.length,
    activatedAt: doc.activatedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    version: doc.version || 1,
  };
}

export function serializeFull(doc) {
  return {
    ...summarize(doc),
    steps: doc.steps || [],
    stepRedirects: undefined,
  };
}
