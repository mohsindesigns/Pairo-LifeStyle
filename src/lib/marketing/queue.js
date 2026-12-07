import crypto from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import { isSmtpConfigured } from "@/lib/email";
import EmailMessage from "@/models/EmailMessage";
import MarketingSettings from "@/models/MarketingSettings";
import { MESSAGE_KINDS } from "./sources";
import { getMarketingSettings, recordTick } from "./settings";
import { deliver, MARKETING_KINDS } from "./mailer";
import { normalizeEmail, incCampaignStats } from "./contacts";
import * as campaignsEngine from "./campaigns";
import * as automationsEngine from "./automations";

// The send queue: enqueue, atomic claiming, rate limit, retries, stuck-message recovery, stopped
// campaigns, campaign completion, and the tick that drives it all (cron + admin poller).

const STUCK_MS = 10 * 60_000;
const MAX_ATTEMPTS = 3;
const TICK_LOCK_MS = 45_000;
const ENQUEUE_CHUNK = 1000;
const ENQUEUE_FIELDS = [
  "kind", "campaignId", "automationId", "enrollmentId", "stepId", "contactId", "to", "subject", "preheader",
  "label", "html", "text", "fromName", "fromEmail", "replyTo", "scheduledFor", "staffId",
];

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function oid(v) {
  const s = v && v._id ? String(v._id) : v ? String(v) : "";
  return /^[a-f0-9]{24}$/i.test(s) ? new mongoose.Types.ObjectId(s) : null;
}

/**
 * Inserts queued messages (insertMany ordered:false). Duplicates (same campaign + contact, or a
 * repeated token) are ignored, so re-enqueuing is idempotent. Every message needs a kind and a
 * valid `to`; campaign messages need campaignId + contactId. Throws 400 on an invalid message
 * (nothing is inserted from that call).
 * @param {object[]} messages
 * @returns {Promise<number>} how many were inserted
 */
export async function enqueueMessages(messages) {
  if (!Array.isArray(messages)) throw httpError(400, "enqueueMessages expects an array");
  if (!messages.length) return 0;
  const docs = messages.map((m, i) => {
    if (!m || typeof m !== "object") throw httpError(400, `Message ${i} is not an object`);
    if (!MESSAGE_KINDS.includes(m.kind)) throw httpError(400, `Message ${i}: unknown kind "${m.kind}"`);
    const to = normalizeEmail(m.to);
    if (!to) throw httpError(400, `Message ${i}: invalid recipient "${m.to}"`);
    if (m.kind === "campaign" && (!oid(m.campaignId) || !oid(m.contactId))) throw httpError(400, `Message ${i}: campaign messages need campaignId and contactId`);
    if (MARKETING_KINDS.includes(m.kind) && !oid(m.contactId)) throw httpError(400, `Message ${i}: ${m.kind} messages need a contactId`);
    const doc = {};
    for (const k of ENQUEUE_FIELDS) if (m[k] !== undefined && m[k] !== null) doc[k] = m[k];
    doc.to = to;
    for (const k of ["campaignId", "automationId", "enrollmentId", "contactId", "staffId"]) {
      if (doc[k] !== undefined) {
        const id = oid(doc[k]);
        if (!id) throw httpError(400, `Message ${i}: invalid ${k}`);
        doc[k] = id;
      }
    }
    const when = doc.scheduledFor ? new Date(doc.scheduledFor) : new Date();
    doc.scheduledFor = Number.isNaN(when.getTime()) ? new Date() : when;
    doc.status = "queued";
    doc.attempts = 0;
    return doc;
  });

  await dbConnect();
  let inserted = 0;
  for (let i = 0; i < docs.length; i += ENQUEUE_CHUNK) {
    const chunk = docs.slice(i, i + ENQUEUE_CHUNK);
    try {
      const res = await EmailMessage.insertMany(chunk, { ordered: false, throwOnValidationError: true });
      inserted += Array.isArray(res) ? res.length : 0;
    } catch (err) {
      const writeErrors = err?.writeErrors || err?.result?.writeErrors || [];
      const nonDup = writeErrors.filter((e) => (e?.code ?? e?.err?.code) !== 11000);
      if (!writeErrors.length || nonDup.length) throw err;
      const ok = err?.insertedDocs?.length ?? err?.result?.insertedCount ?? err?.result?.nInserted;
      inserted += Number.isFinite(ok) ? ok : chunk.length - writeErrors.length;
    }
  }
  return inserted;
}

