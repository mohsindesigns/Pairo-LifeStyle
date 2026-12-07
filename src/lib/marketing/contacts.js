import mongoose from "mongoose";
import crypto from "crypto";
import dbConnect from "@/lib/db";
import MarketingContact, { EMAIL_RE } from "@/models/MarketingContact";
import MarketingActivity from "@/models/MarketingActivity";
import EmailMessage from "@/models/EmailMessage";
import { isSourceType, CONSENT_METHODS, SELF_OPT_IN_METHODS, SUPPRESSED_STATUSES } from "./sources";
import { emitMarketingEvent } from "./events";

// The marketing audience: capture (idempotent upsert keyed on email, consent rules of spec
// section 2), unsubscribe / resubscribe / bounce, tags and static lists. Every change writes a
// MarketingActivity; events go to the automation engine via emitMarketingEvent.

const FORM_SOURCES = ["contact_form", "custom_jacket", "corporate_gifting", "affiliate", "product_question"];
const MAX_IDS = 10000;
const CHUNK = 500;

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

// ── small helpers (exported for the other marketing modules) ──

/** Lowercased, trimmed email, or null when it is not a plausible address. */
export function normalizeEmail(email) {
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) return null;
  return e;
}

/** Tags are trimmed, single-spaced, lowercased, at most 50 characters. */
export function normalizeTag(tag) {
  if (typeof tag !== "string") return "";
  return tag.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);
}

export function normalizeTags(tags) {
  const list = Array.isArray(tags) ? tags : typeof tags === "string" ? tags.split(",") : [];
  return [...new Set(list.map(normalizeTag).filter(Boolean))].slice(0, 50);
}

export function isSuppressed(status) {
  return SUPPRESSED_STATUSES.includes(status);
}

/** "jo***@ex***.com": shows enough to recognise an address without revealing it. */
export function maskEmail(email) {
  const e = String(email || "");
  const at = e.lastIndexOf("@");
  if (at < 1) return "***";
  const user = e.slice(0, at);
  const domain = e.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  const keep = (s, n) => s.slice(0, Math.min(n, Math.max(1, s.length - 1)));
  return `${keep(user, 2)}***@${keep(host, 2)}***${tld}`;
}

function cleanText(v, max) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function toObjectId(id) {
  if (id instanceof mongoose.Types.ObjectId) return id;
  if (typeof id === "string" && mongoose.Types.ObjectId.isValid(id) && /^[a-f0-9]{24}$/i.test(id)) {
    return new mongoose.Types.ObjectId(id);
  }
  return null;
}

function toObjectIds(ids) {
  const list = Array.isArray(ids) ? ids : ids ? [ids] : [];
  if (list.length > MAX_IDS) throw httpError(400, `At most ${MAX_IDS} contacts per call`);
  const out = [];
  const seen = new Set();
  for (const id of list) {
    const oid = toObjectId(typeof id === "object" && id?._id ? id._id : id);
    if (oid && !seen.has(String(oid))) {
      seen.add(String(oid));
      out.push(oid);
    }
  }
  return out;
}

/** Writes activity rows (best effort: a timeline failure never breaks the operation). */
export async function logActivities(rows) {
  const docs = (rows || []).filter((r) => r && r.contactId && r.type).map((r) => ({ at: new Date(), ...r }));
  if (!docs.length) return;
  try {
    await MarketingActivity.insertMany(docs, { ordered: false });
  } catch (err) {
    console.error("[marketing] activity write failed:", err?.message || err);
  }
}

export async function logActivity(contactId, type, data) {
  return logActivities([{ contactId, type, data }]);
}

/** $inc on an EmailCampaign's stats (raw collection, so it works whatever the model looks like). */
export async function incCampaignStats(campaignId, inc) {
  const id = toObjectId(campaignId ? String(campaignId) : null);
  if (!id || !inc || !Object.keys(inc).length) return;
  try {
    const $inc = {};
    for (const [k, v] of Object.entries(inc)) if (Number.isFinite(v) && v !== 0) $inc[`stats.${k}`] = v;
    if (!Object.keys($inc).length) return;
    await mongoose.connection.collection("emailcampaigns").updateOne({ _id: id }, { $inc });
  } catch (err) {
    console.error("[marketing] campaign stats update failed:", err?.message || err);
  }
}

