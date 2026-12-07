import crypto from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import { isSmtpConfigured, sendMarketingTransport, getFromAddress } from "@/lib/email";
import EmailMessage, { MAX_HTML_BYTES, truncateBytes } from "@/models/EmailMessage";
import MarketingContact from "@/models/MarketingContact";
import { getMarketingSettings } from "./settings";
import { personalize, injectTracking, htmlToText, escapeHtmlValue } from "./merge";
import { unsubscribeUrl, preferencesUrl, isValidTokenShape } from "./tokens";
import { markBounced, incCampaignStats, logActivity, logActivities, normalizeEmail, isSuppressed, maskEmail } from "./contacts";
import { emitMarketingEvent } from "./events";

// Delivery of one EmailMessage (sandbox / live SMTP), test and direct sends, and the open / click
// recording used by the public tracking routes.

/** Kinds that are marketing email: consent re-checked right before sending, footer + headers. */
export const MARKETING_KINDS = ["campaign", "automation"];
/** Kinds whose stats roll up into the contact and that carry the compliance footer. */
// Cart reminders are sent to people who are often not contacts yet: suppression is still checked
// (an unsubscribed / bounced address never gets one) and the contact's stats still roll up.
const AUDIENCE_KINDS = ["campaign", "automation", "direct", "cart_reminder"];
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [2 * 60_000, 10 * 60_000, 30 * 60_000];

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function oid(v) {
  const s = v && v._id ? String(v._id) : v ? String(v) : "";
  return /^[a-f0-9]{24}$/i.test(s) ? new mongoose.Types.ObjectId(s) : null;
}

/** example.com/.net/.org, *.test, *.invalid, *.example, localhost (RFC 2606 / 6761). */
export function isReservedDomain(email) {
  const domain = String(email || "").split("@").pop().toLowerCase().trim();
  if (!domain) return true;
  if (["example.com", "example.net", "example.org", "localhost"].includes(domain)) return true;
  if (/\.(example\.com|example\.net|example\.org)$/.test(domain)) return true;
  return /\.(test|invalid|example|localhost)$/.test(domain);
}

/** Splits a provider error into bounce (hard, recipient), permanent or transient. */
export function classifySmtpError(err) {
  const code = Number(err?.responseCode) || 0;
  const text = `${err?.response || ""} ${err?.message || ""}`;
  if (code >= 500 && code < 600) {
    const recipient = err?.command === "RCPT TO" || /\b5\.1\.\d\b|user unknown|no such user|mailbox (unavailable|not found|does not exist)|does not exist|recipient (address )?rejected|invalid recipient/i.test(text);
    return recipient ? "bounce" : "permanent";
  }
  if (err?.code === "EENVELOPE" && /recipient/i.test(text)) return "permanent";
  return "transient";
}

async function incAutomationStats(automationId, inc) {
  const id = oid(automationId);
  if (!id) return;
  try {
    const $inc = {};
    for (const [k, v] of Object.entries(inc)) if (v) $inc[`stats.${k}`] = v;
    if (Object.keys($inc).length) await mongoose.connection.collection("emailautomations").updateOne({ _id: id }, { $inc });
  } catch (err) {
    console.error("[marketing] automation stats update failed:", err?.message || err);
  }
}