/** Why marketing messages cannot go out right now (null = clear). */
export function sendingBlocker(settings) {
  if (settings.deliveryMode === "live" && !isSmtpConfigured()) return "Live sending is on but SMTP is not configured on the server";
  if (!String(settings.physicalAddress || "").trim()) return "Add the physical mailing address in Marketing settings before sending marketing email";
  return null;
}

/** Puts messages stuck in "sending" (worker died) back in the queue, or fails them safely. */
async function recoverStuck(now) {
  const cutoff = new Date(now.getTime() - STUCK_MS);
  const out = { requeued: 0, failed: 0 };
  // Not yet handed to SMTP: retrying cannot duplicate.
  const r1 = await EmailMessage.updateMany(
    { status: "sending", lockedAt: { $lt: cutoff }, sendStartedAt: { $exists: false }, attempts: { $lt: MAX_ATTEMPTS } },
    { $set: { status: "queued", scheduledFor: now, error: "Requeued after the worker stopped" }, $unset: { lockedAt: 1, lockId: 1 } }
  );
  out.requeued = r1.modifiedCount || 0;
  // Handed to SMTP (outcome unknown) or out of attempts: fail, never risk a second copy.
  const stuck = await EmailMessage.find({ status: "sending", lockedAt: { $lt: cutoff } }).select("_id campaignId sendStartedAt").limit(500).lean();
  for (const m of stuck) {
    const error = m.sendStartedAt
      ? "Delivery outcome unknown (the worker stopped while sending); not retried so it is never sent twice"
      : `Gave up after ${MAX_ATTEMPTS} attempts`;
    const r = await EmailMessage.updateOne({ _id: m._id, status: "sending", lockedAt: { $lt: cutoff } }, { $set: { status: "failed", error }, $unset: { lockedAt: 1, lockId: 1 } });
    if (r.modifiedCount === 1) {
      out.failed++;
      if (m.campaignId) await incCampaignStats(m.campaignId, { failed: 1 });
    }
  }
  return out;
}

/** Marks queued messages of stopped / missing / failed campaigns as skipped. */
async function skipStoppedCampaigns() {
  const ids = await EmailMessage.distinct("campaignId", { status: "queued", campaignId: { $exists: true } });
  if (!ids.length) return 0;
  const live = await mongoose.connection.collection("emailcampaigns")
    .find({ _id: { $in: ids.slice(0, 1000) } }, { projection: { status: 1 } }).toArray();
  const statusById = new Map(live.map((c) => [String(c._id), c.status]));
  let skipped = 0;
  for (const id of ids.slice(0, 1000)) {
    const st = statusById.get(String(id));
    const reason = !st ? "campaign_missing" : st === "cancelled" ? "cancelled" : st === "failed" ? "campaign_failed" : null;
    if (!reason) continue;
    const r = await EmailMessage.updateMany({ campaignId: id, status: "queued" }, { $set: { status: "skipped", skipReason: reason } });
    if (r.modifiedCount) {
      skipped += r.modifiedCount;
      if (st) await incCampaignStats(id, { skipped: r.modifiedCount });
    }
  }
  return skipped;
}

/** A "sending" campaign with nothing left queued or sending (and enqueueing finished) becomes "sent". */
async function completeCampaigns(now) {
  const col = mongoose.connection.collection("emailcampaigns");
  const sending = await col.find({ status: "sending" }, { projection: { _id: 1, enqueue: 1 } }).limit(200).toArray();
  let completed = 0;
  for (const c of sending) {
    if (c.enqueue?.state && c.enqueue.state !== "done") continue;
    const open = await EmailMessage.exists({ campaignId: c._id, status: { $in: ["queued", "sending"] } });
    if (open) continue;
    const r = await col.updateOne({ _id: c._id, status: "sending" }, { $set: { status: "sent", sentAt: now, updatedAt: now } });
    completed += r.modifiedCount || 0;
  }
  return completed;
}