async function findContact(contactIdOrEmail) {
  await dbConnect();
  const oid = toObjectId(typeof contactIdOrEmail === "object" && contactIdOrEmail?._id ? String(contactIdOrEmail._id) : contactIdOrEmail);
  if (oid) return MarketingContact.findById(oid).lean();
  const email = normalizeEmail(contactIdOrEmail);
  if (email) return MarketingContact.findOne({ email }).lean();
  return null;
}

export async function findContactByEmail(email) {
  const e = normalizeEmail(email);
  if (!e) return null;
  await dbConnect();
  return MarketingContact.findOne({ email: e }).lean();
}

// ── capture ──

function parseConsent(consent) {
  if (!consent || typeof consent !== "object" || consent.marketing === false) return null;
  const method = consent.method;
  if (!CONSENT_METHODS.includes(method)) {
    throw httpError(400, `Unknown consent method "${method}". Use one of: ${CONSENT_METHODS.join(", ")}`, "invalid_consent");
  }
  return {
    marketing: true,
    method,
    text: cleanText(consent.text, 1000) || undefined,
    ip: cleanText(consent.ip, 100) || undefined,
    at: new Date(),
  };
}

function parseOrder(order, source) {
  if (!order || typeof order !== "object") return null;
  const total = Number(order.total);
  const at = order.at ? new Date(order.at) : new Date();
  const refId = cleanText(order.refId || (source.type === "order" ? source.refId : ""), 200) || null;
  return {
    total: Number.isFinite(total) && total > 0 ? Math.round(total * 100) / 100 : 0,
    at: Number.isNaN(at.getTime()) ? new Date() : at,
    refId,
  };
}

/**
 * Idempotent upsert of a contact keyed on email, following the consent rules:
 * - a capture never upgrades to `subscribed` without an explicit opt-in (`consent.method`);
 * - unsubscribed / bounced / complained are only lifted by the person's own new opt-in
 *   (newsletter_form or preferences); other opt-ins (checkout/sign-up checkbox, import, manual)
 *   only upgrade `not_subscribed`.
 * One source entry per category (the first time it is seen). Form categories also log a
 * `form_submitted` activity per capture. `order` ({ total, at, refId? }) is counted into stats
 * once per refId and emits `order.placed` (with isFirstOrder) when newly counted.
 *
 * @returns {Promise<{ contact, created: boolean, sourceAdded: boolean, subscribed: boolean,
 *   orderCounted: boolean, isFirstOrder: boolean }>}  `subscribed` = this call opted the contact in.
 * @throws Error with .status 400 on an invalid email / source / consent method.
 */
// Erased contacts (GDPR delete) keep an anonymised record at sha256(email)@erased.invalid; the same
// rule lives in segments.js (suppressionAddress). An erased address must never be re-added.
export function erasedAddress(email) {
  return `${crypto.createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex")}@erased.invalid`;
}