function fromAddress(msg, settings) {
  const name = (msg.fromName || settings.fromName || "PAIRO Lifestyle").replace(/["<>\r\n]/g, "").trim();
  const email = normalizeEmail(msg.fromEmail || settings.fromEmail || "");
  if (email) return { header: `"${name}" <${email}>`, name, email };
  const fallback = getFromAddress(name);
  const m = fallback.match(/<([^>]+)>/);
  return { header: fallback, name, email: m ? m[1] : fallback };
}

function hasUnsubscribeLink(html, token) {
  return html.includes(unsubscribeUrl(token)) || html.includes(escapeHtmlValue(unsubscribeUrl(token)));
}

/**
 * Appends the mandatory footer (physical address, unsubscribe, preferences) when the HTML does not
 * already contain this message's unsubscribe link (render.js normally adds it; this is the
 * safety net for hand-written HTML).
 */
function ensureFooter(html, { token, settings, withUnsubscribe }) {
  if (!withUnsubscribe || hasUnsubscribeLink(html, token)) return html;
  const addr = escapeHtmlValue(settings.physicalAddress || "");
  const store = escapeHtmlValue(settings.fromName || "PAIRO Lifestyle");
  const footer = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;"><tr><td align="center" style="padding:20px 16px;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#626b77;">`
    + `${store}${addr ? ` &middot; ${addr}` : ""}<br/>`
    + `<a href="${escapeHtmlValue(unsubscribeUrl(token))}" style="color:#626b77;text-decoration:underline;">Unsubscribe</a> &middot; `
    + `<a href="${escapeHtmlValue(preferencesUrl(token))}" style="color:#626b77;text-decoration:underline;">Email preferences</a>`
    + `</td></tr></table>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${footer}</body>`) : html + footer;
}

async function loadCampaign(campaignId) {
  const id = oid(campaignId);
  if (!id) return null;
  return mongoose.connection.collection("emailcampaigns").findOne(
    { _id: id },
    { projection: { status: 1, utm: 1, name: 1, fromName: 1, fromEmail: 1, replyTo: 1 } }
  );
}

function utmFor(msg, campaign, settings) {
  const base = { source: settings.defaultUtm?.source || "email", medium: settings.defaultUtm?.medium || "email" };
  if (msg.kind === "campaign" && campaign) {
    if (campaign.utm && campaign.utm.enabled === false) return null;
    const slug = String(campaign.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
    return {
      source: campaign.utm?.source || base.source,
      medium: campaign.utm?.medium || base.medium,
      campaign: campaign.utm?.campaign || slug || undefined,
    };
  }
  if (msg.kind === "automation") return { ...base, campaign: "automation" };
  if (msg.kind === "cart_reminder") return { ...base, campaign: "cart-reminder" };
  return null;
}

/**
 * Delivers one message: re-checks consent and campaign state, personalises, adds the footer and
 * tracking, then sends through SMTP (live / test with SMTP) or simulates (sandbox), and records the
 * outcome on the message, the contact, the campaign and the timeline.
 *
 * Safe to call on a message in "queued" (it is claimed first) or on one the queue claimed
 * ("sending" with its lockId). A message that is already final, or held by another worker, is
 * left alone, so a message is never sent twice.
 *
 * @param {object} messageDoc  { _id, lockId? }
 * @param {{ settings?: object }} [opts]
 * @returns {Promise<{ status: string, skipReason?: string, error?: string, sandbox?: boolean }>}
 *   status: sent | failed | skipped | retry | blocked | busy | missing | already
 */
export async function deliver(messageDoc, { settings: givenSettings } = {}) {
  await dbConnect();
  const id = oid(messageDoc?._id || messageDoc);
  if (!id) return { status: "missing" };
  const settings = givenSettings || (await getMarketingSettings());

  let msg = await EmailMessage.findById(id).lean();
  if (!msg) return { status: "missing" };
  if (["sent", "failed", "skipped"].includes(msg.status)) return { status: "already" };

  let lockId = messageDoc?.lockId;
  if (msg.status === "queued") {
    lockId = crypto.randomUUID();
    msg = await EmailMessage.findOneAndUpdate(
      { _id: id, status: "queued" },
      { $set: { status: "sending", lockedAt: new Date(), lockId }, $inc: { attempts: 1 } },
      { returnDocument: "after" }
    ).lean();
    if (!msg) return { status: "busy" };
  } else if (!lockId || msg.lockId !== lockId) {
    return { status: "busy" };
  }
  const guard = { _id: id, status: "sending", lockId };
  const finish = async (set, unset = {}) => {
    const r = await EmailMessage.updateOne(guard, { $set: set, $unset: { lockedAt: 1, lockId: 1, ...unset } });
    return r.modifiedCount === 1;
  };
  const skip = async (reason) => {
    if (await finish({ status: "skipped", skipReason: reason })) {
      if (msg.campaignId) await incCampaignStats(msg.campaignId, { skipped: 1 });
    }
    return { status: "skipped", skipReason: reason };
  };
  const release = async (delayMs, error) => {
    // Back to the queue without counting an attempt (the message was not tried).
    await EmailMessage.updateOne(guard, {
      $set: { status: "queued", scheduledFor: new Date(Date.now() + delayMs), ...(error ? { error } : {}) },
      $unset: { lockedAt: 1, lockId: 1 },
      $inc: { attempts: -1 },
    });
  };
  const fail = async (error, extra = {}) => {
    if (await finish({ status: "failed", error: String(error).slice(0, 2000), ...extra })) {
      if (msg.campaignId) await incCampaignStats(msg.campaignId, { failed: 1 });
      if (msg.contactId && AUDIENCE_KINDS.includes(msg.kind)) {
        await logActivity(msg.contactId, "email_failed", { messageId: String(msg._id), campaignId: msg.campaignId ? String(msg.campaignId) : undefined, error: String(error).slice(0, 300) });
      }
    }
    return { status: "failed", error: String(error) };
  };

  try {
    const isMarketing = MARKETING_KINDS.includes(msg.kind);
    const isAudience = AUDIENCE_KINDS.includes(msg.kind);

    // 1. Campaign state (a stopped campaign never sends its remaining messages).
    let campaign = null;
    if (msg.campaignId) {
      campaign = await loadCampaign(msg.campaignId);
      if (!campaign) return await skip("campaign_missing");
      if (campaign.status === "cancelled") return await skip("cancelled");
      if (campaign.status === "failed") return await skip("campaign_failed");
      if (campaign.status === "paused" || campaign.status === "draft") {
        await release(5 * 60_000);
        return { status: "blocked", error: `campaign is ${campaign.status}` };
      }
    }

    // 2. Consent, re-checked right before sending.
    let contact = null;
    if (msg.contactId) contact = await MarketingContact.findById(msg.contactId).lean();
    if (!contact && !isMarketing) contact = await MarketingContact.findOne({ email: msg.to }).lean();
    if (isMarketing && !contact) return await skip("contact_missing");
    if (contact && contact.unsubscribeReason === "erased" && isAudience) return await skip("contact_deleted");
    if (contact && isAudience && isSuppressed(contact.status)) return await skip(contact.status);

    // 3. Delivery route.
    const useSmtp = msg.kind === "test" || msg.kind === "transactional" ? isSmtpConfigured() : settings.deliveryMode === "live";
    if (useSmtp && !isSmtpConfigured()) {
      await release(10 * 60_000, "Live sending is on but SMTP is not configured");
      return { status: "blocked", error: "Live sending is on but SMTP is not configured" };
    }
    if (useSmtp && isReservedDomain(msg.to)) return await skip("reserved_domain");
    const withFooter = isMarketing || (msg.kind === "direct" && Boolean(contact));
    if (withFooter && !String(settings.physicalAddress || "").trim()) {
      await release(10 * 60_000, "Add the physical mailing address in Marketing settings before sending marketing email");
      return { status: "blocked", error: "physical_address_missing" };
    }
    if (msg.htmlTruncated) return await fail(`Email HTML is larger than ${Math.round(MAX_HTML_BYTES / 1024)} KB; not sent`);
    if (!msg.html || typeof msg.html !== "string") return await fail("Email has no HTML content");

    // 4. Build the final email.
    const mergeCtx = { contact: contact || { email: msg.to }, message: msg, settings };
    const subject = String(personalize(msg.subject || "", { ...mergeCtx, escape: false }) || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300) || "(no subject)";
    let html = personalize(msg.html, mergeCtx);
    html = ensureFooter(html, { token: msg.token, settings, withUnsubscribe: withFooter });
    const text = msg.text ? personalize(msg.text, { ...mergeCtx, escape: false }) : htmlToText(html);
    html = injectTracking(html, msg.token, { utm: utmFor(msg, campaign, settings) });
    if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) return await fail(`Email HTML is larger than ${Math.round(MAX_HTML_BYTES / 1024)} KB; not sent`);

    const from = fromAddress({ fromName: msg.fromName || campaign?.fromName, fromEmail: msg.fromEmail || campaign?.fromEmail }, settings);
    const replyTo = normalizeEmail(msg.replyTo || campaign?.replyTo || settings.replyTo || "") || undefined;
    const headers = { "X-Entity-Ref-ID": String(msg._id) };
    // A cart reminder's own HTML must carry its unsubscribe link ({{unsubscribe_link}}); without it
    // it is never sent (src/lib/cartReminders/render.js refuses it first; this is the safety net).
    if (msg.kind === "cart_reminder" && !hasUnsubscribeLink(html, msg.token)) return await fail("The email has no unsubscribe link ({{unsubscribe_link}}); not sent");
    if (withFooter || msg.kind === "test" || msg.kind === "cart_reminder") {
      headers["List-Unsubscribe"] = `<${unsubscribeUrl(msg.token)}>`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }

    // 5. Send or simulate.
    let providerMessageId;
    if (useSmtp) {
      const marked = await EmailMessage.updateOne(guard, { $set: { sendStartedAt: new Date() } });
      if (marked.modifiedCount !== 1) return { status: "busy" };
      try {
        const info = await sendMarketingTransport({ from: from.header, to: msg.to, subject, html, text, replyTo, headers });
        providerMessageId = info?.messageId;
      } catch (err) {
        const kind = classifySmtpError(err);
        const error = String(err?.response || err?.message || err).slice(0, 2000);
        if (kind === "bounce") {
          const r = await fail(error);
          // Suppresses the address, stamps message.bouncedAt and counts the campaign bounce (once).
          await markBounced(msg.to, error, { messageId: msg._id });
          return r;
        }
        if (kind === "transient" && (msg.attempts || 1) < MAX_ATTEMPTS) {
          await EmailMessage.updateOne(guard, {
            $set: { status: "queued", error, scheduledFor: new Date(Date.now() + RETRY_DELAYS_MS[Math.min((msg.attempts || 1) - 1, RETRY_DELAYS_MS.length - 1)]) },
            $unset: { lockedAt: 1, lockId: 1, sendStartedAt: 1 },
          });
          return { status: "retry", error };
        }
        return await fail(error);
      }
    }

    const now = new Date();
    const done = await finish(
      {
        status: "sent", sentAt: now, sandbox: !useSmtp, subject, html: truncateBytes(html, MAX_HTML_BYTES), text: truncateBytes(text, 100 * 1024),
        fromName: from.name, fromEmail: from.email, ...(replyTo ? { replyTo } : {}),
        ...(providerMessageId ? { providerMessageId: String(providerMessageId).slice(0, 500) } : {}),
      },
      { error: 1, skipReason: 1 }
    );
    if (!done) return { status: "busy" };

    // 6. Roll-ups.
    if (contact && isAudience) {
      await MarketingContact.updateOne({ _id: contact._id }, { $inc: { "stats.emailsSent": 1 }, $max: { "stats.lastEmailedAt": now } });
      await logActivity(contact._id, "email_sent", {
        messageId: String(msg._id), kind: msg.kind, subject,
        campaignId: msg.campaignId ? String(msg.campaignId) : undefined,
        automationId: msg.automationId ? String(msg.automationId) : undefined,
        sandbox: !useSmtp || undefined,
      });
    }
    if (msg.campaignId) await incCampaignStats(msg.campaignId, { sent: 1 });
    if (msg.automationId) await incAutomationStats(msg.automationId, { emailsSent: 1 });
    return { status: "sent", sandbox: !useSmtp };
  } catch (err) {
    console.error(`[marketing] deliver ${String(id)} failed:`, err?.message || err);
    const error = String(err?.message || err).slice(0, 2000);
    // Not handed to SMTP (or SMTP threw synchronously): a retry cannot duplicate it.
    const current = await EmailMessage.findOne(guard).select("sendStartedAt attempts").lean();
    if (current && !current.sendStartedAt && (current.attempts || 1) < MAX_ATTEMPTS) {
      await EmailMessage.updateOne(guard, { $set: { status: "queued", error, scheduledFor: new Date(Date.now() + RETRY_DELAYS_MS[0]) }, $unset: { lockedAt: 1, lockId: 1 } });
      return { status: "retry", error };
    }
    if (current) return fail(error);
    return { status: "failed", error };
  }
}

// ── one-off sends ──

function validateContent({ subject, html }) {
  if (typeof subject !== "string" || !subject.trim()) throw httpError(400, "A subject is required", "invalid_subject");
  if (subject.length > 300) throw httpError(400, "The subject must be at most 300 characters", "invalid_subject");
  if (typeof html !== "string" || !html.trim()) throw httpError(400, "The email has no content", "invalid_html");
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) throw httpError(400, `The email is larger than ${Math.round(MAX_HTML_BYTES / 1024)} KB`, "html_too_large");
}

