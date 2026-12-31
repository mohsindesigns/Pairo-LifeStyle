// Automation engine (owner: automations).
//
//   handleMarketingEvent(type, payload)   called by emitMarketingEvent (events.js) for every event.
//                                         Fast (a couple of indexed queries), idempotent, never throws.
//                                         It only enrols people and applies goals; the steps run on the tick.
//   processDueEnrollments({ limit, deadlineMs })
//                                         called by runMarketingTick (queue.js). Runs the daily inactivity
//                                         scans, then claims due enrollments one at a time (atomic lock) and
//                                         advances each through every zero-delay step in one go.
//   enrollContacts(automationId, { listId, segmentId, contactIds }, { staffId })
//                                         manual enrolment from the admin.
//   applyStepRemovals(automation, oldSteps, newSteps)
//                                         after an edit, moves people sitting on deleted steps.
//
// Flow format and validation: src/components/admin/marketing/automations/flow-model.js.

import crypto from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import EmailAutomation from "@/models/EmailAutomation";
import AutomationEnrollment from "@/models/AutomationEnrollment";
import MarketingContact from "@/models/MarketingContact";
import EmailMessage from "@/models/EmailMessage";
import { SUPPRESSED_STATUSES } from "./sources";
import { formatPriceFixed, normalizeCurrency } from "@/lib/money";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import {
  computeWaitUntil,
  effectiveGoal,
  emailHasContent,
  EXIT_REASONS,
  GOAL_TRIGGERS,
  describeStep,
} from "@/components/admin/marketing/automations/flow-model";

const LOCK_MS = 5 * 60 * 1000;
const MAX_STEPS_PER_RUN = 25;
const MAX_YIELDS_WITHOUT_WAIT = 5;
const MAX_ATTEMPTS = 3;
const HISTORY_CAP = 200;
const SCAN_INTERVAL_MS = 24 * 3600 * 1000;
const SCAN_MAX_PER_RUN = 1000;
const MANUAL_MAX = 20000;
const FINISHED = ["completed", "exited", "failed"];
const LIVE = ["active", "waiting"];

/** Which automation trigger types an incoming event can start. */
const TRIGGERS_FOR_EVENT = {
  "contact.created": ["contact.created"],
  "contact.subscribed": ["contact.subscribed"],
  "source.added": ["source.added"],
  "order.placed": ["order.placed"],
  "cart.abandoned": ["cart.abandoned"],
  "tag.added": ["tag.added"],
};

const CONTACT_FIELDS = "email firstName lastName status sources tags lists stats customerId unsubscribeReason";

// ───────────────────────── small helpers ─────────────────────────

function oid(v) {
  const s = v && v._id ? String(v._id) : v ? String(v) : "";
  return mongoose.isValidObjectId(s) && /^[a-f0-9]{24}$/i.test(s) ? new mongoose.Types.ObjectId(s) : null;
}

function asArray(v) {
  if (v == null || v === "") return [];
  return Array.isArray(v) ? v : [v];
}

function normTag(t) {
  // Same normalisation as contacts.js normalizeTag (tags are stored lowercased).
  return String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);
}

function plainContact(c) {
  if (!c) return null;
  const obj = typeof c.toObject === "function" ? c.toObject() : c;
  return obj && obj._id ? obj : null;
}

function hist(step, result, detail = "", extra = {}) {
  return {
    stepId: step?.id || null,
    stepType: step?.type || extra.stepType || null,
    at: new Date(),
    result,
    detail: String(detail || "").slice(0, 300),
    ...(extra.messageId ? { messageId: extra.messageId } : {}),
  };
}

/** Why this contact may not receive this flow's email right now (null = fine). */
export function consentProblem(contact, consentMode) {
  if (!contact) return "contact_deleted";
  if (contact.unsubscribeReason === "erased") return "contact_deleted";
  if (SUPPRESSED_STATUSES.includes(contact.status)) return contact.status;
  if (contact.status === "subscribed") return null;
  if (consentMode === "all_eligible" && contact.status === "not_subscribed") return null;
  return "not_subscribed";
}

async function loadContact(id) {
  const _id = oid(id);
  if (!_id) return null;
  return MarketingContact.findById(_id).select(CONTACT_FIELDS).lean();
}

async function resolveContact(payload) {
  const c = plainContact(payload?.contact);
  if (c && c.email && c.status) return c;
  const id = oid(payload?.contactId || c?._id);
  if (id) return loadContact(id);
  if (payload?.email) return MarketingContact.findOne({ email: String(payload.email).toLowerCase().trim() }).select(CONTACT_FIELDS).lean();
  return null;
}