export async function captureContact({ email, firstName, lastName, phone, source, consent, tags, customerId, order } = {}) {
  const addr = normalizeEmail(email);
  if (!addr) throw httpError(400, "A valid email address is required", "invalid_email");
  if (!source || !isSourceType(source.type)) throw httpError(400, `Unknown contact source "${source?.type}"`, "invalid_source");

  const now = new Date();
  const src = {
    type: source.type,
    refId: cleanText(source.refId, 200) || undefined,
    label: cleanText(source.label, 300) || undefined,
    at: source.at && !Number.isNaN(new Date(source.at).getTime()) ? new Date(source.at) : now,
  };
  const optIn = parseConsent(consent);
  const ord = parseOrder(order, src);
  const tagList = normalizeTags(tags);
  const names = { firstName: cleanText(firstName, 100), lastName: cleanText(lastName, 100), phone: cleanText(phone, 50) };
  const custId = toObjectId(customerId ? String(customerId) : null);

  await dbConnect();
  let existing = await MarketingContact.findOne({ email: addr }).lean();
  if (!existing && (await MarketingContact.exists({ email: erasedAddress(addr) }))) {
    return { contact: null, created: false, sourceAdded: false, subscribed: false, orderCounted: false, isFirstOrder: false, suppressed: true };
  }
  let created = false;
  let sourceAdded = false;
  let subscribed = false;
  let resubscribed = false;
  let orderCounted = false;
  let isFirstOrder = false;
  let newTags = [];

  if (!existing) {
    try {
      const doc = await MarketingContact.create({
        email: addr,
        ...names,
        status: optIn ? "subscribed" : "not_subscribed",
        sources: [src],
        consent: optIn || { marketing: false },
        tags: tagList,
        customerId: custId || undefined,
        stats: ord ? { orders: 1, spent: ord.total, firstOrderAt: ord.at, lastOrderAt: ord.at } : {},
        orderRefs: ord?.refId ? [ord.refId] : undefined,
      });
      existing = doc.toObject();
      delete existing.orderRefs;
      created = true;
      sourceAdded = true;
      subscribed = Boolean(optIn);
      newTags = tagList;
      if (ord) {
        orderCounted = true;
        isFirstOrder = true;
      }
    } catch (err) {
      if (err?.code !== 11000) throw err;
      existing = await MarketingContact.findOne({ email: addr }).lean();
      if (!existing) throw err;
    }
  }

  if (!created) {
    const id = existing._id;
    const fill = {};
    if (names.firstName && !existing.firstName) fill.firstName = names.firstName;
    if (names.lastName && !existing.lastName) fill.lastName = names.lastName;
    if (names.phone && !existing.phone) fill.phone = names.phone;
    if (custId && !existing.customerId) fill.customerId = custId;
    const update = {};
    if (Object.keys(fill).length) update.$set = fill;
    if (tagList.length) {
      newTags = tagList.filter((t) => !(existing.tags || []).includes(t));
      if (newTags.length) update.$addToSet = { tags: { $each: newTags } };
    }
    if (Object.keys(update).length) await MarketingContact.updateOne({ _id: id }, update);

    // One source entry per category; the condition makes concurrent captures safe.
    const pushed = await MarketingContact.updateOne({ _id: id, "sources.type": { $ne: src.type } }, { $push: { sources: src } });
    sourceAdded = pushed.modifiedCount === 1;

    if (optIn) {
      const r = await MarketingContact.updateOne(
        { _id: id, status: "not_subscribed" },
        { $set: { status: "subscribed", consent: optIn } }
      );
      if (r.modifiedCount === 1) subscribed = true;
      else if (SELF_OPT_IN_METHODS.includes(optIn.method)) {
        const r2 = await MarketingContact.updateOne(
          // Only an unsubscribe is lifted: a bounced or complained address stays suppressed (a public
          // form cannot prove the person owns the mailbox), and an erased record is never revived.
          { _id: id, status: "unsubscribed", unsubscribeReason: { $ne: "erased" } },
          { $set: { status: "subscribed", consent: optIn }, $unset: { unsubscribedAt: 1, unsubscribeReason: 1 } }
        );
        if (r2.modifiedCount === 1) {
          subscribed = true;
          resubscribed = true;
        }
      }
    }

    if (ord) {
      const inc = { $inc: { "stats.orders": 1, "stats.spent": ord.total }, $min: { "stats.firstOrderAt": ord.at }, $max: { "stats.lastOrderAt": ord.at } };
      const filter = { _id: id };
      if (ord.refId) {
        filter.orderRefs = { $ne: ord.refId };
        inc.$push = { orderRefs: { $each: [ord.refId], $slice: -1000 } };
      }
      const before = await MarketingContact.findOneAndUpdate(filter, inc, { returnDocument: "before", projection: { stats: 1 } }).lean();
      if (before) {
        orderCounted = true;
        isFirstOrder = !(before.stats?.orders > 0);
      }
    }
  }

  const contact = (await MarketingContact.findById(existing._id).lean()) || existing;

  // Timeline
  const rows = [];
  const cid = contact._id;
  if (created) rows.push({ contactId: cid, type: "created", data: { source: src.type } });
  if (sourceAdded) rows.push({ contactId: cid, type: "source_added", data: { type: src.type, refId: src.refId, label: src.label } });
  if (FORM_SOURCES.includes(src.type)) rows.push({ contactId: cid, type: "form_submitted", data: { type: src.type, refId: src.refId, label: src.label } });
  if (subscribed) rows.push({ contactId: cid, type: resubscribed ? "resubscribed" : "subscribed", data: { method: optIn.method } });
  for (const t of newTags) rows.push({ contactId: cid, type: "tag_added", data: { tag: t } });
  if (orderCounted) rows.push({ contactId: cid, type: "order_placed", data: { refId: ord.refId, total: ord.total, isFirstOrder }, at: ord.at });
  await logActivities(rows);

  // Events (never throw)
  if (created) await emitMarketingEvent("contact.created", { contact });
  if (subscribed) await emitMarketingEvent("contact.subscribed", { contact, method: optIn.method });
  if (sourceAdded) await emitMarketingEvent("source.added", { contact, source: src });
  for (const t of newTags) await emitMarketingEvent("tag.added", { contact, tag: t });
  if (orderCounted) await emitMarketingEvent("order.placed", { contact, order: { refId: ord.refId, total: ord.total, at: ord.at }, isFirstOrder });

  return { contact, created, sourceAdded, subscribed, orderCounted, isFirstOrder };
}