async function resultOf(messageId, r) {
  const m = await EmailMessage.findById(messageId).select("status sandbox skipReason error").lean();
  return {
    ok: m?.status === "sent",
    status: m?.status || r.status,
    sandbox: Boolean(m?.sandbox),
    messageId: String(messageId),
    ...(m?.skipReason ? { skipReason: m.skipReason } : {}),
    ...(m?.error && m?.status !== "sent" ? { error: m.error } : {}),
  };
}

/**
 * Sends a test email to one typed address (SMTP if configured, otherwise simulated), logged as
 * kind "test". The subject gets a "[Test]" prefix. Merge tags use the matching contact when the
 * address belongs to one. Throws 400 on invalid input.
 * @returns {Promise<{ ok, status, sandbox, messageId, skipReason?, error? }>}
 */
export async function sendTestEmail({ to, subject, html, text, preheader, staffId, fromName, fromEmail, replyTo } = {}) {
  const addr = normalizeEmail(to);
  if (!addr) throw httpError(400, "Enter a valid email address to send the test to", "invalid_to");
  validateContent({ subject, html });
  await dbConnect();
  const settings = await getMarketingSettings();
  const contact = await MarketingContact.findOne({ email: addr }).select("_id").lean();
  const msg = await EmailMessage.create({
    kind: "test", to: addr, contactId: contact?._id, subject: `[Test] ${subject.trim()}`.slice(0, 300),
    preheader: typeof preheader === "string" ? preheader.slice(0, 300) : undefined,
    html, text: typeof text === "string" ? text : undefined, label: "Test send",
    // A campaign's own sender details win over the defaults in Settings (only well-formed values).
    fromName: typeof fromName === "string" && fromName.trim() ? fromName.trim().slice(0, 200) : settings.fromName,
    fromEmail: normalizeEmail(fromEmail) || settings.fromEmail || undefined,
    replyTo: normalizeEmail(replyTo) || settings.replyTo || undefined,
    staffId: oid(staffId) || undefined, status: "queued", scheduledFor: new Date(),
  });
  const r = await deliver({ _id: msg._id }, { settings });
  return resultOf(msg._id, r);
}