function triggerMatches(automation, type, payload, contact) {
  const t = automation.trigger || {};
  const c = t.config || {};
  const cats = asArray(c.categories).map(String).filter(Boolean);
  const contactCats = (contact.sources || []).map((s) => s.type);
  switch (t.type) {
    case "contact.created":
      return type === "contact.created" && (!cats.length || contactCats.some((x) => cats.includes(x)));
    case "contact.subscribed":
      return type === "contact.subscribed" && (!cats.length || contactCats.some((x) => cats.includes(x)));
    case "source.added": {
      if (type !== "source.added") return false;
      const st = payload?.source?.type;
      return Boolean(st) && (!cats.length || cats.includes(st));
    }
    case "order.placed":
      return type === "order.placed" && (!c.firstOrderOnly || payload?.isFirstOrder === true);
    case "cart.abandoned":
      return type === "cart.abandoned";
    case "tag.added":
      return type === "tag.added" && Boolean(normTag(c.tag)) && normTag(payload?.tag) === normTag(c.tag);
    default:
      return false;
  }
}

function contextFromEvent(type, payload) {
  const ctx = { event: type };
  if (payload?.source?.type) ctx.source = { type: payload.source.type, refId: payload.source.refId || null, label: payload.source.label || null };
  if (payload?.order) ctx.order = { refId: payload.order.refId || null, number: payload.order.number || null, total: Number(payload.order.total) || 0, at: payload.order.at || null, isFirstOrder: Boolean(payload.isFirstOrder) };
  if (payload?.cart) {
    ctx.cart = {
      id: payload.cart.id ? String(payload.cart.id) : null,
      total: Number(payload.cart.total) || 0,
      items: Array.isArray(payload.cart.items) ? payload.cart.items.length : Number(payload.cart.items) || 0,
      recoveryUrl: typeof payload.cart.recoveryUrl === "string" ? payload.cart.recoveryUrl.slice(0, 1000) : null,
    };
  }
  if (payload?.tag) ctx.tag = normTag(payload.tag);
  return ctx;
}

const ENROL_DETAIL = {
  "contact.created": "New contact",
  "contact.subscribed": "Subscribed",
  "source.added": "Joined a category",
  "order.placed": "Placed an order",
  "cart.abandoned": "Abandoned checkout",
  "tag.added": "Tag added",
  inactivity_scan: "No recent order",
  manual: "Enrolled by an admin",
};

// ───────────────────────── enrolment ─────────────────────────

/**
 * Enrols one contact (idempotent). Returns { enrolled, reEnrolled, reason }.
 * `reEnrollFilter` narrows which finished enrollments may be restarted (used by the inactivity scan).
 */
