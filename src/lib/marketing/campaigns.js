// Campaign engine: start (enqueue), schedule, stop, duplicate and report email campaigns.
//
// Sending model: startCampaign claims the campaign with one atomic status flip (so a double
// click or two concurrent ticks can never start it twice), renders the email once, then walks
// the audience with a keyset cursor and enqueues one EmailMessage per contact in batches of 500.
// The unique index { campaignId, contactId } on EmailMessage makes every batch idempotent, so an
// interrupted start resumes from its checkpoint without ever emailing a contact twice.
// Per-contact personalisation, the compliance footer, UTM tags and click/open tracking are applied
// by mailer.deliver() at send time with the message's own token (enqueueMessages assigns the
// token), so the stored queue HTML keeps its merge tags. Delivery is queue.js's processQueue.
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import EmailCampaign from "@/models/EmailCampaign";
import EmailMessage from "@/models/EmailMessage";
import MarketingContact from "@/models/MarketingContact";
import { getFromAddress, isSmtpConfigured } from "@/lib/email";
import { SOURCE_TYPES } from "./sources";
import { getMarketingSettings } from "./settings";
import { buildAudienceFilter } from "./segments";
import { renderEmail } from "./render";
import { personalize } from "./merge";
import { enqueueMessages } from "./queue";
import { sendTestEmail } from "./mailer";
import { marketingBaseUrl } from "./tokens";
import { normalizeEmail } from "./contacts";
import { isValidLink, validateBlocks } from "@/components/admin/marketing/builder/blocks";

const BATCH_SIZE = 500;
const STALE_ENQUEUE_MS = 3 * 60 * 1000; // an enqueue with no heartbeat for this long is resumed
const MAX_HTML_BYTES = 250 * 1024; // EmailMessage caps html at 300 KB; Gmail clips at ~102 KB
const MIN_SCHEDULE_LEAD_MS = 60 * 1000;
const MAX_SCHEDULE_AHEAD_MS = 366 * 24 * 3600 * 1000;
const NEVER_EMAIL = ["unsubscribed", "bounced", "complained"];
const MATCH_NOTHING = { _id: { $in: [] } };
const EDITABLE = ["draft", "scheduled"];
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export function baseUrl() {
  return marketingBaseUrl();
}

function oid(id) {
  if (id instanceof mongoose.Types.ObjectId) return id;
  return mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null;
}

function fail(code, error, status = 400, extra = {}) {
  return { ok: false, code, error, status, ...extra };
}


// ─── audience ──────────────────────────────────────────────────────────────────────────────

/** The Mongo filter for a campaign's recipients. buildAudienceFilter (segments.js) applies the
 * audience rules and consent; the status clause here repeats the consent rule as a second guard
 * so a bug elsewhere can never mail an unsubscribed, bounced or complained contact. */
export async function campaignAudienceFilter(audience = {}) {
  const consentMode = audience?.consentMode === "all_eligible" ? "all_eligible" : "opted_in";
  // buildAudienceFilter reads "nothing selected" as everyone; a campaign must opt into that.
  if (!audience?.everyone && !hasAudienceSelection(audience)) return MATCH_NOTHING;
  const filter = await buildAudienceFilter({ ...audience, consentMode });
  const statusGuard = consentMode === "all_eligible"
    ? { status: { $in: ["subscribed", "not_subscribed"], $nin: NEVER_EMAIL } }
    : { status: "subscribed" };
  return { $and: [filter || {}, statusGuard] };
}

export async function countCampaignAudience(audience) {
  await dbConnect();
  return MarketingContact.countDocuments(await campaignAudienceFilter(audience));
}

export function hasAudienceSelection(audience = {}) {
  return ["categories", "lists", "segments", "tags"].some((k) => Array.isArray(audience?.[k]) && audience[k].length > 0);
}

// ─── text helpers ──────────────────────────────────────────────────────────────────────────

/** Plain-text merge for the subject line (merge.js escapes for HTML, which a subject must not be). */
export function mergeText(str, contact = {}, settings = {}) {
  return String(str || "")
    .replace(/\{\{\s*([a-z_]+)\s*(?:\|\s*([^}]*?)\s*)?\}\}/gi, (_m, key, fallback) => {
      const fb = fallback ?? "";
      switch (key.toLowerCase()) {
        case "first_name": return contact.firstName || fb;
        case "last_name": return contact.lastName || fb;
        case "full_name": return [contact.firstName, contact.lastName].filter(Boolean).join(" ") || fb;
        case "email": return contact.email || fb;
        case "store_name": return settings.fromName || "PAIRO Lifestyle";
        case "year": return String(new Date().getFullYear());
        default: return fb || "";
      }
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Collect every button (incl. inside columns) so the review checklist can flag missing links. */
function walkBlocks(blocks, fn) {
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== "object") continue;
    fn(b);
    if (b.type === "columns") {
      walkBlocks(b.props?.left, fn);
      walkBlocks(b.props?.right, fn);
    }
  }
}

function contentStats(blocks) {
  let content = 0;
  const buttonsWithoutLink = [];
  walkBlocks(blocks, (b) => {
    if (b.type !== "footer") content += 1;
    if (b.type === "button" && !isValidLink(b.props?.url)) buttonsWithoutLink.push(b.props?.label || "Button");
  });
  return { content, buttonsWithoutLink };
}

/** The store-wide default sender address (what mailer.js falls back to when none is set). */
function defaultFromEmail() {
  try {
    const raw = getFromAddress();
    const m = String(raw).match(/<([^>]+)>/);
    return (m ? m[1] : String(raw)).trim().toLowerCase();
  } catch {
    return "";
  }
}