/**
 * Processes due queued messages: recovers stuck ones, skips stopped campaigns, claims messages one
 * at a time atomically (queued → sending) up to `limit`, the per-minute rate (EmailMessage.sentAt
 * in the last 60 s against settings.ratePerMinute) and `deadlineMs`, delivers each, then marks
 * finished campaigns as sent.
 * @returns {Promise<object>} counts: claimed, sent, failed, skipped, retried, blocked, requeued,
 *   stuckFailed, campaignSkipped, campaignsCompleted, rateLimited, remainingBudget, blocker
 */
export async function processQueue({ limit = 50, deadlineMs = 8000 } = {}) {
  const started = Date.now();
  const max = Math.max(1, Math.min(Number(limit) || 50, 500));
  const deadline = Math.max(500, Math.min(Number(deadlineMs) || 8000, 55_000));
  await dbConnect();
  const settings = await getMarketingSettings();
  const now = new Date();
  const out = {
    claimed: 0, sent: 0, failed: 0, skipped: 0, retried: 0, blocked: 0,
    requeued: 0, stuckFailed: 0, campaignSkipped: 0, campaignsCompleted: 0,
    rateLimited: false, remainingBudget: 0, blocker: null,
  };

  const stuck = await recoverStuck(now);
  out.requeued = stuck.requeued;
  out.stuckFailed = stuck.failed;
  out.campaignSkipped = await skipStoppedCampaigns();

  out.blocker = sendingBlocker(settings);
  // While blocked, only non-marketing kinds may be claimed (tests and transactional are never queued
  // for long, but a retried one can still go).
  const kindFilter = out.blocker ? { kind: { $nin: [...MARKETING_KINDS, "direct"] } } : {};

  const sentLastMinute = await EmailMessage.countDocuments({ sentAt: { $gte: new Date(Date.now() - 60_000) } });
  let budget = Math.max(0, (settings.ratePerMinute || 60) - sentLastMinute);
  if (budget === 0) out.rateLimited = true;

  while (out.claimed < max && budget > 0 && Date.now() - started < deadline) {
    const lockId = crypto.randomUUID();
    const claimed = await EmailMessage.findOneAndUpdate(
      { status: "queued", $or: [{ scheduledFor: { $lte: new Date() } }, { scheduledFor: null }], ...kindFilter },
      { $set: { status: "sending", lockedAt: new Date(), lockId }, $inc: { attempts: 1 } },
      { sort: { scheduledFor: 1, _id: 1 }, returnDocument: "after", projection: { _id: 1, lockId: 1 } }
    ).lean();
    if (!claimed) break;
    out.claimed++;
    budget--;
    const r = await deliver(claimed, { settings });
    if (r.status === "sent") out.sent++;
    else if (r.status === "failed") out.failed++;
    else if (r.status === "skipped") out.skipped++;
    else if (r.status === "retry") out.retried++;
    else if (r.status === "blocked") out.blocked++;
  }
  if (budget === 0 && out.claimed < max) out.rateLimited = true;
  out.remainingBudget = budget;

  out.campaignsCompleted = await completeCampaigns(new Date());
  out.ms = Date.now() - started;
  return out;
}

/** Starts every scheduled campaign that is due (startCampaign is idempotent on its side). */
export async function processScheduledCampaigns({ deadlineMs = 20_000 } = {}) {
  const started = Date.now();
  // Big audiences are enqueued in slices: whatever is left after the deadline is picked up by
  // resumeStalledCampaigns, so a tick (or the short tick after a form capture) never overruns.
  const left = () => Math.max(2000, deadlineMs - (Date.now() - started));
  await dbConnect();
  const due = await mongoose.connection.collection("emailcampaigns")
    .find({ status: "scheduled", scheduledAt: { $lte: new Date() } }, { projection: { _id: 1 } })
    .sort({ scheduledAt: 1 }).limit(10).toArray();
  const out = { due: due.length, started: 0, errors: [] };
  for (const c of due) {
    try {
      const r = await campaignsEngine.startCampaign(String(c._id), { deadlineMs: left() });
      if (!r || r.ok !== false) out.started++;
      else out.errors.push({ campaignId: String(c._id), error: r.error || r.code || "not started" });
    } catch (err) {
      out.errors.push({ campaignId: String(c._id), error: String(err?.message || err).slice(0, 300) });
    }
  }
  if (typeof campaignsEngine.resumeStalledCampaigns === "function") {
    try {
      const r = await campaignsEngine.resumeStalledCampaigns({ deadlineMs: left() });
      out.resumed = r?.resumed ?? 0;
    } catch (err) {
      out.errors.push({ error: `resume: ${String(err?.message || err).slice(0, 300)}` });
    }
  }
  return out;
}