// ── status changes ──

async function recordMessageUnsubscribe(messageId, now) {
  const mid = toObjectId(messageId ? String(messageId) : null);
  if (!mid) return;
  const msg = await EmailMessage.findOneAndUpdate(
    { _id: mid, unsubscribedAt: { $exists: false } },
    { $set: { unsubscribedAt: now } },
    { projection: { campaignId: 1 } }
  ).lean();
  if (msg?.campaignId) await incCampaignStats(msg.campaignId, { unsubscribes: 1 });
}

/**
 * Unsubscribes a contact (by id or email). Idempotent: an already unsubscribed, bounced or
 * complained contact is left as is (changed: false). An unknown email gets a suppression record
 * (a new contact with status unsubscribed) so later captures cannot email it.
 * @returns {Promise<{ contact, changed: boolean }>}
 */
export async function unsubscribeContact(contactIdOrEmail, { reason, messageId, method = "link" } = {}) {
  await dbConnect();
  const now = new Date();
  const why = cleanText(reason, 500) || undefined;
  let contact = await findContact(contactIdOrEmail);
  if (!contact) {
    const email = normalizeEmail(contactIdOrEmail);
    if (!email) throw httpError(404, "Contact not found", "not_found");
    try {
      const doc = await MarketingContact.create({
        email, status: "unsubscribed", unsubscribedAt: now, unsubscribeReason: why, consent: { marketing: false },
      });
      contact = doc.toObject();
      delete contact.orderRefs;
      await logActivities([
        { contactId: contact._id, type: "created", data: { source: null, via: "unsubscribe" } },
        { contactId: contact._id, type: "unsubscribed", data: { reason: why, method, messageId: messageId ? String(messageId) : undefined } },
      ]);
      await recordMessageUnsubscribe(messageId, now);
      return { contact, changed: true };
    } catch (err) {
      if (err?.code !== 11000) throw err;
      contact = await MarketingContact.findOne({ email }).lean();
    }
  }

  const before = await MarketingContact.findOneAndUpdate(
    { _id: contact._id, status: { $in: ["subscribed", "not_subscribed"] } },
    { $set: { status: "unsubscribed", unsubscribedAt: now, unsubscribeReason: why, "consent.marketing": false } },
    { returnDocument: "before", projection: { status: 1 } }
  ).lean();
  const after = await MarketingContact.findById(contact._id).lean();
  if (!before) {
    // Already suppressed; still remember a reason given now if there was none.
    if (why && after?.status === "unsubscribed" && !after.unsubscribeReason) {
      await MarketingContact.updateOne({ _id: contact._id }, { $set: { unsubscribeReason: why } });
      after.unsubscribeReason = why;
    }
    return { contact: after, changed: false };
  }
  await logActivity(contact._id, "unsubscribed", { reason: why, method, from: before.status, messageId: messageId ? String(messageId) : undefined });
  await recordMessageUnsubscribe(messageId, now);
  return { contact: after, changed: true };
}

/**
 * Opts a contact (back) in. `method` "preferences" or "newsletter_form" (the person themselves)
 * lifts any status; "manual" / "import" (an admin's attestation) only upgrades not_subscribed and
 * is refused with 409 for unsubscribed / bounced / complained contacts.
 * @returns {Promise<{ contact, changed: boolean }>}
 */