/**
 * A one-off email an admin writes to one person (kind "direct"): personalised and tracked, with the
 * unsubscribe footer when the address belongs to a contact. Allowed for not_subscribed contacts
 * (a 1:1 email), always refused (409) for unsubscribed / bounced / complained ones. Delivered right
 * away under the sandbox / live rules.
 * @returns {Promise<{ ok, status, sandbox, messageId, skipReason?, error? }>}
 */
export async function sendDirectEmail({ contactId, to, subject, html, staffId } = {}) {
  validateContent({ subject, html });
  await dbConnect();
  let contact = null;
  if (contactId) {
    const id = oid(contactId);
    if (!id) throw httpError(400, "Invalid contact id", "invalid_contact");
    contact = await MarketingContact.findById(id).lean();
    if (!contact) throw httpError(404, "Contact not found", "not_found");
  }
  const addr = contact ? contact.email : normalizeEmail(to);
  if (!addr) throw httpError(400, "Enter a valid email address", "invalid_to");
  if (!contact) contact = await MarketingContact.findOne({ email: addr }).lean();
  if (contact && (isSuppressed(contact.status) || contact.unsubscribeReason === "erased")) {
    throw httpError(409, `This contact is ${contact.status.replace("_", " ")}, so email cannot be sent to them`, "suppressed");
  }
  const settings = await getMarketingSettings();
  if (settings.deliveryMode === "live" && !isSmtpConfigured()) {
    throw httpError(409, "Live sending is on but SMTP is not configured on the server", "smtp_missing");
  }
  if (contact && !String(settings.physicalAddress || "").trim()) {
    throw httpError(409, "Add the physical mailing address in Marketing settings first (it is required in the email footer)", "physical_address_missing");
  }
  const msg = await EmailMessage.create({
    kind: "direct", to: addr, contactId: contact?._id, subject: subject.trim(), html, label: "Direct email",
    fromName: settings.fromName, fromEmail: settings.fromEmail || undefined, replyTo: settings.replyTo || undefined,
    staffId: oid(staffId) || undefined, status: "queued", scheduledFor: new Date(),
  });
  const r = await deliver({ _id: msg._id }, { settings });
  return resultOf(msg._id, r);
}