function resolveSender(campaign, settings) {
  const own = (campaign.fromEmail || settings.fromEmail || "").trim().toLowerCase();
  return {
    fromName: (campaign.fromName || settings.fromName || "PAIRO Lifestyle").trim(),
    fromEmail: own || defaultFromEmail(),
    usingDefaultFrom: !own,
    replyTo: (campaign.replyTo || settings.replyTo || "").trim().toLowerCase(),
  };
}

// ─── readiness (the review checklist; also what startCampaign enforces) ─────────────────────

export async function campaignReadiness(campaign, { settings, audienceCount } = {}) {
  settings = settings || (await getMarketingSettings());
  const sender = resolveSender(campaign, settings);
  const live = settings.deliveryMode === "live";
  const smtp = isSmtpConfigured();
  if (audienceCount === undefined) {
    audienceCount = await countCampaignAudience(campaign.audience);
  }
  const { content, buttonsWithoutLink } = contentStats(campaign.blocks);
  const items = [
    { id: "subject", label: "Subject line is set", ok: Boolean(String(campaign.subject || "").trim()), required: true, step: "details" },
    {
      id: "from", label: "Sender name and email are set", required: true, step: "details",
      ok: Boolean(sender.fromName) && EMAIL_RE.test(sender.fromEmail),
      detail: sender.fromEmail
        ? `${sender.fromName} <${sender.fromEmail}>${sender.usingDefaultFrom ? " (store default)" : ""}`
        : "No from email: set one here or in Marketing settings",
    },
    {
      id: "address", label: "Physical mailing address is set", required: true, step: "settings",
      ok: Boolean(String(settings.physicalAddress || "").trim()),
      detail: settings.physicalAddress ? String(settings.physicalAddress) : "Required by anti-spam law; add it in Marketing settings",
    },
    {
      id: "audience", label: "Audience has recipients", required: true, step: "audience",
      ok: audienceCount > 0, detail: `${audienceCount.toLocaleString("en-US")} ${audienceCount === 1 ? "recipient" : "recipients"}`,
    },
    { id: "content", label: "Email has content", required: true, step: "content", ok: content > 0 },
    {
      id: "links", label: "Every button has a link", required: true, step: "content",
      ok: buttonsWithoutLink.length === 0,
      detail: buttonsWithoutLink.length ? `Missing: ${buttonsWithoutLink.slice(0, 3).join(", ")}${buttonsWithoutLink.length > 3 ? "…" : ""}` : undefined,
    },
  ];
  let issues = [];
  try { issues = validateBlocks(campaign.blocks || []); } catch { issues = []; }
  const otherErrors = issues.filter((x) => x.level === "error" && x.field !== "url");
  if (otherErrors.length) {
    items.push({
      id: "blocks", label: "Content blocks are complete", required: false, step: "content", ok: false, warn: true,
      detail: `${otherErrors.length} ${otherErrors.length === 1 ? "problem" : "problems"}: ${otherErrors[0].message}`,
    });
  }
  if (live) {
    items.push({ id: "smtp", label: "Email server (SMTP) is connected", required: true, step: "settings", ok: smtp, detail: smtp ? undefined : "Live mode needs SMTP credentials" });
  }
  items.push({
    id: "test", label: "Test email sent", required: false, step: "review", ok: Boolean(campaign.lastTest?.at),
    detail: campaign.lastTest?.at ? `Last sent to ${campaign.lastTest.to}` : "Recommended: check it in a real inbox first",
  });
  const blocking = items.filter((i) => i.required && !i.ok);
  return { ready: blocking.length === 0, items, blocking, audienceCount, deliveryMode: live ? "live" : "sandbox", smtpConfigured: smtp, sender };
}

// ─── start ─────────────────────────────────────────────────────────────────────────────────

/**
 * Start sending a campaign: draft (or a scheduled one that is due) → sending.
 * Options: immediate (also start a scheduled campaign before its time: "Send now"),
 *          deadlineMs (stop enqueueing after this long; the rest is resumed by resumeStalledCampaigns).
 * Returns { ok: true, recipients, queued, done } or { ok: false, code, error, status }. Never throws.
 */