async function enrollOne(automation, contact, { source, context = {}, reEnrollFilter = null } = {}) {
  const entry = automation.steps?.[0]?.id || null;
  if (!entry) return { enrolled: false, reason: "no_steps" };
  const problem = consentProblem(contact, automation.consentMode);
  if (problem) return { enrolled: false, reason: problem };

  const now = new Date();
  const fresh = {
    status: "active",
    currentStepId: entry,
    nextRunAt: now,
    cycleStartedAt: now,
    source,
    context,
    email: contact.email,
    completedAt: null,
    exitedAt: null,
    exitReason: null,
    error: null,
    attempts: 0,
    lockedAt: null,
    lockId: null,
  };
  const entryHist = { stepId: null, stepType: "trigger", at: now, result: "enrolled", detail: ENROL_DETAIL[source] || "Enrolled" };

  try {
    const r = await AutomationEnrollment.updateOne(
      { automationId: automation._id, contactId: contact._id },
      { $setOnInsert: { ...fresh, enrolledAt: now, cycle: 1, history: [entryHist] } },
      { upsert: true }
    );
    if (r.upsertedCount === 1) {
      await EmailAutomation.updateOne({ _id: automation._id }, { $inc: { "stats.enrolled": 1 } }, { timestamps: false });
      return { enrolled: true };
    }
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  if (automation.reEnroll !== "after_exit") return { enrolled: false, reason: "already_enrolled" };
  const filter = { automationId: automation._id, contactId: contact._id, status: { $in: FINISHED }, ...(reEnrollFilter || {}) };
  const r2 = await AutomationEnrollment.updateOne(filter, {
    $set: fresh,
    $inc: { cycle: 1 },
    $push: { history: { $each: [{ ...entryHist, result: "re-enrolled" }], $slice: -HISTORY_CAP } },
  });
  if (r2.modifiedCount === 1) {
    await EmailAutomation.updateOne({ _id: automation._id }, { $inc: { "stats.enrolled": 1 } }, { timestamps: false });
    return { enrolled: true, reEnrolled: true };
  }
  return { enrolled: false, reason: "already_enrolled" };
}

/** Exits a contact's live enrollments in every flow whose goal is `goal`. Returns how many exited. */
async function exitOnGoal(contact, goal, { exceptAutomationIds = [] } = {}) {
  const autos = await EmailAutomation.find({
    $or: [{ goal }, { "trigger.type": { $in: GOAL_TRIGGERS }, goal: { $in: [null, "none"] } }],
  })
    .select("_id")
    .lean();
  const except = new Set(exceptAutomationIds.map(String));
  const ids = autos.map((a) => a._id).filter((id) => !except.has(String(id)));
  if (!ids.length) return 0;
  const now = new Date();
  const live = await AutomationEnrollment.find({ contactId: contact._id, automationId: { $in: ids }, status: { $in: LIVE } })
    .select("_id")
    .lean();
  if (!live.length) return 0;
  const enrIds = live.map((e) => e._id);
  const r = await AutomationEnrollment.updateMany(
    { _id: { $in: enrIds }, status: { $in: LIVE } },
    {
      $set: { status: "exited", exitReason: "goal_reached", exitedAt: now, nextRunAt: null, lockedAt: null, lockId: null, "context.wait": null },
      $push: { history: { $each: [{ stepId: null, stepType: "goal", at: now, result: "goal_reached", detail: "Placed an order: goal reached" }], $slice: -HISTORY_CAP } },
    }
  );
  // Anything this flow queued for them but has not sent yet is no longer wanted.
  await EmailMessage.updateMany({ enrollmentId: { $in: enrIds }, status: "queued" }, { $set: { status: "skipped", skipReason: "goal_reached" } });
  return r.modifiedCount || 0;
}

/**
 * Entry point for marketing events (see events.js for payloads). Never throws.
 * @returns {Promise<{ handled: boolean, enrolled?: number, exited?: number, error?: string }>}
 */
export async function handleMarketingEvent(type, payload = {}) {
  try {
    const triggerTypes = TRIGGERS_FOR_EVENT[type];
    if (!triggerTypes) return { handled: false };
    await dbConnect();
    const contact = await resolveContact(payload);
    if (!contact) return { handled: false, reason: "no_contact" };

    let exited = 0;
    if (type === "order.placed") exited = await exitOnGoal(contact, "order_placed");

    const automations = await EmailAutomation.find({ status: "active", "trigger.type": { $in: triggerTypes } })
      .select("name trigger consentMode reEnroll goal steps.id")
      .lean();
    let enrolled = 0;
    for (const a of automations) {
      try {
        if (!triggerMatches(a, type, payload, contact)) continue;
        const r = await enrollOne(a, contact, { source: type, context: contextFromEvent(type, payload) });
        if (r.enrolled) enrolled += 1;
      } catch (err) {
        console.error(`[automations] enrolment in "${a.name}" failed:`, err?.message || err);
      }
    }
    return { handled: true, enrolled, exited };
  } catch (err) {
    console.error(`[automations] handleMarketingEvent(${type}) failed:`, err?.message || err);
    return { handled: false, error: err?.message || String(err) };
  }
}

/**
 * Manually enrols a static list, a segment or explicit contacts. Consent rules apply
 * (the flow's consentMode; never unsubscribed / bounced / complained).
 * @returns {Promise<{ matched, enrolled, already, skipped, capped }>}
 */
export async function enrollContacts(automationId, { listId, segmentId, contactIds } = {}) {
  await dbConnect();
  const automation = await EmailAutomation.findById(oid(automationId)).select("name status trigger consentMode reEnroll goal steps.id").lean();
  if (!automation) throw Object.assign(new Error("Automation not found"), { status: 404 });
  if (automation.status === "draft") throw Object.assign(new Error("Activate the flow before enrolling people."), { status: 409 });
  if (!automation.steps?.length) throw Object.assign(new Error("This flow has no steps."), { status: 409 });

  let filter;
  if (contactIds?.length) {
    const ids = asArray(contactIds).map(oid).filter(Boolean);
    if (!ids.length) throw Object.assign(new Error("No valid contacts given."), { status: 400 });
    const { consentFilter } = await import("./segments");
    filter = { $and: [{ _id: { $in: ids } }, consentFilter(automation.consentMode)] };
  } else {
    const audience = { consentMode: automation.consentMode };
    if (listId) audience.lists = [listId];
    if (segmentId) audience.segments = [segmentId];
    if (!listId && !segmentId) throw Object.assign(new Error("Choose a list or a segment to enrol."), { status: 400 });
    const { buildAudienceFilter } = await import("./segments");
    filter = await buildAudienceFilter(audience);
  }
  filter = { $and: [filter, { unsubscribeReason: { $ne: "erased" } }] };

  const matched = await MarketingContact.countDocuments(filter);
  const out = { matched, enrolled: 0, already: 0, skipped: 0, capped: matched > MANUAL_MAX };
  const cursor = MarketingContact.find(filter).select(CONTACT_FIELDS).sort({ _id: 1 }).limit(MANUAL_MAX).lean().cursor();
  for await (const contact of cursor) {
    try {
      const r = await enrollOne(automation, contact, { source: "manual", context: { event: "manual" } });
      if (r.enrolled) out.enrolled += 1;
      else if (r.reason === "already_enrolled") out.already += 1;
      else out.skipped += 1;
    } catch (err) {
      out.skipped += 1;
      console.error("[automations] manual enrolment failed:", err?.message || err);
    }
  }
  return out;
}

// ───────────────────────── inactivity scan (SPEC 12.6) ─────────────────────────

async function runInactivityScan(automation, deadline) {
  const out = { enrolled: 0, scanned: 0 };
  const days = Number(automation.trigger?.config?.days);
  if (!Number.isFinite(days) || days < 1) return out;
  const now = new Date();
  // Claim today's scan; a second tick (or server) running at the same time gets nothing.
  const claimed = await EmailAutomation.findOneAndUpdate(
    { _id: automation._id, status: "active", $or: [{ lastScanAt: null }, { lastScanAt: { $lte: new Date(now.getTime() - SCAN_INTERVAL_MS) } }] },
    { $set: { lastScanAt: now } },
    { timestamps: false, projection: { _id: 1 } }
  ).lean();
  if (!claimed) return out;

  const cutoff = new Date(now.getTime() - days * 86400e3);
  const { consentFilter } = await import("./segments");
  const filter = {
    $and: [{ "stats.lastOrderAt": { $lte: cutoff } }, consentFilter(automation.consentMode), { unsubscribeReason: { $ne: "erased" } }],
  };
  const existing = new Map(
    (await AutomationEnrollment.find({ automationId: automation._id }).select("contactId status cycleStartedAt").lean()).map((e) => [String(e.contactId), e])
  );
  let unfinished = false;
  const cursor = MarketingContact.find(filter).select(CONTACT_FIELDS).sort({ "stats.lastOrderAt": 1 }).lean().cursor();
  for await (const contact of cursor) {
    if (Date.now() > deadline || out.enrolled >= SCAN_MAX_PER_RUN) {
      unfinished = true;
      break;
    }
    out.scanned += 1;
    const prev = existing.get(String(contact._id));
    if (prev) {
      // At most once per inactive spell: only a buyer who ordered again after their last
      // enrolment and then went quiet again can come back (and only with reEnroll after_exit).
      if (automation.reEnroll !== "after_exit" || !FINISHED.includes(prev.status)) continue;
      if (!(contact.stats?.lastOrderAt && new Date(contact.stats.lastOrderAt) > new Date(prev.cycleStartedAt))) continue;
    }
    const lastOrderAt = contact.stats?.lastOrderAt ? new Date(contact.stats.lastOrderAt) : null;
    const r = await enrollOne(automation, contact, {
      source: "inactivity_scan",
      context: { event: "inactivity", lastOrderAt },
      reEnrollFilter: lastOrderAt ? { cycleStartedAt: { $lt: lastOrderAt } } : null,
    });
    if (r.enrolled) out.enrolled += 1;
  }
  if (typeof cursor.close === "function") await cursor.close().catch(() => {});
  // Not done: let the next tick in about an hour carry on instead of waiting a full day.
  if (unfinished) {
    await EmailAutomation.updateOne({ _id: automation._id }, { $set: { lastScanAt: new Date(now.getTime() - SCAN_INTERVAL_MS + 3600e3) } }, { timestamps: false });
  }
  return out;
}

// ───────────────────────── running enrollments ─────────────────────────

async function claimNext(automationIds) {
  const now = new Date();
  const lockId = crypto.randomUUID();
  return AutomationEnrollment.findOneAndUpdate(
    {
      automationId: { $in: automationIds },
      status: { $in: LIVE },
      nextRunAt: { $lte: now },
      $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(now.getTime() - LOCK_MS) } }],
    },
    { $set: { lockedAt: now, lockId } },
    { sort: { nextRunAt: 1 }, returnDocument: "after", timestamps: false }
  ).lean();
}