export async function resubscribeContact(contactIdOrEmail, { method = "preferences", text, ip, messageId } = {}) {
  if (!CONSENT_METHODS.includes(method)) throw httpError(400, `Unknown consent method "${method}"`, "invalid_consent");
  const contact = await findContact(contactIdOrEmail);
  if (!contact) throw httpError(404, "Contact not found", "not_found");
  if (contact.status === "subscribed") return { contact, changed: false };
  const self = SELF_OPT_IN_METHODS.includes(method);
  if (!self && isSuppressed(contact.status)) {
    throw httpError(409, `This contact is ${contact.status.replace("_", " ")}; only the person can opt back in (from the email preferences page or a sign-up form)`, "suppressed");
  }
  const consent = { marketing: true, method, text: cleanText(text, 1000) || undefined, ip: cleanText(ip, 100) || undefined, at: new Date() };
  const filter = { _id: contact._id, status: self ? { $ne: "subscribed" } : "not_subscribed" };
  const before = await MarketingContact.findOneAndUpdate(
    filter,
    { $set: { status: "subscribed", consent }, $unset: { unsubscribedAt: 1, unsubscribeReason: 1, bouncedAt: 1 } },
    { returnDocument: "before", projection: { status: 1 } }
  ).lean();
  const after = await MarketingContact.findById(contact._id).lean();
  if (!before) return { contact: after, changed: false };
  await logActivity(contact._id, isSuppressed(before.status) ? "resubscribed" : "subscribed", {
    method, from: before.status, messageId: messageId ? String(messageId) : undefined,
  });
  await emitMarketingEvent("contact.subscribed", { contact: after, method });
  return { contact: after, changed: true };
}

/**
 * Marks an address as bounced (a hard bounce: 5xx from the provider). A complained contact keeps
 * that status. Creates a suppression record for unknown addresses.
 * @returns {Promise<{ contact, changed: boolean }>}
 */
export async function markBounced(email, reason, { messageId } = {}) {
  const addr = normalizeEmail(email);
  if (!addr) return { contact: null, changed: false };
  await dbConnect();
  const now = new Date();
  const why = cleanText(reason, 500) || undefined;
  let before;
  try {
    before = await MarketingContact.findOneAndUpdate(
      { email: addr, status: { $nin: ["bounced", "complained"] } },
      { $set: { status: "bounced", bouncedAt: now, "consent.marketing": false } },
      { returnDocument: "before", projection: { status: 1 } }
    ).lean();
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
  let contact = await MarketingContact.findOne({ email: addr }).lean();
  if (!contact) {
    try {
      contact = (await MarketingContact.create({ email: addr, status: "bounced", bouncedAt: now, consent: { marketing: false } })).toObject();
      delete contact.orderRefs;
      before = { status: null };
    } catch (err) {
      if (err?.code !== 11000) throw err;
      contact = await MarketingContact.findOne({ email: addr }).lean();
    }
  }
  if (!before || !contact) return { contact, changed: false };
  await logActivity(contact._id, "bounced", { reason: why, from: before.status, messageId: messageId ? String(messageId) : undefined });
  const mid = toObjectId(messageId ? String(messageId) : null);
  if (mid) {
    const msg = await EmailMessage.findOneAndUpdate(
      { _id: mid, bouncedAt: { $exists: false } },
      { $set: { bouncedAt: now } },
      { projection: { campaignId: 1 } }
    ).lean();
    if (msg?.campaignId) await incCampaignStats(msg.campaignId, { bounces: 1 });
  }
  return { contact, changed: true };
}

/** Marks a spam complaint (feedback loop). Strongest suppression; idempotent. */
export async function markComplained(email, reason) {
  const addr = normalizeEmail(email);
  if (!addr) return { contact: null, changed: false };
  await dbConnect();
  const before = await MarketingContact.findOneAndUpdate(
    { email: addr, status: { $ne: "complained" } },
    { $set: { status: "complained", "consent.marketing": false } },
    { returnDocument: "before", projection: { status: 1 } }
  ).lean();
  const contact = await MarketingContact.findOne({ email: addr }).lean();
  if (!before || !contact) return { contact, changed: false };
  await logActivity(contact._id, "complained", { reason: cleanText(reason, 500) || undefined, from: before.status });
  return { contact, changed: true };
}

// ── tags ──

/**
 * Adds tags to contacts. Writes a tag_added activity and emits tag.added only for contacts that
 * did not have the tag yet. @returns {Promise<{ matched: number, modified: number }>}
 */
export async function addTags(contactIds, tags) {
  const ids = toObjectIds(contactIds);
  const list = normalizeTags(tags);
  if (!list.length) throw httpError(400, "At least one tag is required", "invalid_tags");
  if (!ids.length) return { matched: 0, modified: 0 };
  await dbConnect();
  let modified = 0;
  const matched = await MarketingContact.countDocuments({ _id: { $in: ids } });
  for (const tag of list) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const lacking = await MarketingContact.find({ _id: { $in: chunk }, tags: { $ne: tag } }).select("_id").lean();
      if (!lacking.length) continue;
      const lackIds = lacking.map((c) => c._id);
      const r = await MarketingContact.updateMany({ _id: { $in: lackIds }, tags: { $ne: tag } }, { $addToSet: { tags: tag } });
      modified += r.modifiedCount || 0;
      await logActivities(lackIds.map((contactId) => ({ contactId, type: "tag_added", data: { tag } })));
      const fresh = await MarketingContact.find({ _id: { $in: lackIds } }).lean();
      for (const contact of fresh) await emitMarketingEvent("tag.added", { contact, tag });
    }
  }
  return { matched, modified };
}