/** Takes the tick lock; returns its owner id, or null when another tick holds it. */
async function acquireTickLock() {
  const now = new Date();
  try {
    await MarketingSettings.updateOne({ key: "main" }, { $setOnInsert: { key: "main" } }, { upsert: true, timestamps: false });
  } catch {
    // a concurrent first tick created it
  }
  const lockId = crypto.randomUUID();
  const r = await MarketingSettings.updateOne(
    { key: "main", $or: [{ "tick.lockedUntil": { $exists: false } }, { "tick.lockedUntil": null }, { "tick.lockedUntil": { $lt: now } }] },
    { $set: { "tick.lockedUntil": new Date(now.getTime() + TICK_LOCK_MS), "tick.lockId": lockId } },
    { timestamps: false }
  );
  return r.modifiedCount === 1 ? lockId : null;
}

// Only the owner releases: a tick that overran its lock must not free the lock of the tick that
// took over after it expired (two ticks at once would double the per-minute send rate).
async function releaseTickLock(lockId) {
  try {
    await MarketingSettings.updateOne({ key: "main", "tick.lockId": lockId }, { $set: { "tick.lockedUntil": null, "tick.lockId": null } }, { timestamps: false });
  } catch {
    // expires on its own
  }
}

/**
 * One marketing heartbeat: due scheduled campaigns, the queue, due automation steps, then the
 * queue again for anything the automations just queued. Ticks never overlap (a short lock in the
 * settings document); a tick that finds the lock held returns { skipped: "busy" }.
 */
export async function runMarketingTick({ deadlineMs = 8000 } = {}) {
  const started = Date.now();
  await dbConnect();
  const lockId = await acquireTickLock();
  if (!lockId) return { skipped: "busy", ms: Date.now() - started };
  const out = { scheduled: null, queue: null, automations: null, errors: [] };
  const step = async (key, fn) => {
    try {
      out[key] = await fn();
    } catch (err) {
      out.errors.push({ step: key, error: String(err?.message || err).slice(0, 300) });
    }
  };
  try {
    await step("scheduled", () => processScheduledCampaigns({ deadlineMs: Math.max(2000, Math.round(deadlineMs / 2)) }));
    await step("queue", () => processQueue({ limit: 50, deadlineMs: Math.max(3000, deadlineMs - (Date.now() - started)) }));
    await step("automations", () =>
      typeof automationsEngine.processDueEnrollments === "function"
        ? automationsEngine.processDueEnrollments({ limit: 50, deadlineMs: Math.max(1000, Math.min(4000, deadlineMs - (Date.now() - started))) })
        : null
    );
    const left = deadlineMs - (Date.now() - started);
    if (left > 1500 && out.queue && !out.queue.rateLimited) {
      await step("queueAfterAutomations", () => processQueue({ limit: 50, deadlineMs: left - 500 }));
    }
  } finally {
    out.ms = Date.now() - started;
    await recordTick({
      at: new Date(), ms: out.ms,
      sent: (out.queue?.sent || 0) + (out.queueAfterAutomations?.sent || 0),
      failed: (out.queue?.failed || 0) + (out.queueAfterAutomations?.failed || 0),
      skipped: (out.queue?.skipped || 0) + (out.queueAfterAutomations?.skipped || 0),
      blocker: out.queue?.blocker || null,
      errors: out.errors.length,
    });
    await releaseTickLock(lockId);
  }
  return out;
}