/** Follows the redirects left by deleted steps until a step that exists (null when none). */
function resolveRedirect(automation, stepId, stepsById) {
  const map = automation.stepRedirects || {};
  let id = stepId;
  for (let i = 0; i < 20; i++) {
    if (!Object.prototype.hasOwnProperty.call(map, id)) return null;
    id = map[id];
    if (!id) return null;
    if (stepsById.has(id)) return id;
  }
  return null;
}

/**
 * Abandoned-checkout flows re-check their cart before each email: a cart that turned into an
 * order ("recovered") means the goal was reached, and a cart whose email was corrected to another
 * address no longer belongs to this person.
 */
async function cartProblem(context, contact) {
  const id = oid(context?.cart?.id);
  if (!id) return null;
  const cart = await mongoose.connection.collection("abandonedcarts").findOne({ _id: id }, { projection: { status: 1, "contact.email": 1 } });
  if (!cart) return null;
  if (cart.status !== "active") return "recovered";
  const email = String(cart.contact?.email || "").trim().toLowerCase();
  if (email && contact?.email && email !== contact.email) return "cart_changed";
  return null;
}

async function evaluateCondition(config, { enrollment, contact }) {
  const c = config || {};
  const since = enrollment.cycleStartedAt || enrollment.enrolledAt || new Date(0);
  switch (c.kind) {
    case "opened":
    case "clicked": {
      const filter = { enrollmentId: enrollment._id, createdAt: { $gte: new Date(since) } };
      if (c.emailStepId) filter.stepId = String(c.emailStepId);
      const msg = await EmailMessage.findOne(filter).sort({ createdAt: -1 }).select("openedAt clickedAt").lean();
      return c.kind === "opened" ? Boolean(msg?.openedAt || msg?.clickedAt) : Boolean(msg?.clickedAt);
    }
    case "has_tag":
      return (contact.tags || []).some((t) => normTag(t) === normTag(c.value));
    case "in_category":
      return (contact.sources || []).some((s) => s.type === c.value);
    case "in_list": {
      const id = oid(c.value);
      if (!id) return false;
      if ((contact.lists || []).some((l) => String(l) === String(id))) return true;
      const { contactMatches } = await import("./segments");
      return contactMatches(contact._id, String(id)).catch(() => false);
    }
    case "ordered_since_enrollment":
      return Boolean(contact.stats?.lastOrderAt && new Date(contact.stats.lastOrderAt) > new Date(since));
    case "status":
      return contact.status === c.value;
    default:
      throw new Error(`Unknown condition "${c.kind}"`);
  }
}