/** Removes tags from contacts. @returns {Promise<{ matched: number, modified: number }>} */
export async function removeTags(contactIds, tags) {
  const ids = toObjectIds(contactIds);
  const list = normalizeTags(tags);
  if (!list.length) throw httpError(400, "At least one tag is required", "invalid_tags");
  if (!ids.length) return { matched: 0, modified: 0 };
  await dbConnect();
  let modified = 0;
  const matched = await MarketingContact.countDocuments({ _id: { $in: ids } });
  for (const tag of list) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const having = await MarketingContact.find({ _id: { $in: chunk }, tags: tag }).select("_id").lean();
      if (!having.length) continue;
      const hIds = having.map((c) => c._id);
      const r = await MarketingContact.updateMany({ _id: { $in: hIds } }, { $pull: { tags: tag } });
      modified += r.modifiedCount || 0;
      await logActivities(hIds.map((contactId) => ({ contactId, type: "tag_removed", data: { tag } })));
    }
  }
  return { matched, modified };
}

// ── static lists ──

async function loadStaticList(listId) {
  const lid = toObjectId(listId ? String(listId) : null);
  if (!lid) throw httpError(400, "A valid list id is required", "invalid_list");
  await dbConnect();
  const list = await mongoose.connection.collection("marketinglists").findOne({ _id: lid }, { projection: { name: 1, type: 1 } });
  if (!list) throw httpError(404, "List not found", "not_found");
  if (list.type === "segment") throw httpError(400, "Contacts cannot be added to a segment by hand; its members come from its rules", "segment_list");
  return list;
}

async function refreshListCount(listId) {
  try {
    const n = await MarketingContact.countDocuments({ lists: listId });
    await mongoose.connection.collection("marketinglists").updateOne({ _id: listId }, { $set: { contactCount: n, countedAt: new Date() } });
    return n;
  } catch {
    return null;
  }
}

/** Adds contacts to a static list. @returns {Promise<{ matched, modified, contactCount }>} */
export async function addToList(contactIds, listId) {
  const list = await loadStaticList(listId);
  const ids = toObjectIds(contactIds);
  if (!ids.length) return { matched: 0, modified: 0, contactCount: await refreshListCount(list._id) };
  let modified = 0;
  const matched = await MarketingContact.countDocuments({ _id: { $in: ids } });
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const lacking = await MarketingContact.find({ _id: { $in: chunk }, lists: { $ne: list._id } }).select("_id").lean();
    if (!lacking.length) continue;
    const lackIds = lacking.map((c) => c._id);
    const r = await MarketingContact.updateMany({ _id: { $in: lackIds }, lists: { $ne: list._id } }, { $addToSet: { lists: list._id } });
    modified += r.modifiedCount || 0;
    await logActivities(lackIds.map((contactId) => ({ contactId, type: "list_added", data: { listId: String(list._id), name: list.name } })));
  }
  return { matched, modified, contactCount: await refreshListCount(list._id) };
}

/** Removes contacts from a static list. @returns {Promise<{ matched, modified, contactCount }>} */
export async function removeFromList(contactIds, listId) {
  const list = await loadStaticList(listId);
  const ids = toObjectIds(contactIds);
  if (!ids.length) return { matched: 0, modified: 0, contactCount: await refreshListCount(list._id) };
  let modified = 0;
  const matched = await MarketingContact.countDocuments({ _id: { $in: ids } });
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const having = await MarketingContact.find({ _id: { $in: chunk }, lists: list._id }).select("_id").lean();
    if (!having.length) continue;
    const hIds = having.map((c) => c._id);
    const r = await MarketingContact.updateMany({ _id: { $in: hIds } }, { $pull: { lists: list._id } });
    modified += r.modifiedCount || 0;
    await logActivities(hIds.map((contactId) => ({ contactId, type: "list_removed", data: { listId: String(list._id), name: list.name } })));
  }
  return { matched, modified, contactCount: await refreshListCount(list._id) };
}