export async function startCampaign(campaignId, { immediate = false, deadlineMs = 0, by } = {}) {
  try {
    await dbConnect();
    const id = oid(campaignId);
    if (!id) return fail("invalid_id", "Invalid campaign id", 400);
    const campaign = await EmailCampaign.findById(id).lean();
    if (!campaign) return fail("not_found", "Campaign not found", 404);

    const now = new Date();
    if (campaign.status === "sending") {
      if (campaign.enqueue?.state === "running" && isStale(campaign.enqueue?.heartbeatAt)) return resumeEnqueue(id, { deadlineMs });
      return fail("already_started", "This campaign is already sending.", 409);
    }
    const startable = campaign.status === "draft"
      || (campaign.status === "scheduled" && (immediate || (campaign.scheduledAt && new Date(campaign.scheduledAt) <= now)));
    if (!startable) {
      return fail("not_startable", campaign.status === "scheduled"
        ? "This campaign is scheduled for later." : `A ${campaign.status} campaign cannot be sent.`, 409);
    }

    const settings = await getMarketingSettings();
    const readiness = await campaignReadiness(campaign, { settings });
    if (!readiness.ready) {
      const first = readiness.blocking[0];
      const code = { address: "no_address", smtp: "no_smtp", audience: "empty_audience" }[first.id] || `missing_${first.id}`;
      const message = {
        address: "Add your physical mailing address in Marketing settings before sending (required by anti-spam law).",
        smtp: "Live mode is on but no email server (SMTP) is configured. Configure SMTP or switch to sandbox mode.",
        audience: "The audience is empty: nobody would receive this campaign.",
      }[first.id] || `${first.label}: not yet. ${first.detail || ""}`.trim();
      return markStartFailure(campaign, code, message, { readiness, immediate });
    }

    const prepared = await prepareHtml(campaign, settings);
    if (!prepared.ok) return markStartFailure(campaign, prepared.code, prepared.error, { immediate });

    // The claim: only one caller can move it out of draft / due-scheduled.
    const claimFilter = { _id: id, status: campaign.status, updatedAt: campaign.updatedAt };
    if (campaign.status === "scheduled" && !immediate) claimFilter.scheduledAt = { $lte: now };
    const claimed = await EmailCampaign.findOneAndUpdate(
      claimFilter,
      {
        $set: {
          status: "sending", startedAt: now, error: "",
          "stats.recipients": readiness.audienceCount, "stats.queued": 0,
          enqueue: { state: "running", heartbeatAt: now, inserted: 0 },
          ...(by ? { updatedBy: by } : {}),
        },
        $unset: { sentAt: 1, cancelledAt: 1 },
      },
      { returnDocument: "after" }
    ).lean();
    if (!claimed) {
      const fresh = await EmailCampaign.findById(id).select("status").lean();
      return fail("already_started", fresh?.status === "sending" ? "This campaign is already sending." : "The campaign changed while starting; reload and try again.", 409);
    }

    return enqueueAudience(claimed, { html: prepared.html, text: prepared.text, settings, deadlineMs });
  } catch (err) {
    console.error("[campaigns] startCampaign failed:", err);
    return fail("error", err?.message || "Could not start the campaign", 500);
  }
}

function isStale(at) {
  return !at || Date.now() - new Date(at).getTime() > STALE_ENQUEUE_MS;
}

async function markStartFailure(campaign, code, error, { readiness, immediate } = {}) {
  // A scheduled campaign that cannot start on its tick must not silently retry every 20 s: mark it
  // failed so it shows up in the list with the reason. A draft (or "Send now") just gets the error.
  if (campaign.status === "scheduled" && !immediate) {
    await EmailCampaign.updateOne({ _id: campaign._id, status: "scheduled" }, { $set: { status: "failed", error } });
  }
  return fail(code, error, 400, readiness ? { readiness: readiness.items } : {});
}

async function prepareHtml(campaign, settings) {
  let rendered;
  try {
    rendered = await renderEmail({
      blocks: campaign.blocks || [], design: campaign.design || {},
      subject: campaign.subject, preheader: campaign.preheader, settings,
    });
  } catch (err) {
    console.error("[campaigns] render failed:", err);
    return fail("render_failed", `The email could not be rendered: ${err?.message || err}`, 400);
  }
  let html = rendered?.html || "";
  if (!html) return fail("render_failed", "The email rendered empty.", 400);
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) {
    return fail("too_large", `The email is ${Math.round(Buffer.byteLength(html, "utf8") / 1024)} KB; keep it under ${MAX_HTML_BYTES / 1024} KB (fewer or smaller blocks).`, 400);
  }
  return { ok: true, html, text: rendered?.text || "" };
}

async function enqueueAudience(campaign, { html, text, settings, deadlineMs = 0 }) {
  const campaignId = campaign._id;
  const filter = await campaignAudienceFilter(campaign.audience);
  const sender = resolveSender(campaign, settings);
  const deadline = deadlineMs > 0 ? Date.now() + deadlineMs : 0;
  let lastId = campaign.enqueue?.lastContactId || null;
  let inserted = 0;

  for (;;) {
    const query = lastId ? { $and: [filter, { _id: { $gt: lastId } }] } : filter;
    const contacts = await MarketingContact.find(query)
      .select("_id email firstName lastName phone status customerId tags")
      .sort({ _id: 1 }).limit(BATCH_SIZE).lean();
    if (!contacts.length) break;

    const already = new Set(
      (await EmailMessage.find({ campaignId, contactId: { $in: contacts.map((c) => c._id) } }).select("contactId").lean())
        .map((m) => String(m.contactId))
    );
    const now = new Date();
    const docs = [];
    for (const contact of contacts) {
      const to = normalizeEmail(contact.email);
      if (!to || already.has(String(contact._id))) continue;
      docs.push({
        kind: "campaign", campaignId, contactId: contact._id, to,
        subject: campaign.subject, preheader: campaign.preheader || undefined, html, text: text || undefined,
        fromName: sender.fromName, fromEmail: sender.fromEmail || undefined, replyTo: sender.replyTo || undefined,
        scheduledFor: now,
      });
    }
    let n = 0;
    if (docs.length) n = Number(await enqueueMessages(docs)) || 0;
    inserted += n;
    lastId = contacts[contacts.length - 1]._id;

    const still = await EmailCampaign.findOneAndUpdate(
      { _id: campaignId, status: "sending" },
      { $set: { "enqueue.lastContactId": lastId, "enqueue.heartbeatAt": new Date() }, $inc: { "enqueue.inserted": n } },
      { returnDocument: "after", projection: { _id: 1 } }
    ).lean();
    if (!still) {
      // Stopped while we were enqueueing: anything we just added must not go out.
      await EmailMessage.updateMany({ campaignId, status: "queued" }, { $set: { status: "skipped", skipReason: "cancelled" } });
      await refreshCampaignStats(campaignId);
      return { ok: true, stopped: true, queued: inserted, done: true };
    }
    if (contacts.length < BATCH_SIZE) break;
    if (deadline && Date.now() > deadline) {
      return { ok: true, queued: inserted, done: false, recipients: campaign.stats?.recipients || 0 };
    }
  }
  return finishEnqueue(campaignId, inserted);
}