async function runAction(config, contact) {
  const c = config || {};
  const contacts = await import("./contacts");
  switch (c.action) {
    case "add_tag":
      await contacts.addTags([contact._id], [c.value]);
      return `Added tag “${normTag(c.value)}”`;
    case "remove_tag":
      await contacts.removeTags([contact._id], [c.value]);
      return `Removed tag “${normTag(c.value)}”`;
    case "add_to_list":
      await contacts.addToList([contact._id], c.value);
      return "Added to list";
    case "remove_from_list":
      await contacts.removeFromList([contact._id], c.value);
      return "Removed from list";
    default:
      throw new Error(`Unknown action "${c.action}"`);
  }
}

/** Runs one claimed enrollment through as many zero-delay steps as it can. */
async function runEnrollment(enrollment, automation, ctx) {
  const stepsById = new Map((automation.steps || []).map((s) => [s.id, s]));
  const goal = effectiveGoal(automation);
  const since = new Date(enrollment.cycleStartedAt || enrollment.enrolledAt || 0);
  const history = [];
  const context = { ...(enrollment.context || {}) };
  let contact = await loadContact(enrollment.contactId);
  let stepId = enrollment.currentStepId;
  let lastStepId = stepId;
  let result = null; // { status, nextRunAt, exitReason, error, attempts }
  let emailsQueued = 0;

  const finish = (status, extra = {}) => {
    result = { status, nextRunAt: null, ...extra };
  };

  for (let i = 0; !result; i++) {
    if (i >= MAX_STEPS_PER_RUN) {
      const yields = (context.yields || 0) + 1;
      if (yields > MAX_YIELDS_WITHOUT_WAIT) {
        history.push(hist(stepsById.get(stepId), "exited", EXIT_REASONS.too_many_steps));
        finish("exited", { exitReason: "too_many_steps" });
      } else {
        context.yields = yields;
        result = { status: "active", nextRunAt: new Date(Date.now() + 60e3) };
      }
      break;
    }
    if (!stepId) {
      history.push({ stepId: lastStepId, stepType: "end", at: new Date(), result: "completed", detail: EXIT_REASONS.completed });
      finish("completed");
      break;
    }
    let step = stepsById.get(stepId);
    if (!step) {
      const to = resolveRedirect(automation, stepId, stepsById);
      if (to) {
        history.push({ stepId, stepType: null, at: new Date(), result: "moved", detail: `Their step was removed; moved to “${describeStep(stepsById.get(to))}”` });
        stepId = to;
        continue;
      }
      history.push({ stepId, stepType: null, at: new Date(), result: "exited", detail: EXIT_REASONS.step_removed });
      finish("exited", { exitReason: "step_removed" });
      break;
    }
    lastStepId = step.id;

    // Gates checked before every step.
    if (!contact || contact.unsubscribeReason === "erased") {
      history.push(hist(step, "exited", EXIT_REASONS.contact_deleted));
      finish("exited", { exitReason: "contact_deleted" });
      break;
    }
    if (SUPPRESSED_STATUSES.includes(contact.status)) {
      history.push(hist(step, "exited", EXIT_REASONS[contact.status] || contact.status));
      finish("exited", { exitReason: contact.status });
      break;
    }
    if (goal === "order_placed" && contact.stats?.lastOrderAt && new Date(contact.stats.lastOrderAt) > since) {
      history.push(hist(step, "goal_reached", EXIT_REASONS.goal_reached));
      finish("exited", { exitReason: "goal_reached" });
      break;
    }

    // Abandoned-checkout flows: the cart must still be open and still belong to this person.
    // (Not on the first step: the flow starts with its wait right after the cart got an email.)
    if (context.cart?.id && step.id !== (automation.steps?.[0]?.id || null)) {
      const cartIssue = await cartProblem(context, contact);
      if (cartIssue) {
        history.push(hist(step, "exited", EXIT_REASONS[cartIssue]));
        finish("exited", { exitReason: cartIssue });
        break;
      }
    }

    try {
      if (step.type === "email") {
        const problem = consentProblem(contact, automation.consentMode);
        if (problem) {
          history.push(hist(step, "exited", EXIT_REASONS[problem] || problem));
          finish("exited", { exitReason: problem });
          break;
        }
        const sent = await sendEmailStep(step, { enrollment, automation, contact, context, ctx });
        if (sent.blocked) {
          // Settings make sending impossible right now (e.g. no physical address): hold here, retry later.
          if (context.blocked !== sent.blocked) history.push(hist(step, "held", sent.blocked));
          context.blocked = sent.blocked;
          result = { status: "active", nextRunAt: new Date(Date.now() + 30 * 60e3) };
          break;
        }
        context.blocked = null;
        if (!sent.deduped) emailsQueued += 1;
        history.push(hist(step, "queued", sent.deduped ? `${sent.subject} (already queued)` : sent.subject, { messageId: sent.messageId }));
        stepId = step.next;
        continue;
      }

      if (step.type === "wait") {
        const now = new Date();
        if (context.wait && context.wait.stepId === step.id) {
          const until = new Date(context.wait.until);
          if (until <= now) {
            history.push(hist(step, "waited", "Wait finished"));
            context.wait = null;
            context.yields = 0;
            stepId = step.next;
            continue;
          }
          result = { status: "waiting", nextRunAt: until };
          break;
        }
        const until = computeWaitUntil(step.config, now);
        if (until <= now) {
          history.push(hist(step, "waited", "Nothing to wait for"));
          stepId = step.next;
          continue;
        }
        context.wait = { stepId: step.id, until, startedAt: now };
        context.yields = 0;
        history.push(hist(step, "waiting", `Until ${until.toISOString()}`));
        result = { status: "waiting", nextRunAt: until };
        break;
      }

      if (step.type === "condition") {
        const yes = await evaluateCondition(step.config, { enrollment, contact });
        history.push(hist(step, yes ? "yes" : "no", yes ? "Yes path" : "No path"));
        stepId = yes ? step.yes : step.no;
        continue;
      }

      if (step.type === "action") {
        const detail = await runAction(step.config, contact);
        history.push(hist(step, "done", detail));
        contact = await loadContact(enrollment.contactId);
        stepId = step.next;
        continue;
      }

      if (step.type === "exit") {
        history.push(hist(step, "exited", EXIT_REASONS.exit_step));
        finish("exited", { exitReason: "exit_step" });
        break;
      }

      throw new Error(`Unknown step type "${step.type}"`);
    } catch (err) {
      const attempts = (enrollment.attempts || 0) + 1;
      const message = String(err?.message || err).slice(0, 300);
      history.push(hist(step, "error", message));
      if (attempts >= MAX_ATTEMPTS) {
        finish("failed", { exitReason: "error", error: message, attempts });
      } else {
        result = { status: "active", nextRunAt: new Date(Date.now() + attempts * 5 * 60e3), error: message, attempts };
      }
      stepId = step.id;
      break;
    }
  }

  // Commit, only if we still hold the lock (a goal or an admin may have ended the journey meanwhile).
  const now = new Date();
  const finished = FINISHED.includes(result.status);
  const set = {
    status: result.status,
    currentStepId: stepId || lastStepId,
    nextRunAt: result.nextRunAt,
    context: finished ? { ...context, wait: null, blocked: null, yields: 0 } : context,
    lockedAt: null,
    lockId: null,
    attempts: result.attempts || 0,
    error: result.error || null,
  };
  if (result.status === "completed") set.completedAt = now;
  if (result.status === "exited" || result.status === "failed") {
    set.exitedAt = now;
    set.exitReason = result.exitReason || null;
  }
  const update = { $set: set };
  if (history.length) update.$push = { history: { $each: history, $slice: -HISTORY_CAP } };
  const r = await AutomationEnrollment.updateOne({ _id: enrollment._id, lockId: enrollment.lockId }, update);
  if (!r.matchedCount) return { status: "lost_lock", emailsQueued };
  if (result.status === "completed") await EmailAutomation.updateOne({ _id: automation._id }, { $inc: { "stats.completed": 1 } }, { timestamps: false });
  if (result.status === "exited") await EmailAutomation.updateOne({ _id: automation._id }, { $inc: { "stats.exited": 1 } }, { timestamps: false });
  return { status: result.status, emailsQueued };
}