// ── unsubscribe / preferences tokens ──

/** Links in an email keep working this long after it was created. */
export const PREFERENCE_TOKEN_MAX_AGE_DAYS = 400;

/**
 * Resolves the token of an unsubscribe / preferences link.
 * @returns {Promise<{ ok: false, reason: "invalid" | "expired" } | { ok: true, message, contact,
 *   test: boolean, email: string, maskedEmail: string, status: string }>}
 */
export async function resolvePreferenceToken(token) {
  if (!isValidTokenShape(token)) return { ok: false, reason: "invalid" };
  await dbConnect();
  const message = await EmailMessage.findOne({ token }).select("kind contactId to campaignId automationId createdAt unsubscribedAt").lean();
  if (!message) return { ok: false, reason: "invalid" };
  if (Date.now() - new Date(message.createdAt).getTime() > PREFERENCE_TOKEN_MAX_AGE_DAYS * 864e5) return { ok: false, reason: "expired" };
  let contact = null;
  if (message.contactId) contact = await MarketingContact.findById(message.contactId).select("email firstName status unsubscribeReason").lean();
  if (!contact) contact = await MarketingContact.findOne({ email: message.to }).select("email firstName status unsubscribeReason").lean();
  if (contact?.unsubscribeReason === "erased") contact = null;
  const email = contact?.email || message.to;
  return {
    ok: true,
    message,
    contact,
    test: message.kind === "test",
    email,
    maskedEmail: maskEmail(email),
    status: contact?.status || "not_subscribed",
  };
}