async function finishEnqueue(campaignId, insertedNow) {
  const now = new Date();
  const [total, pending] = await Promise.all([
    EmailMessage.countDocuments({ campaignId }),
    EmailMessage.countDocuments({ campaignId, status: { $in: ["queued", "sending"] } }),
  ]);
  if (total === 0) {
    await EmailCampaign.updateOne(
      { _id: campaignId, status: "sending" },
      { $set: { status: "failed", error: "The audience was empty when sending started.", "enqueue.state": "done", "enqueue.finishedAt": now } }
    );
    return fail("empty_audience", "The audience was empty when sending started.", 400);
  }
  await EmailCampaign.updateOne(
    { _id: campaignId, status: { $in: ["sending", "sent"] } },
    { $set: { "stats.recipients": total, "stats.queued": total, "enqueue.state": "done", "enqueue.finishedAt": now } }
  );
  if (pending > 0) {
    // queue.js may have finalised the campaign during the moments before the first batch landed.
    await EmailCampaign.updateOne({ _id: campaignId, status: "sent" }, { $set: { status: "sending" }, $unset: { sentAt: 1 } });
  } else {
    await EmailCampaign.updateOne({ _id: campaignId, status: "sending" }, { $set: { status: "sent", sentAt: now } });
  }
  await refreshCampaignStats(campaignId);
  return { ok: true, recipients: total, queued: insertedNow, pending, done: true };
}

async function resumeEnqueue(id, { deadlineMs = 0 } = {}) {
  const stale = new Date(Date.now() - STALE_ENQUEUE_MS);
  const claimed = await EmailCampaign.findOneAndUpdate(
    { _id: id, status: "sending", "enqueue.state": "running", $or: [{ "enqueue.heartbeatAt": { $lt: stale } }, { "enqueue.heartbeatAt": null }] },
    { $set: { "enqueue.heartbeatAt": new Date() } },
    { returnDocument: "after" }
  ).lean();
  if (!claimed) return fail("already_started", "This campaign is already sending.", 409);
  const settings = await getMarketingSettings();
  const prepared = await prepareHtml(claimed, settings);
  if (!prepared.ok) {
    await EmailCampaign.updateOne({ _id: id }, { $set: { error: prepared.error } });
    return prepared;
  }
  return enqueueAudience(claimed, { html: prepared.html, text: prepared.text, settings, deadlineMs });
}

/** Resume campaigns whose enqueue was interrupted (crash, timeout). Safe to call every tick. */
export async function resumeStalledCampaigns({ limit = 3, deadlineMs = 20000 } = {}) {
  await dbConnect();
  const stale = new Date(Date.now() - STALE_ENQUEUE_MS);
  const rows = await EmailCampaign.find({
    status: "sending", "enqueue.state": "running",
    $or: [{ "enqueue.heartbeatAt": { $lt: stale } }, { "enqueue.heartbeatAt": null }],
  }).select("_id").limit(limit).lean();
  let resumed = 0;
  for (const r of rows) {
    const res = await resumeEnqueue(r._id, { deadlineMs });
    if (res.ok) resumed += 1;
  }
  return { resumed };
}

/** Start every scheduled campaign whose time has come (used by the tick). */
export async function startDueCampaigns({ limit = 5 } = {}) {
  await dbConnect();
  const due = await EmailCampaign.find({ status: "scheduled", scheduledAt: { $lte: new Date() } })
    .sort({ scheduledAt: 1 }).select("_id").limit(limit).lean();
  const results = [];
  for (const c of due) results.push({ id: String(c._id), ...(await startCampaign(c._id)) });
  return results;
}

// ─── stop / schedule / unschedule / duplicate ─────────────────────────────────────────────

/** Stop a sending campaign: remaining queued messages → skipped (cancelled), campaign → cancelled. */
export async function stopCampaign(campaignId, { by } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const now = new Date();
  const stopped = await EmailCampaign.findOneAndUpdate(
    { _id: id, status: { $in: ["sending", "paused"] } },
    { $set: { status: "cancelled", cancelledAt: now, "enqueue.state": "done", ...(by ? { updatedBy: by } : {}) } },
    { returnDocument: "after" }
  ).lean();
  if (!stopped) {
    const c = await EmailCampaign.findById(id).select("status").lean();
    if (!c) return fail("not_found", "Campaign not found", 404);
    if (c.status === "scheduled") return unscheduleCampaign(id, { by });
    return fail("not_stoppable", `A ${c.status} campaign cannot be stopped.`, 409);
  }
  const r = await EmailMessage.updateMany({ campaignId: id, status: "queued" }, { $set: { status: "skipped", skipReason: "cancelled" } });
  const stats = await refreshCampaignStats(id);
  return { ok: true, action: "stopped", skipped: r.modifiedCount || 0, stats };
}

export async function unscheduleCampaign(campaignId, { by } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const c = await EmailCampaign.findOneAndUpdate(
    { _id: id, status: "scheduled" },
    { $set: { status: "draft", ...(by ? { updatedBy: by } : {}) }, $unset: { scheduledAt: 1 } },
    { returnDocument: "after" }
  ).lean();
  if (!c) return fail("not_scheduled", "This campaign is not scheduled.", 409);
  return { ok: true, action: "unscheduled", campaign: c };
}