/**
 * Runs due enrollments. Safe to call from several places at once (atomic claims).
 * @returns {Promise<{ processed, emailsQueued, completed, exited, waiting, failed, errors, scanEnrolled, skippedAutomations }>}
 */
export async function processDueEnrollments({ limit = 50, deadlineMs = 8000 } = {}) {
  const out = { processed: 0, emailsQueued: 0, completed: 0, exited: 0, waiting: 0, failed: 0, errors: 0, scanEnrolled: 0 };
  const deadline = Date.now() + Math.max(500, Number(deadlineMs) || 8000);
  const max = Math.max(1, Math.min(1000, Number(limit) || 50));
  try {
    await dbConnect();
    const active = await EmailAutomation.find({ status: "active" }).lean();
    if (!active.length) return out;
    const byId = new Map(active.map((a) => [String(a._id), a]));

    for (const a of active) {
      if (a.trigger?.type !== "inactivity") continue;
      if (Date.now() > deadline - 1000) break;
      try {
        const r = await runInactivityScan(a, deadline - 1000);
        out.scanEnrolled += r.enrolled;
      } catch (err) {
        console.error(`[automations] inactivity scan for "${a.name}" failed:`, err?.message || err);
      }
    }

    const ctx = { renderCache: new Map(), settings: null };
    const ids = active.map((a) => a._id);
    while (out.processed < max && Date.now() < deadline) {
      const enrollment = await claimNext(ids);
      if (!enrollment) break;
      out.processed += 1;
      const automation = byId.get(String(enrollment.automationId));
      try {
        const r = await runEnrollment(enrollment, automation, ctx);
        out.emailsQueued += r.emailsQueued || 0;
        if (r.status === "completed") out.completed += 1;
        else if (r.status === "exited") out.exited += 1;
        else if (r.status === "waiting") out.waiting += 1;
        else if (r.status === "failed") out.failed += 1;
      } catch (err) {
        out.errors += 1;
        console.error("[automations] enrollment run failed:", err?.message || err);
        // Release the lock with a back-off so one broken record cannot hog the queue.
        await AutomationEnrollment.updateOne(
          { _id: enrollment._id, lockId: enrollment.lockId },
          { $set: { lockedAt: null, lockId: null, nextRunAt: new Date(Date.now() + 10 * 60e3), error: String(err?.message || err).slice(0, 300) } }
        ).catch(() => {});
      }
    }
  } catch (err) {
    console.error("[automations] processDueEnrollments failed:", err?.message || err);
    out.error = err?.message || String(err);
  }
  return out;
}