// ── tracking (used by /api/marketing/o and /api/marketing/c) ──

const MESSAGE_PUBLIC_FIELDS = "kind campaignId automationId enrollmentId stepId contactId to subject status sentAt openedAt openCount lastOpenAt clickedAt clickCount token createdAt";
const OPEN_DEDUPE_MS = 30_000;

/** Looks a message up by its token (shape-checked first). Lean, without html/text. */
export async function findMessageByToken(token, fields = MESSAGE_PUBLIC_FIELDS) {
  if (!isValidTokenShape(token)) return null;
  await dbConnect();
  return EmailMessage.findOne({ token }).select(fields).lean();
}

/**
 * Records an open. Repeats within 30 s are ignored; only sent messages count. Contact and campaign
 * stats move for every counted open (uniqueOpens on the first); the timeline entry and the
 * email.opened event happen on the first open only. @returns {Promise<{ counted, first }>}
 */
export async function recordOpen(token) {
  if (!isValidTokenShape(token)) return { counted: false, first: false };
  await dbConnect();
  const now = new Date();
  const before = await EmailMessage.findOneAndUpdate(
    { token, status: "sent", $or: [{ lastOpenAt: { $exists: false } }, { lastOpenAt: null }, { lastOpenAt: { $lt: new Date(now.getTime() - OPEN_DEDUPE_MS) } }] },
    { $inc: { openCount: 1 }, $set: { lastOpenAt: now }, $min: { openedAt: now } },
    { returnDocument: "before", projection: { html: 0, text: 0, clicks: 0 } }
  ).lean();
  if (!before) return { counted: false, first: false };
  const first = !before.openedAt;
  await rollUpEngagement(before, { opens: 1, uniqueOpens: first ? 1 : 0 }, now, { firstOpen: first });
  return { counted: true, first };
}