export async function scheduleCampaign(campaignId, when, { by } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const at = when instanceof Date ? when : new Date(when);
  if (!when || Number.isNaN(at.getTime())) return fail("invalid_date", "Pick a valid date and time.", 400);
  const lead = at.getTime() - Date.now();
  if (lead < MIN_SCHEDULE_LEAD_MS) return fail("too_soon", "Pick a time at least 1 minute in the future (or use Send now).", 400);
  if (lead > MAX_SCHEDULE_AHEAD_MS) return fail("too_far", "Campaigns can be scheduled up to one year ahead.", 400);

  const campaign = await EmailCampaign.findById(id).lean();
  if (!campaign) return fail("not_found", "Campaign not found", 404);
  if (!EDITABLE.includes(campaign.status)) return fail("not_schedulable", `A ${campaign.status} campaign cannot be scheduled.`, 409);
  const readiness = await campaignReadiness(campaign);
  if (!readiness.ready) {
    const first = readiness.blocking[0];
    return fail(`missing_${first.id}`, `Not ready to schedule: ${first.label.toLowerCase()}. ${first.detail || ""}`.trim(), 400, { readiness: readiness.items });
  }
  const updated = await EmailCampaign.findOneAndUpdate(
    { _id: id, status: { $in: EDITABLE } },
    { $set: { status: "scheduled", scheduledAt: at, error: "", "stats.recipients": readiness.audienceCount, ...(by ? { updatedBy: by } : {}) } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) return fail("conflict", "The campaign changed meanwhile; reload and try again.", 409);
  return { ok: true, campaign: updated, recipients: readiness.audienceCount };
}

export async function duplicateCampaign(campaignId, { by } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const src = await EmailCampaign.findById(id).lean();
  if (!src) return fail("not_found", "Campaign not found", 404);
  const copy = await EmailCampaign.create({
    name: `${src.name} (copy)`.slice(0, 200),
    subject: src.subject, preheader: src.preheader,
    fromName: src.fromName, fromEmail: src.fromEmail, replyTo: src.replyTo,
    blocks: src.blocks || [], design: src.design || {}, templateId: src.templateId,
    audience: src.audience || {}, utm: { ...(src.utm || {}), campaign: "" },
    status: "draft", createdBy: by || src.createdBy,
  });
  return { ok: true, campaign: copy.toObject() };
}

// ─── preview & test send ─────────────────────────────────────────────────────────────────

const SAMPLE_CONTACT = Object.freeze({ firstName: "Alex", lastName: "Sample", email: "alex.sample@example.com" });

async function renderBase(campaign, settings, { baseUrl } = {}) {
  return renderEmail({
    blocks: campaign.blocks || [], design: campaign.design || {},
    subject: campaign.subject, preheader: campaign.preheader, settings,
    ...(baseUrl ? { baseUrl } : {}),
  });
}

/** The campaign rendered for one person, for on-screen previews: personalised, not tracked, and its
 * unsubscribe / preferences links are inert ("#"). `baseUrl` (previews only) points images and
 * links at the origin the admin is browsing, so the preview loads on any host. */
export async function renderCampaignFor(campaign, { contact, settings, baseUrl } = {}) {
  settings = settings || (await getMarketingSettings());
  const rendered = await renderBase(campaign, settings, { baseUrl });
  const c = contact || SAMPLE_CONTACT;
  const html = personalize(rendered?.html || "", { contact: c, message: null, settings });
  return {
    html, text: rendered?.text || "", contact: c,
    subject: mergeText(campaign.subject, c, settings) || campaign.subject || "(no subject)",
  };
}

/** Send the campaign as a test to up to 5 typed addresses (simulated unless live + SMTP). */
export async function sendCampaignTest(campaignId, to, { by } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const emails = [...new Set((Array.isArray(to) ? to : String(to || "").split(/[\s,;]+/))
    .map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return fail("no_recipient", "Enter an email address for the test.", 400);
  if (emails.length > 5) return fail("too_many", "Send a test to at most 5 addresses at once.", 400);
  const invalid = emails.find((e) => !EMAIL_RE.test(e));
  if (invalid) return fail("invalid_email", `"${invalid}" is not a valid email address.`, 400);

  const campaign = await EmailCampaign.findById(id).lean();
  if (!campaign) return fail("not_found", "Campaign not found", 404);
  const settings = await getMarketingSettings();
  const sender = resolveSender(campaign, settings);
  // Render once; mailer.deliver personalises per address (matching contact when there is one) and
  // sendTestEmail adds the "[Test]" prefix.
  let rendered;
  try {
    rendered = await renderBase(campaign, settings);
  } catch (err) {
    return fail("render_failed", `The email could not be rendered: ${err?.message || err}`, 400);
  }
  const subject = String(campaign.subject || "").trim() || `${campaign.name} (no subject yet)`;
  const results = [];
  for (const email of emails) {
    try {
      const res = await sendTestEmail({
        to: email, subject, html: rendered.html, text: rendered.text, preheader: campaign.preheader,
        fromName: sender.fromName, fromEmail: sender.fromEmail, replyTo: sender.replyTo,
        campaignId: id, staffId: by,
      });
      results.push({ to: email, ok: res?.ok !== false, status: res?.status, sandbox: res?.sandbox, error: res?.error || res?.skipReason });
    } catch (err) {
      results.push({ to: email, ok: false, error: err?.message || "Could not send" });
    }
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length === results.length) return fail("send_failed", failed[0]?.error || "The test email could not be sent.", 502, { results });
  await EmailCampaign.updateOne({ _id: id }, { $set: { lastTest: { to: emails.join(", "), at: new Date() } } });
  const simulated = settings.deliveryMode !== "live" || !isSmtpConfigured();
  return { ok: true, results, simulated };
}

// ─── stats & report ───────────────────────────────────────────────────────────────────────

// A message is a bounce when mailer.js stamped bouncedAt, or it failed with a 5xx / bounce error.
const BOUNCE_ERROR_RE = "(^|\\b)(5\\d\\d|bounce|bounced|mailbox unavailable|user unknown|no such user|does not exist|invalid recipient)";

function totalsGroup() {
  const has = (f) => ({ $cond: [{ $ifNull: [f, false] }, 1, 0] });
  const is = (s) => ({ $cond: [{ $eq: ["$status", s] }, 1, 0] });
  return {
    _id: null,
    total: { $sum: 1 },
    queued: { $sum: is("queued") },
    sending: { $sum: is("sending") },
    sent: { $sum: is("sent") },
    failed: { $sum: is("failed") },
    skipped: { $sum: is("skipped") },
    uniqueOpens: { $sum: has("$openedAt") },
    opens: { $sum: { $ifNull: ["$openCount", 0] } },
    uniqueClicks: { $sum: has("$clickedAt") },
    clicks: { $sum: { $ifNull: ["$clickCount", 0] } },
    unsubscribes: { $sum: has("$unsubscribedAt") },
    bounces: {
      $sum: {
        $cond: [
          {
            $or: [
              { $ifNull: ["$bouncedAt", false] },
              { $and: [{ $eq: ["$status", "failed"] }, { $regexMatch: { input: { $ifNull: ["$error", ""] }, regex: BOUNCE_ERROR_RE, options: "i" } }] },
            ],
          },
          1, 0,
        ],
      },
    },
  };
}

export function deriveRates(t) {
  const delivered = t.sent || 0;
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 100 : 0);
  return {
    delivered,
    openRate: pct(t.uniqueOpens, delivered),
    clickRate: pct(t.uniqueClicks, delivered),
    ctor: pct(t.uniqueClicks, t.uniqueOpens),
    unsubscribeRate: pct(t.unsubscribes, delivered),
    bounceRate: pct(t.bounces, delivered + (t.bounces || 0)),
  };
}

const EMPTY_TOTALS = { total: 0, queued: 0, sending: 0, sent: 0, failed: 0, skipped: 0, uniqueOpens: 0, opens: 0, uniqueClicks: 0, clicks: 0, unsubscribes: 0, bounces: 0 };

/** Message aggregates for many campaigns at once (the list view). → Map(id → totals+rates) */
export async function statsForCampaigns(ids) {
  await dbConnect();
  const list = ids.map(oid).filter(Boolean);
  if (!list.length) return new Map();
  const group = { ...totalsGroup(), _id: "$campaignId" };
  const rows = await EmailMessage.aggregate([{ $match: { campaignId: { $in: list } } }, { $group: group }]);
  return new Map(rows.map((r) => [String(r._id), { ...EMPTY_TOTALS, ...r, _id: undefined, ...deriveRates(r) }]));
}

/** Recompute the cached campaign.stats from its messages (and finish a drained sending campaign). */
export async function refreshCampaignStats(campaignId) {
  const id = oid(campaignId);
  const [row] = await EmailMessage.aggregate([{ $match: { campaignId: id } }, { $group: totalsGroup() }]);
  const t = { ...EMPTY_TOTALS, ...(row || {}) };
  await EmailCampaign.updateOne({ _id: id }, {
    $set: {
      "stats.recipients": t.total, "stats.queued": t.total, "stats.sent": t.sent, "stats.failed": t.failed,
      "stats.skipped": t.skipped, "stats.opens": t.opens, "stats.uniqueOpens": t.uniqueOpens, "stats.clicks": t.clicks,
      "stats.uniqueClicks": t.uniqueClicks, "stats.unsubscribes": t.unsubscribes, "stats.bounces": t.bounces,
    },
  });
  return { ...t, _id: undefined, ...deriveRates(t) };
}

function validTimeZone(tz) {
  if (!tz) return "UTC";
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return "UTC"; }
}

function dayKey(date, tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export const RECIPIENT_FILTERS = {
  all: {},
  delivered: { status: "sent" },
  opened: { openedAt: { $ne: null } },
  not_opened: { status: "sent", openedAt: null },
  clicked: { clickedAt: { $ne: null } },
  unsubscribed: { unsubscribedAt: { $ne: null } },
  failed: { status: "failed" },
  skipped: { status: "skipped" },
  queued: { status: { $in: ["queued", "sending"] } },
};

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function recipientsQuery(campaignId, { filter = "all", q = "" } = {}) {
  const match = { campaignId: oid(campaignId), ...(RECIPIENT_FILTERS[filter] || {}) };
  const term = String(q || "").trim().toLowerCase().slice(0, 100);
  if (term) match.to = { $regex: escapeRegex(term) };
  return match;
}

export async function campaignRecipients(campaignId, { filter = "all", q = "", page = 1, pageSize = 25 } = {}) {
  await dbConnect();
  const match = recipientsQuery(campaignId, { filter, q });
  const size = Math.min(100, Math.max(5, Number(pageSize) || 25));
  const p = Math.max(1, Number(page) || 1);
  const [rows, total] = await Promise.all([
    EmailMessage.find(match)
      .select("to contactId status skipReason error sentAt openedAt openCount clickedAt clickCount unsubscribedAt createdAt")
      .sort({ _id: 1 }).skip((p - 1) * size).limit(size).lean(),
    EmailMessage.countDocuments(match),
  ]);
  const contacts = await MarketingContact.find({ _id: { $in: rows.map((r) => r.contactId).filter(Boolean) } })
    .select("firstName lastName status").lean();
  const byId = new Map(contacts.map((c) => [String(c._id), c]));
  return {
    page: p, pageSize: size, total,
    rows: rows.map((r) => {
      const c = byId.get(String(r.contactId));
      return {
        _id: String(r._id), to: r.to, contactId: r.contactId ? String(r.contactId) : null,
        name: c ? [c.firstName, c.lastName].filter(Boolean).join(" ") : "", contactStatus: c?.status || null,
        status: r.status, skipReason: r.skipReason || "", error: r.error || "",
        sentAt: r.sentAt || null, openedAt: r.openedAt || null, openCount: r.openCount || 0,
        clickedAt: r.clickedAt || null, clickCount: r.clickCount || 0, unsubscribedAt: r.unsubscribedAt || null,
      };
    }),
  };
}

function stripUtm(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch { return url; }
}

/** Everything the report page shows. */
export async function campaignReport(campaignId, { tz, recipients = {} } = {}) {
  await dbConnect();
  const id = oid(campaignId);
  if (!id) return fail("invalid_id", "Invalid campaign id", 400);
  const campaign = await EmailCampaign.findById(id).lean();
  if (!campaign) return fail("not_found", "Campaign not found", 404);
  const zone = validTimeZone(tz);

  const totals = ["draft", "scheduled"].includes(campaign.status) ? { ...EMPTY_TOTALS } : await refreshCampaignStats(id);
  const rates = deriveRates(totals);

  // Timeline: first-open and first-click times, hourly for the first 72 h, daily for the whole run.
  const startedAt = campaign.startedAt ? new Date(campaign.startedAt) : null;
  let timeline = { hourly: [], daily: [], granularity: "hourly" };
  if (startedAt) {
    const hourStart = new Date(Math.floor(startedAt.getTime() / 3600000) * 3600000);
    const now = Date.now();
    const hours = Math.max(1, Math.min(72, Math.ceil((now - hourStart.getTime()) / 3600000)));
    const hourIndex = (f) => ({ $floor: { $divide: [{ $subtract: [f, hourStart] }, 3600000] } });
    const dayOf = (f) => ({ $dateToString: { format: "%Y-%m-%d", date: f, timezone: zone } });
    const hourEnd = new Date(hourStart.getTime() + 72 * 3600000);
    const [facet] = await EmailMessage.aggregate([
      { $match: { campaignId: id, $or: [{ openedAt: { $ne: null } }, { clickedAt: { $ne: null } }] } },
      {
        $facet: {
          oh: [{ $match: { openedAt: { $gte: hourStart, $lt: hourEnd } } }, { $group: { _id: hourIndex("$openedAt"), n: { $sum: 1 } } }],
          ch: [{ $match: { clickedAt: { $gte: hourStart, $lt: hourEnd } } }, { $group: { _id: hourIndex("$clickedAt"), n: { $sum: 1 } } }],
          od: [{ $match: { openedAt: { $ne: null } } }, { $group: { _id: dayOf("$openedAt"), n: { $sum: 1 } } }],
          cd: [{ $match: { clickedAt: { $ne: null } } }, { $group: { _id: dayOf("$clickedAt"), n: { $sum: 1 } } }],
        },
      },
    ]);
    const toMap = (arr) => new Map((arr || []).map((r) => [String(r._id), r.n]));
    const oh = toMap(facet?.oh), ch = toMap(facet?.ch), od = toMap(facet?.od), cd = toMap(facet?.cd);
    for (let i = 0; i < hours; i += 1) {
      timeline.hourly.push({ t: new Date(hourStart.getTime() + i * 3600000).toISOString(), opens: oh.get(String(i)) || 0, clicks: ch.get(String(i)) || 0 });
    }
    const seen = new Set();
    const lastDay = dayKey(new Date(now), zone);
    // 12-hour steps never skip a calendar day across DST changes; `seen` drops the repeats.
    for (let t = startedAt.getTime(); seen.size < 400; t += 43200000) {
      const k = dayKey(new Date(t), zone);
      if (!seen.has(k)) {
        seen.add(k);
        timeline.daily.push({ t: k, opens: od.get(k) || 0, clicks: cd.get(k) || 0 });
      }
      if (k >= lastDay) break;
    }
    timeline.granularity = now - startedAt.getTime() <= 72 * 3600000 ? "hourly" : "daily";
  }

  // Link performance (clicks[].url), grouped by the URL without its utm_* parameters.
  const linkRows = await EmailMessage.aggregate([
    { $match: { campaignId: id, "clicks.0": { $exists: true } } },
    { $unwind: "$clicks" },
    { $group: { _id: "$clicks.url", clicks: { $sum: 1 }, people: { $addToSet: "$_id" } } },
  ]);
  const links = new Map();
  for (const r of linkRows) {
    const url = stripUtm(String(r._id || ""));
    const cur = links.get(url) || { url, clicks: 0, people: new Set() };
    cur.clicks += r.clicks;
    for (const p of r.people) cur.people.add(String(p));
    links.set(url, cur);
  }
  const linkTable = [...links.values()]
    .map((l) => ({ url: l.url, clicks: l.clicks, uniqueClicks: l.people.size, share: totals.clicks ? Math.round((l.clicks / totals.clicks) * 1000) / 10 : 0 }))
    .sort((a, b) => b.clicks - a.clicks).slice(0, 50);

  const domains = await EmailMessage.aggregate([
    { $match: { campaignId: id } },
    {
      $group: {
        _id: { $arrayElemAt: [{ $split: ["$to", "@"] }, 1] },
        recipients: { $sum: 1 },
        delivered: { $sum: { $cond: [{ $eq: ["$status", "sent"] }, 1, 0] } },
        opened: { $sum: { $cond: [{ $ifNull: ["$openedAt", false] }, 1, 0] } },
        clicked: { $sum: { $cond: [{ $ifNull: ["$clickedAt", false] }, 1, 0] } },
      },
    },
    { $sort: { recipients: -1 } },
    { $limit: 8 },
  ]);

  const recipientPage = await campaignRecipients(id, recipients);
  const filterCounts = {
    all: totals.total, delivered: totals.sent, opened: totals.uniqueOpens, clicked: totals.uniqueClicks,
    unsubscribed: totals.unsubscribes, failed: totals.failed, skipped: totals.skipped, queued: totals.queued + totals.sending,
  };

  return {
    ok: true,
    campaign: publicCampaign(campaign),
    totals, rates,
    progress: {
      total: totals.total, done: totals.sent + totals.failed + totals.skipped, queued: totals.queued, sending: totals.sending,
      enqueueing: campaign.status === "sending" && campaign.enqueue?.state === "running",
      percent: totals.total ? Math.round(((totals.sent + totals.failed + totals.skipped) / totals.total) * 1000) / 10 : 0,
    },
    timeline, links: linkTable,
    domains: domains.map((d) => ({ domain: d._id || "(none)", recipients: d.recipients, delivered: d.delivered, opened: d.opened, clicked: d.clicked })),
    recipients: recipientPage, filterCounts, timeZone: zone,
  };
}

// ─── input sanitising for the API ─────────────────────────────────────────────────────────

const AUDIENCE_KEYS = ["categories", "lists", "segments", "tags", "excludeLists", "excludeSegments", "excludeTags"];
const ID_KEYS = new Set(["lists", "segments", "excludeLists", "excludeSegments"]);

function cleanStr(v, max) {
  return String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

/** Validate and normalise an editable campaign patch. → { patch, errors } */
export function sanitizeCampaignPatch(body = {}) {
  const patch = {};
  const errors = {};
  if (body.name !== undefined) {
    patch.name = cleanStr(body.name, 200);
    if (!patch.name) errors.name = "Give the campaign a name.";
  }
  for (const [k, max] of [["subject", 300], ["preheader", 300], ["fromName", 120]]) {
    if (body[k] !== undefined) patch[k] = cleanStr(body[k], max);
  }
  for (const k of ["fromEmail", "replyTo"]) {
    if (body[k] !== undefined) {
      patch[k] = cleanStr(body[k], 200).toLowerCase();
      if (patch[k] && !EMAIL_RE.test(patch[k])) errors[k] = "Enter a valid email address.";
    }
  }
  if (body.blocks !== undefined) {
    if (!Array.isArray(body.blocks)) errors.blocks = "blocks must be an array";
    else if (JSON.stringify(body.blocks).length > 400000) errors.blocks = "The email content is too large.";
    else patch.blocks = body.blocks;
  }
  if (body.design !== undefined) {
    if (body.design && typeof body.design === "object" && !Array.isArray(body.design)) patch.design = body.design;
    else errors.design = "design must be an object";
  }
  if (body.templateId !== undefined) {
    if (body.templateId === null || body.templateId === "") patch.templateId = null;
    else if (mongoose.isValidObjectId(body.templateId)) patch.templateId = body.templateId;
    else errors.templateId = "Invalid template id";
  }
  if (body.audience !== undefined) {
    const a = body.audience && typeof body.audience === "object" ? body.audience : {};
    const out = {};
    for (const k of AUDIENCE_KEYS) {
      const arr = Array.isArray(a[k]) ? a[k] : [];
      if (ID_KEYS.has(k)) {
        if (arr.some((x) => !mongoose.isValidObjectId(x))) errors[`audience.${k}`] = "Invalid list or segment id";
        out[k] = [...new Set(arr.filter((x) => mongoose.isValidObjectId(x)).map(String))].slice(0, 100);
      } else {
        out[k] = [...new Set(arr.map((x) => cleanStr(x, 80)).filter(Boolean))].slice(0, 100);
      }
    }
    const unknown = out.categories.filter((c) => !SOURCE_TYPES.includes(c));
    if (unknown.length) errors["audience.categories"] = `Unknown category: ${unknown.join(", ")}`;
    out.everyone = a.everyone === true;
    out.consentMode = a.consentMode === "all_eligible" ? "all_eligible" : "opted_in";
    patch.audience = out;
  }
  if (body.utm !== undefined) {
    const u = body.utm && typeof body.utm === "object" ? body.utm : {};
    patch.utm = {
      enabled: u.enabled !== false,
      source: cleanStr(u.source, 100), medium: cleanStr(u.medium, 100), campaign: cleanStr(u.campaign, 150),
    };
  }
  return { patch, errors };
}

/** The campaign as returned to the admin UI. */
export function publicCampaign(c) {
  if (!c) return null;
  const { __v, ...rest } = c;
  void __v;
  return JSON.parse(JSON.stringify(rest));
}

/** Draft / scheduled, or failed before any message was created (pass hasMessages when known). */
export function isEditable(campaign, { hasMessages } = {}) {
  if (EDITABLE.includes(campaign?.status)) return true;
  if (campaign?.status !== "failed") return false;
  return hasMessages === undefined ? !(campaign?.stats?.recipients > 0 && campaign?.startedAt) : !hasMessages;
}

export { EDITABLE as EDITABLE_STATUSES };