// ───────────────────────── edits ─────────────────────────

/**
 * After an automation's steps were replaced: people sitting on a step that no longer exists move
 * to the next surviving step (and run now), or exit with "step_removed" when nothing follows.
 * `redirects` comes from computeStepRedirects(oldSteps, newSteps). Returns { moved, exited }.
 */
export async function applyStepRemovals(automationId, redirects) {
  const out = { moved: 0, exited: 0 };
  const entries = Object.entries(redirects || {});
  if (!entries.length) return out;
  await dbConnect();
  const now = new Date();
  const unlocked = { $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(now.getTime() - LOCK_MS) } }] };
  for (const [removed, to] of entries) {
    const filter = { automationId: oid(automationId), currentStepId: removed, status: { $in: LIVE }, ...unlocked };
    if (to) {
      const r = await AutomationEnrollment.updateMany(filter, {
        $set: { currentStepId: to, status: "active", nextRunAt: now, "context.wait": null },
        $push: { history: { $each: [{ stepId: removed, stepType: null, at: now, result: "moved", detail: "Their step was removed from the flow; moved to the next step" }], $slice: -HISTORY_CAP } },
      });
      out.moved += r.modifiedCount || 0;
    } else {
      const r = await AutomationEnrollment.updateMany(filter, {
        $set: { status: "exited", exitReason: "step_removed", exitedAt: now, nextRunAt: null, "context.wait": null },
        $push: { history: { $each: [{ stepId: removed, stepType: null, at: now, result: "exited", detail: EXIT_REASONS.step_removed }], $slice: -HISTORY_CAP } },
      });
      out.exited += r.modifiedCount || 0;
    }
  }
  return out;
}

/** Ends one person's journey from the admin. */
export async function removeEnrollment(enrollmentId) {
  await dbConnect();
  const now = new Date();
  const r = await AutomationEnrollment.findOneAndUpdate(
    { _id: oid(enrollmentId), status: { $in: LIVE } },
    {
      $set: { status: "exited", exitReason: "removed_by_admin", exitedAt: now, nextRunAt: null, lockedAt: null, lockId: null, "context.wait": null },
      $push: { history: { $each: [{ stepId: null, stepType: "admin", at: now, result: "exited", detail: EXIT_REASONS.removed_by_admin }], $slice: -HISTORY_CAP } },
    },
    { returnDocument: "after" }
  ).lean();
  if (r) await EmailMessage.updateMany({ enrollmentId: r._id, status: "queued" }, { $set: { status: "skipped", skipReason: "removed_from_flow" } });
  return r;
}

// ───────────────────────── email delivery (render -> personalise -> queue) ─────────────────────────

const FLOW_TAG_RE = /\{\{\s*(cart_url|order_number|order_total|cart_total)\s*\}\}|%7B%7B\s*(cart_url|order_number|order_total|cart_total)\s*%7D%7D/gi;

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