/**
 * Records a click on an already verified URL. A click on a message never seen opened also counts
 * as its first open (images are often blocked). @returns {Promise<{ counted, firstClick }>}
 */
export async function recordClick(token, url) {
  if (!isValidTokenShape(token) || typeof url !== "string") return { counted: false, firstClick: false };
  await dbConnect();
  const now = new Date();
  const before = await EmailMessage.findOneAndUpdate(
    { token, status: "sent" },
    {
      $inc: { clickCount: 1 },
      $push: { clicks: { $each: [{ url: url.slice(0, 2000), at: now }], $slice: -100 } },
      $min: { clickedAt: now, openedAt: now },
      $max: { openCount: 1, lastOpenAt: now },
    },
    { returnDocument: "before", projection: { html: 0, text: 0 } }
  ).lean();
  if (!before) return { counted: false, firstClick: false };
  const firstClick = !before.clickedAt;
  const firstOpen = !before.openedAt;
  const newUrl = !(before.clicks || []).some((c) => c.url === url.slice(0, 2000));
  await rollUpEngagement(before, {
    clicks: 1, uniqueClicks: firstClick ? 1 : 0, opens: firstOpen ? 1 : 0, uniqueOpens: firstOpen ? 1 : 0,
  }, now, { firstOpen, click: { url, newUrl } });
  return { counted: true, firstClick };
}

async function rollUpEngagement(msg, inc, now, { firstOpen, click } = {}) {
  try {
    if (msg.kind === "test" || msg.kind === "transactional") return;
    if (msg.campaignId) await incCampaignStats(msg.campaignId, inc);
    if (msg.automationId) await incAutomationStats(msg.automationId, { opens: inc.opens || 0, clicks: inc.clicks || 0 });
    if (!msg.contactId) return;
    const $inc = {};
    const $max = {};
    if (inc.opens) {
      $inc["stats.opens"] = inc.opens;
      $max["stats.lastOpenAt"] = now;
    }
    if (inc.clicks) {
      $inc["stats.clicks"] = inc.clicks;
      $max["stats.lastClickAt"] = now;
    }
    const update = {};
    if (Object.keys($inc).length) update.$inc = $inc;
    if (Object.keys($max).length) update.$max = $max;
    if (Object.keys(update).length) await MarketingContact.updateOne({ _id: msg.contactId }, update);

    const ref = { messageId: String(msg._id), kind: msg.kind, campaignId: msg.campaignId ? String(msg.campaignId) : undefined, automationId: msg.automationId ? String(msg.automationId) : undefined };
    const rows = [];
    if (firstOpen) rows.push({ contactId: msg.contactId, type: "email_opened", data: ref, at: now });
    if (click?.newUrl) rows.push({ contactId: msg.contactId, type: "email_clicked", data: { ...ref, url: click.url.slice(0, 500) }, at: now });
    await logActivities(rows);

    if (firstOpen || click?.newUrl) {
      const contact = await MarketingContact.findById(msg.contactId).lean();
      if (contact) {
        const message = { ...msg, openedAt: msg.openedAt || now };
        if (firstOpen) await emitMarketingEvent("email.opened", { contact, message });
        if (click?.newUrl) await emitMarketingEvent("email.clicked", { contact, message, url: click.url });
      }
    }
  } catch (err) {
    console.error("[marketing] engagement roll-up failed:", err?.message || err);
  }
}