// "$207.00" (USD, as before) or "Rs 39,200".
const flowMoney = (n, currency) => (normalizeCurrency(currency) === "USD" ? `$${Number(n).toFixed(2)}` : formatPriceFixed(n, currency));

/**
 * Automation-only merge tags, filled from the trigger context. `currency` is the store currency (cart totals, and
 * order totals whose event did not record the order's own currency).
 */
function applyFlowTags(html, context, baseUrl, currency = "USD") {
  const cart = context?.cart || {};
  const order = context?.order || {};
  const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : `${baseUrl}/checkout`);
  return String(html || "").replace(FLOW_TAG_RE, (_m, a, b) => {
    const tag = String(a || b).toLowerCase();
    if (tag === "cart_url") return escapeHtml(safeUrl(cart.recoveryUrl));
    if (tag === "order_number") return escapeHtml(order.number || order.refId || "");
    if (tag === "order_total") return escapeHtml(order.total ? flowMoney(order.total, order.currency || currency) : "");
    if (tag === "cart_total") return escapeHtml(cart.total ? flowMoney(cart.total, currency) : "");
    return "";
  });
}

async function sendEmailStep(step, { enrollment, automation, contact, context, ctx }) {
  const since = new Date(enrollment.cycleStartedAt || enrollment.enrolledAt || 0);
  // Idempotent: one message per step per cycle, even if a crash re-runs this step.
  const existing = await EmailMessage.findOne({ enrollmentId: enrollment._id, stepId: step.id, createdAt: { $gte: since } })
    .select("_id subject")
    .lean();
  if (existing) return { messageId: existing._id, subject: existing.subject, deduped: true };
  return deliverAutomationEmail(step, { enrollment, automation, contact, context, ctx });
}

/** The blocks/design/subject an email step sends (its own content, or the linked template's). */
async function emailContent(step) {
  const c = step.config || {};
  if (emailHasContent({ blocks: c.blocks }) || !c.templateId) return c;
  const EmailTemplate = (await import("@/models/EmailTemplate")).default;
  const t = await EmailTemplate.findById(oid(c.templateId)).select("subject preheader blocks design").lean();
  if (!t) throw new Error("The template this email uses was deleted");
  return { ...c, blocks: t.blocks, design: c.design || t.design, subject: c.subject || t.subject, preheader: c.preheader || t.preheader };
}

/**
 * Renders the step (cached per tick), fills the flow-only merge tags and enqueues one message.
 * Personalisation, the footer, tracking and consent re-checks happen in mailer.deliver().
 */
async function deliverAutomationEmail(step, { enrollment, automation, contact, context, ctx }) {
  const [{ renderEmail }, { enqueueMessages, sendingBlocker }, { getMarketingSettings }, { marketingBaseUrl }] = await Promise.all([
    import("./render"),
    import("./queue"),
    import("./settings"),
    import("./tokens"),
  ]);
  if (!ctx.settings) ctx.settings = await getMarketingSettings();
  const blocker = sendingBlocker(ctx.settings);
  if (blocker) return { blocked: blocker };

  const key = `${automation._id}:${automation.version || 1}:${automation.updatedAt ? new Date(automation.updatedAt).getTime() : 0}:${step.id}`;
  let rendered = ctx.renderCache.get(key);
  if (!rendered) {
    const content = await emailContent(step);
    const subject = String(content.subject || "").trim();
    if (!subject) throw new Error("This email has no subject");
    if (!emailHasContent(content)) throw new Error("This email has no content");
    const out = await renderEmail({ blocks: content.blocks, design: content.design, subject, preheader: content.preheader || "", settings: ctx.settings });
    rendered = { html: out.html, text: out.text, subject, preheader: content.preheader || "" };
    ctx.renderCache.set(key, rendered);
  }
  const base = marketingBaseUrl();
  const currency = await getStoreCurrency();
  const html = applyFlowTags(rendered.html, context, base, currency);
  const text = rendered.text ? applyFlowTags(rendered.text, context, base, currency).replace(/&amp;/g, "&") : undefined;
  const now = new Date();
  await enqueueMessages([
    {
      kind: "automation",
      automationId: automation._id,
      enrollmentId: enrollment._id,
      stepId: step.id,
      contactId: contact._id,
      to: contact.email,
      subject: rendered.subject,
      preheader: rendered.preheader,
      label: String(automation.name || "Automation").slice(0, 300),
      html,
      text,
      scheduledFor: now,
    },
  ]);
  const since = new Date(enrollment.cycleStartedAt || enrollment.enrolledAt || 0);
  const msg = await EmailMessage.findOne({ enrollmentId: enrollment._id, stepId: step.id, createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .select("_id")
    .lean();
  if (!msg) throw new Error("The email could not be queued");
  return { messageId: msg._id, subject: rendered.subject, deduped: false };
}

export { emailHasContent, applyFlowTags };
