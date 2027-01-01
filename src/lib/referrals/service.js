// "Refer a friend": the whole flow, server only.
//
// 1. `delayDays` after a customer's order was delivered (only orders delivered after the program was first switched
//    on count: settings.startFrom), the customer gets ONE invite email, ever, with their personal referral code
//    (a Discount, source 'referral': friendPercent off, a friend's first order only, once per friend).
// 2. The customer can't use their own code (src/lib/couponValidator.js). Only one coupon code per order: the code a
//    shopper typed replaces the site-wide automatic coupon (src/lib/cartDiscounts.js).
// 3. An order placed with a referral code becomes a ReferralConversion ('pending'). When that order is delivered
//    (or paid, settings.rewardWhen), the referrer gets a one-time reward code (source 'referral-reward') by email.
//    Cancelled / refunded / trashed first: the conversion is 'cancelled' and nothing is given.
//
// runReferralScan (src/lib/referralScheduler.js, every 15 minutes) does all of it and is safe to run twice at once:
// every step is claimed with an atomic update or protected by a unique index. Nothing here logs an email address or
// a code; only ids.
import { randomInt } from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Discount from "@/models/Discount";
import ReferralSettings, { REFERRAL_DEFAULTS } from "@/models/ReferralSettings";
import ReferralInvite from "@/models/ReferralInvite";
import ReferralConversion from "@/models/ReferralConversion";
import { sendReferralInviteEmail, sendReferralRewardEmail, isSmtpConfigured } from "@/lib/email";
import { cleanReferralDesign } from "./designs";

export const REFERRAL_SOURCE = "referral";
export const REFERRAL_REWARD_SOURCE = "referral-reward";
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLAIM_LEASE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const SCAN_BATCH = 200;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ORDER_STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Out for Delivery", "Delivered", "Cancelled", "Refunded"];

const normalizeEmail = (e) => String(e || "").trim().toLowerCase();
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const firstNameOf = (order) => String(order?.shippingAddress?.fullName || "").trim().split(/\s+/)[0] || "";
const shortError = (err) => String(err?.message || err || "error").slice(0, 300);
const isObjectId = (v) => mongoose.Types.ObjectId.isValid(String(v || "")) && /^[0-9a-f]{24}$/i.test(String(v || ""));
const staffRef = (staff) => {
  const id = staff?._id || staff?.id;
  return { staffId: isObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : undefined, name: String(staff?.name || "").slice(0, 120) };
};

/** A readable random code, e.g. REF-7KQ2MX (crypto.randomInt, never Math.random). */
export function generateReferralCode(prefix = "REF-") {
  let out = prefix;
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

// ─── Settings ──────────────────────────────────────────────────────────────────

export class ReferralSettingsError extends Error {
  constructor(errors) {
    super(errors.join(" "));
    this.name = "ReferralSettingsError";
    this.status = 400;
    this.errors = errors;
  }
}

const INT_FIELDS = {
  delayDays: [1, 365, "Days after delivery"],
  friendPercent: [1, 90, "Friend's discount"],
  referrerPercent: [1, 90, "Your customer's reward"],
  rewardValidDays: [0, 3650, "Reward valid for (days)"],
};
const TEXT_FIELDS = {
  emailSubject: [200, "Invite subject"],
  emailHeading: [200, "Invite heading"],
  emailBody: [5000, "Invite text"],
  rewardEmailSubject: [200, "Reward subject"],
  rewardEmailBody: [5000, "Reward text"],
};
const DESIGN_FIELDS = { inviteDesign: "Invite email design", rewardDesign: "Reward email design" };
// Sent back by the admin page with the rest of the settings, but never changed through it.
const READ_ONLY_FIELDS = new Set(["_id", "key", "startFrom", "createdAt", "updatedAt", "updatedBy", "__v"]);

const toNumber = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

/**
 * Pure: checks a settings change against the allowed-fields list. Returns { value, errors }: `value` holds only the
 * cleaned allowed fields that were sent; unknown fields and bad values are errors.
 */
export function cleanReferralSettings(patch) {
  const errors = [];
  const value = {};
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return { value, errors: ["Settings must be an object."] };
  for (const [key, raw] of Object.entries(patch)) {
    if (READ_ONLY_FIELDS.has(key)) continue;
    if (key === "enabled") {
      if (typeof raw !== "boolean") errors.push("The on/off switch must be true or false.");
      else value.enabled = raw;
    } else if (INT_FIELDS[key]) {
      const [min, max, label] = INT_FIELDS[key];
      const n = toNumber(raw);
      if (!Number.isInteger(n) || n < min || n > max) errors.push(`${label} must be a whole number from ${min} to ${max}.`);
      else value[key] = n;
    } else if (key === "friendMinPurchase") {
      const n = toNumber(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100000) errors.push("Friend's minimum order must be from 0 to 100000.");
      else value.friendMinPurchase = Math.round(n * 100) / 100;
    } else if (key === "rewardWhen") {
      if (raw !== "delivered" && raw !== "paid") errors.push('Reward when must be "delivered" or "paid".');
      else value.rewardWhen = raw;
    } else if (DESIGN_FIELDS[key]) {
      const r = cleanReferralDesign(raw, DESIGN_FIELDS[key]);
      if (r.error) errors.push(r.error);
      else value[key] = r.value;
    } else if (TEXT_FIELDS[key]) {
      const [max, label] = TEXT_FIELDS[key];
      if (typeof raw !== "string") { errors.push(`${label} must be text.`); continue; }
      const text = raw.replace(/\r\n?/g, "\n").trim();
      if (!text) errors.push(`${label} can't be empty.`);
      else if (text.length > max) errors.push(`${label} can be at most ${max} characters.`);
      else value[key] = text;
    } else {
      errors.push(`Unknown setting: ${String(key).slice(0, 40)}.`);
    }
  }
  return { value, errors };
}

const SETTINGS_FIELDS = Object.keys(REFERRAL_DEFAULTS);

function plainSettings(doc) {
  const out = { ...REFERRAL_DEFAULTS };
  for (const k of SETTINGS_FIELDS) if (doc && doc[k] !== undefined && doc[k] !== null) out[k] = doc[k];
  out.startFrom = doc?.startFrom || null;
  out.updatedAt = doc?.updatedAt || null;
  out.updatedBy = doc?.updatedBy?.name ? { name: doc.updatedBy.name } : null;
  return out;
}

/** The settings with defaults filled in (a plain object). */
export async function getReferralSettings() {
  await dbConnect();
  const doc = await ReferralSettings.findOne({ key: "main" }).lean();
  return plainSettings(doc);
}

/**
 * Saves a settings change (allowed fields only, validated; throws ReferralSettingsError with .status 400 and .errors).
 * The first time the program is switched on, startFrom is set to now: only orders delivered from then on count.
 */
export async function saveReferralSettings(patch, staff = null) {
  const { value, errors } = cleanReferralSettings(patch);
  if (errors.length) throw new ReferralSettingsError(errors);
  await dbConnect();
  const set = { ...value, updatedBy: staffRef(staff) };
  await ReferralSettings.updateOne({ key: "main" }, { $set: set, $setOnInsert: { key: "main" } }, { upsert: true });
  if (value.enabled === true) {
    await ReferralSettings.updateOne({ key: "main", startFrom: null }, { $set: { startFrom: new Date() } });
  }
  return getReferralSettings();
}

// ─── Codes ─────────────────────────────────────────────────────────────────────

async function createUniqueDiscount(prefix, fields) {
  for (let i = 0; i < 12; i++) {
    const code = generateReferralCode(prefix);
    try {
      return await Discount.create({ ...fields, code });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      if (fields.referralFriendOrderId && /referralFriendOrderId/.test(String(err.message))) throw err;
      // the code was taken: try another
    }
  }
  throw new Error("Could not allocate a unique referral code");
}

/** The customer's referral code (created once; later calls return the same one). */
async function getOrCreateReferralCode(email, { customerId = null, settings }) {
  const existing = await Discount.findOne({ source: REFERRAL_SOURCE, referrerEmail: email, isDeleted: { $ne: true } }).sort({ createdAt: 1 });
  if (existing) return existing;
  return createUniqueDiscount("REF-", {
    type: "percentage",
    value: settings.friendPercent,
    minPurchase: settings.friendMinPurchase || 0,
    usageLimit: null,
    usagePerUserLimit: 1,
    firstOrderOnly: true,
    startDate: new Date(Date.now() - 60 * 1000),
    isActive: true,
    source: REFERRAL_SOURCE,
    referrerEmail: email,
    ...(customerId && isObjectId(customerId) ? { referrerCustomerId: customerId } : {}),
    stripeSyncStatus: "unsupported",
  });
}

// ─── Invites ───────────────────────────────────────────────────────────────────

/**
 * When the order was delivered: the start of the last unbroken run of "Delivered" timeline entries (notes added later
 * keep the order's status, so they don't break the run), else updatedAt.
 */
export function deliveredAtOf(order) {
  let start = null;
  const entries = [...(order?.timeline || [])].sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
  for (const e of entries) {
    if (e?.status === "Delivered") { if (!start && e.timestamp) start = new Date(e.timestamp); }
    else if (ORDER_STATUSES.includes(e?.status)) start = null;
  }
  return start || (order?.updatedAt ? new Date(order.updatedAt) : null);
}

/** Sends a claimed invite (status 'sending'). Records the outcome; never throws. */
async function deliverInvite(invite, settings) {
  try {
    const discount = await getOrCreateReferralCode(invite.referrerEmail, { customerId: invite.referrerCustomerId, settings });
    await ReferralInvite.updateOne({ _id: invite._id }, { $set: { discountId: discount._id, code: discount.code } });
    const info = await sendReferralInviteEmail(invite.referrerEmail, {
      firstName: invite.firstName,
      code: discount.code,
      friendPercent: discount.value,
      rewardPercent: settings.referrerPercent,
      minPurchase: discount.minPurchase,
      subject: settings.emailSubject,
      heading: settings.emailHeading,
      body: settings.emailBody,
      design: settings.inviteDesign,
    });
    await ReferralInvite.updateOne(
      { _id: invite._id },
      { $set: { status: "sent", sentAt: new Date(), messageId: info?.messageId || "", error: "", sendingSince: null, lastAttemptAt: new Date() }, $inc: { attempts: 1 } }
    );
    return { sent: true, code: discount.code };
  } catch (err) {
    await ReferralInvite.updateOne(
      { _id: invite._id },
      { $set: { status: "failed", error: shortError(err), sendingSince: null, lastAttemptAt: new Date() }, $inc: { attempts: 1 } }
    ).catch(() => {});
    console.error(`[Referral] Invite ${invite._id} could not be sent:`, shortError(err));
    return { sent: false, reason: "error", error: shortError(err) };
  }
}

/** Claims the invite for this email: creates it, or takes over one that may be (re)sent. Returns the doc or null. */
async function claimInvite(email, { order = null, allowStatuses = ["failed"], now = new Date() }) {
  const stale = new Date(now.getTime() - CLAIM_LEASE_MS);
  try {
    const created = await ReferralInvite.create({
      referrerEmail: email,
      referrerCustomerId: order?.customer?.userId || null,
      firstName: firstNameOf(order),
      sourceOrderId: order?._id || null,
      status: "sending",
      sendingSince: now,
    });
    return created.toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
  return ReferralInvite.findOneAndUpdate(
    { referrerEmail: email, $or: [{ status: { $in: allowStatuses } }, { status: "sending", sendingSince: { $lt: stale } }] },
    { $set: { status: "sending", sendingSince: now } },
    { returnDocument: "after" }
  ).lean();
}

/**
 * Admin action: sends (or with force, re-sends) the invite to this customer now, without waiting for the delay.
 * Needs the program switched on and a delivered order for this email (or an earlier invite).
 * Returns { status: 'sent'|'skipped'|'failed', reason?, code?, error? }; reason: invalid-email | program-disabled |
 * smtp-not-configured | already-sent | no-delivered-order | busy | error.
 */
export async function sendInviteForEmail(email, { force = false } = {}) {
  const skipped = (reason) => ({ status: "skipped", reason });
  const to = normalizeEmail(email);
  if (!EMAIL_REGEX.test(to)) return skipped("invalid-email");
  await dbConnect();
  const settings = await getReferralSettings();
  if (!settings.enabled) return skipped("program-disabled");
  if (!isSmtpConfigured()) return skipped("smtp-not-configured");

  const existing = await ReferralInvite.findOne({ referrerEmail: to }).lean();
  if (existing?.status === "sent" && !force) return skipped("already-sent");
  let order = null;
  if (!existing) {
    order = await Order.findOne({ "customer.email": new RegExp(`^${escapeRegex(to)}$`, "i"), status: "Delivered", isDeleted: { $ne: true } })
      .sort({ createdAt: -1 }).select("customer shippingAddress.fullName").lean();
    if (!order) return skipped("no-delivered-order");
  }
  const invite = await claimInvite(to, { order, allowStatuses: force ? ["sent", "failed", "skipped"] : ["failed", "skipped"] });
  if (!invite) return skipped("busy");
  const r = await deliverInvite(invite, settings);
  return r.sent ? { status: "sent", code: r.code } : { status: "failed", reason: "error", error: r.error };
}

async function scanInvites(settings, now, result) {
  const startFrom = new Date(settings.startFrom);
  const cutoff = new Date(now.getTime() - settings.delayDays * DAY_MS);
  if (cutoff < startFrom) return;

  // Retries first: failed invites (a few times, hours apart) and claims left behind by a crashed run.
  const retry = await ReferralInvite.find({
    $or: [
      { status: "failed", attempts: { $lt: MAX_ATTEMPTS }, lastAttemptAt: { $lt: new Date(now.getTime() - RETRY_AFTER_MS) } },
      { status: "sending", sendingSince: { $lt: new Date(now.getTime() - CLAIM_LEASE_MS) } },
    ],
  }).select("referrerEmail").limit(SCAN_BATCH).lean();
  for (const r of retry) {
    const invite = await claimInvite(r.referrerEmail, { now });
    if (!invite) continue;
    const sent = await deliverInvite(invite, settings);
    if (sent.sent) result.invitesSent += 1; else result.invitesFailed += 1;
  }

  // Delivered orders that may be due. A delivery after startFrom means the order was saved after it too.
  const orders = await Order.find({
    status: "Delivered",
    isDeleted: { $ne: true },
    "payment.status": { $ne: "Refunded" },
    updatedAt: { $gte: startFrom },
  }).select("customer shippingAddress.fullName timeline updatedAt createdAt").sort({ createdAt: 1 }).lean();

  const due = new Map();
  for (const o of orders) {
    const email = normalizeEmail(o.customer?.email);
    if (!EMAIL_REGEX.test(email) || due.has(email)) continue;
    const at = deliveredAtOf(o);
    if (at && at >= startFrom && at <= cutoff) due.set(email, o);
  }
  if (due.size === 0) return;
  const known = await ReferralInvite.find({ referrerEmail: { $in: [...due.keys()] } }).select("referrerEmail").lean();
  for (const k of known) due.delete(k.referrerEmail);

  let n = 0;
  for (const [email, order] of due) {
    if (n++ >= SCAN_BATCH) break;
    const invite = await claimInvite(email, { order, allowStatuses: [], now });
    if (!invite) continue;
    const sent = await deliverInvite(invite, settings);
    if (sent.sent) result.invitesSent += 1; else result.invitesFailed += 1;
  }
}

// ─── Conversions and rewards ───────────────────────────────────────────────────

/**
 * Call when an order was created: when it used a referral code, records the conversion (once per order). The
 * referrer's own orders never count. Returns the conversion (plain) or null. Never throws.
 */
export async function recordReferralOrder(order) {
  try {
    const code = String(order?.financials?.promoCode || "").trim().toUpperCase();
    if (!code || !order?._id) return null;
    await dbConnect();
    const discount = await Discount.findOne({ code, source: REFERRAL_SOURCE }).select("code referrerEmail referrerCustomerId").lean();
    if (!discount) return null;
    const friendEmail = normalizeEmail(order.customer?.email);
    if (friendEmail && friendEmail === normalizeEmail(discount.referrerEmail)) return null;
    if (order.customer?.userId && discount.referrerCustomerId && String(order.customer.userId) === String(discount.referrerCustomerId)) return null;
    try {
      await ReferralConversion.updateOne(
        { friendOrderId: order._id },
        {
          $setOnInsert: {
            code: discount.code,
            discountId: discount._id,
            referrerEmail: normalizeEmail(discount.referrerEmail),
            friendOrderId: order._id,
            friendOrderNumber: String(order.orderNumber || ""),
            friendEmail,
            orderTotal: Number(order.financials?.total) || 0,
            status: "pending",
          },
        },
        { upsert: true }
      );
    } catch (err) {
      if (err?.code !== 11000) throw err; // recorded at the same moment by another caller
    }
    return ReferralConversion.findOne({ friendOrderId: order._id }).lean();
  } catch (err) {
    console.error(`[Referral] Could not record order ${order?._id}:`, shortError(err));
    return null;
  }
}

/** Pure: what a pending conversion should become given the friend's order now: 'reward' | 'cancel' | 'wait'. */
export function conversionDecision(order, rewardWhen = "delivered") {
  if (!order || order.isDeleted) return "cancel";
  if (["Cancelled", "Refunded"].includes(order.status)) return "cancel";
  if (order.payment?.status === "Refunded") return "cancel";
  if (order.status === "Delivered") return "reward";
  if (rewardWhen === "paid" && order.payment?.status === "Paid") return "reward";
  return "wait";
}

async function cancelConversion(conversion, note) {
  const r = await ReferralConversion.updateOne({ _id: conversion._id, status: "pending" }, { $set: { status: "cancelled", note } });
  return r.modifiedCount > 0;
}

/** Gives the referrer their reward for this friend order (once: the reward Discount is unique per friend order). */
async function issueReward(conversion, settings, now = new Date()) {
  let reward;
  try {
    reward = await createUniqueDiscount("RWD-", {
      type: "percentage",
      value: settings.referrerPercent,
      usageLimit: 1,
      usagePerUserLimit: 1,
      specificCustomerEmails: [conversion.referrerEmail],
      startDate: new Date(now.getTime() - 60 * 1000),
      ...(settings.rewardValidDays > 0 ? { endDate: new Date(now.getTime() + settings.rewardValidDays * DAY_MS) } : {}),
      isActive: true,
      source: REFERRAL_REWARD_SOURCE,
      referrerEmail: conversion.referrerEmail,
      referralFriendOrderId: conversion.friendOrderId,
      stripeSyncStatus: "unsupported",
    });
  } catch (err) {
    if (err?.code !== 11000) throw err;
    reward = await Discount.findOne({ referralFriendOrderId: conversion.friendOrderId, source: REFERRAL_REWARD_SOURCE });
    if (!reward) throw err;
  }
  const r = await ReferralConversion.updateOne(
    { _id: conversion._id, status: "pending" },
    { $set: { status: "rewarded", rewardDiscountId: reward._id, rewardCode: reward.code, rewardedAt: now } }
  );
  if (r.modifiedCount === 0) {
    const fresh = await ReferralConversion.findById(conversion._id).select("status rewardDiscountId").lean();
    if (fresh?.status === "cancelled") await Discount.updateOne({ _id: reward._id }, { $set: { isActive: false } });
    return false;
  }
  return true;
}

/** Sends the reward email of a rewarded conversion (claimed, so it goes out once). Never throws. */
async function deliverRewardEmail(conversionId, settings, now = new Date()) {
  const stale = new Date(now.getTime() - CLAIM_LEASE_MS);
  const conversion = await ReferralConversion.findOneAndUpdate(
    {
      _id: conversionId, status: "rewarded", rewardEmailSentAt: null,
      $or: [{ rewardEmailSendingSince: null }, { rewardEmailSendingSince: { $lt: stale } }],
    },
    { $set: { rewardEmailSendingSince: now } },
    { returnDocument: "after" }
  ).lean();
  if (!conversion) return false;
  try {
    const [reward, invite] = await Promise.all([
      Discount.findById(conversion.rewardDiscountId).select("code value endDate").lean(),
      ReferralInvite.findOne({ referrerEmail: conversion.referrerEmail }).select("firstName").lean(),
    ]);
    if (!reward) throw new Error("reward code is missing");
    await sendReferralRewardEmail(conversion.referrerEmail, {
      firstName: invite?.firstName || "",
      code: reward.code,
      percent: reward.value,
      expiresAt: reward.endDate || null,
      subject: settings.rewardEmailSubject,
      body: settings.rewardEmailBody,
      design: settings.rewardDesign,
    });
    await ReferralConversion.updateOne(
      { _id: conversion._id },
      { $set: { rewardEmailSentAt: new Date(), rewardEmailSendingSince: null, rewardEmailError: "" }, $inc: { rewardEmailAttempts: 1 } }
    );
    return true;
  } catch (err) {
    await ReferralConversion.updateOne(
      { _id: conversion._id },
      { $set: { rewardEmailSendingSince: null, rewardEmailError: shortError(err) }, $inc: { rewardEmailAttempts: 1 } }
    ).catch(() => {});
    console.error(`[Referral] Reward email for conversion ${conversion._id} could not be sent:`, shortError(err));
    return false;
  }
}

/** Moves one pending conversion on (reward or cancel) from its order's current state. */
async function settleConversion(conversion, order, settings, now, result) {
  const decision = conversionDecision(order, settings.rewardWhen);
  if (decision === "cancel") {
    const note = !order ? "Order was deleted" : order.isDeleted ? "Order was moved to the trash" : order.status === "Cancelled" ? "Order was cancelled" : "Order was refunded";
    if (await cancelConversion(conversion, note)) result.cancelled += 1;
  } else if (decision === "reward") {
    if (await issueReward(conversion, settings, now)) {
      result.rewardsIssued += 1;
      if (isSmtpConfigured()) await deliverRewardEmail(conversion._id, settings, now);
    }
  }
}

/**
 * Call where an order's status changes (optional: runReferralScan picks status changes up anyway).
 * Returns { rewarded, cancelled } for this order. Never throws.
 */
export async function handleReferralOrderStatus(order) {
  const result = { invitesSent: 0, invitesFailed: 0, rewardsIssued: 0, cancelled: 0 };
  try {
    if (!order?._id) return { rewarded: false, cancelled: false };
    await dbConnect();
    const conversion = await ReferralConversion.findOne({ friendOrderId: order._id, status: "pending" }).lean();
    if (conversion) {
      const settings = await getReferralSettings();
      await settleConversion(conversion, order, settings, new Date(), result);
    }
  } catch (err) {
    console.error(`[Referral] Status update for order ${order?._id} failed:`, shortError(err));
  }
  return { rewarded: result.rewardsIssued > 0, cancelled: result.cancelled > 0 };
}

/**
 * One pass of the whole program. Idempotent and safe to run concurrently.
 * Returns { invitesSent, invitesFailed, rewardsIssued, cancelled }.
 */
export async function runReferralScan(now = new Date()) {
  await dbConnect();
  const result = { invitesSent: 0, invitesFailed: 0, rewardsIssued: 0, cancelled: 0 };
  const settings = await getReferralSettings();
  const smtp = isSmtpConfigured();

  // 1. Invites (only while the program is on and email can be sent).
  if (settings.enabled && settings.startFrom && smtp) await scanInvites(settings, now, result);

  // 2. Orders placed with a referral code that were not recorded yet (a missed hook, or an order created elsewhere).
  if (settings.startFrom) {
    const placed = await Order.find({ createdAt: { $gte: new Date(settings.startFrom) }, "financials.promoCode": /^REF-/i })
      .select("_id orderNumber financials.promoCode financials.total customer").lean();
    if (placed.length) {
      const recorded = new Set((await ReferralConversion.find({ friendOrderId: { $in: placed.map((o) => o._id) } }).select("friendOrderId").lean()).map((c) => String(c.friendOrderId)));
      for (const o of placed) if (!recorded.has(String(o._id))) await recordReferralOrder(o);
    }
  }

  // 3. Pending conversions: reward or cancel from the friend's order as it is now. Promises already made are kept
  //    even when the program has been switched off since.
  const pending = await ReferralConversion.find({ status: "pending" }).limit(1000).lean();
  if (pending.length) {
    const orders = await Order.find({ _id: { $in: pending.map((c) => c.friendOrderId) } }).select("status isDeleted payment.status").lean();
    const byId = new Map(orders.map((o) => [String(o._id), o]));
    for (const c of pending) {
      try {
        await settleConversion(c, byId.get(String(c.friendOrderId)) || null, settings, now, result);
      } catch (err) {
        console.error(`[Referral] Conversion ${c._id} could not be settled:`, shortError(err));
      }
    }
  }

  // 4. Reward emails that could not be sent before.
  if (smtp) {
    const unsent = await ReferralConversion.find({
      status: "rewarded", rewardEmailSentAt: null, rewardEmailAttempts: { $lt: MAX_ATTEMPTS },
      updatedAt: { $lt: new Date(now.getTime() - 60 * 1000) },
    }).select("_id").limit(SCAN_BATCH).lean();
    for (const c of unsent) await deliverRewardEmail(c._id, settings, now);
  }
  return result;
}

// ─── Admin helpers ─────────────────────────────────────────────────────────────

/**
 * Pure: the saved settings with an unsaved draft of one email on top (the Edit email design screen tests what is on
 * screen). `draft`: { subject?, heading?, body?, design? }, already checked by the caller.
 */
function withDraft(s, kind, draft) {
  if (!draft) return s;
  const out = { ...s };
  if (kind === "reward") {
    if (typeof draft.subject === "string") out.rewardEmailSubject = draft.subject;
    if (typeof draft.body === "string") out.rewardEmailBody = draft.body;
    if (draft.design) out.rewardDesign = draft.design;
  } else {
    if (typeof draft.subject === "string") out.emailSubject = draft.subject;
    if (typeof draft.heading === "string") out.emailHeading = draft.heading;
    if (typeof draft.body === "string") out.emailBody = draft.body;
    if (draft.design) out.inviteDesign = draft.design;
  }
  return out;
}

/** A sample invite to `toEmail` (sample code, nothing recorded). `draft`: see withDraft. Returns { sent, error? }. */
export async function sendTestInviteEmail(toEmail, draft = null) {
  const to = normalizeEmail(toEmail);
  if (!EMAIL_REGEX.test(to)) return { sent: false, error: "Enter a valid email address." };
  if (!isSmtpConfigured()) return { sent: false, error: "Email sending is not set up (SMTP)." };
  const s = withDraft(await getReferralSettings(), "invite", draft);
  try {
    await sendReferralInviteEmail(to, {
      firstName: "Alex", code: "REF-SAMPLE", friendPercent: s.friendPercent, rewardPercent: s.referrerPercent,
      minPurchase: s.friendMinPurchase, subject: `[Test] ${s.emailSubject}`, heading: s.emailHeading, body: s.emailBody,
      design: s.inviteDesign, test: true,
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, error: shortError(err) };
  }
}

/** A sample reward email to `toEmail` (sample code, nothing recorded). `draft`: see withDraft. Returns { sent, error? }. */
export async function sendTestRewardEmail(toEmail, draft = null) {
  const to = normalizeEmail(toEmail);
  if (!EMAIL_REGEX.test(to)) return { sent: false, error: "Enter a valid email address." };
  if (!isSmtpConfigured()) return { sent: false, error: "Email sending is not set up (SMTP)." };
  const s = withDraft(await getReferralSettings(), "reward", draft);
  try {
    await sendReferralRewardEmail(to, {
      firstName: "Alex", code: "RWD-SAMPLE", percent: s.referrerPercent,
      expiresAt: s.rewardValidDays > 0 ? new Date(Date.now() + s.rewardValidDays * DAY_MS) : null,
      subject: `[Test] ${s.rewardEmailSubject}`, body: s.rewardEmailBody,
      design: s.rewardDesign, test: true,
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, error: shortError(err) };
  }
}

/** Switches one customer's referral code on or off. Returns { ok, code, isActive }; throws (status 404) when unknown. */
export async function setReferralCodeActive(discountId, active) {
  const notFound = () => Object.assign(new Error("Referral code not found."), { status: 404 });
  if (!isObjectId(discountId)) throw notFound();
  await dbConnect();
  const doc = await Discount.findOneAndUpdate(
    { _id: discountId, source: REFERRAL_SOURCE, isDeleted: { $ne: true } },
    { $set: { isActive: active === true } },
    { returnDocument: "after" }
  ).select("code isActive").lean();
  if (!doc) throw notFound();
  return { ok: true, code: doc.code, isActive: doc.isActive };
}

/**
 * The admin page's data. `search` matches email, name, code, order number (case-insensitive, literal text).
 * invites and conversions are both paged by page/limit; total / conversionsTotal are their full counts.
 */
export async function referralOverview({ search = "", page = 1, limit = 20 } = {}) {
  await dbConnect();
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const q = String(search || "").trim().slice(0, 100);
  const rx = q ? new RegExp(escapeRegex(q), "i") : null;
  const inviteFilter = rx ? { $or: [{ referrerEmail: rx }, { firstName: rx }, { code: rx }] } : {};
  const conversionFilter = rx ? { $or: [{ code: rx }, { referrerEmail: rx }, { friendEmail: rx }, { friendOrderNumber: rx }, { rewardCode: rx }] } : {};

  const [invitesSent, invitesFailed, codesUsed, conversionsPending, rewardsIssued, revenue, total, conversionsTotal, inviteDocs, conversionDocs] = await Promise.all([
    ReferralInvite.countDocuments({ status: "sent" }),
    ReferralInvite.countDocuments({ status: "failed" }),
    ReferralConversion.countDocuments({ status: { $ne: "cancelled" } }),
    ReferralConversion.countDocuments({ status: "pending" }),
    ReferralConversion.countDocuments({ status: "rewarded" }),
    ReferralConversion.aggregate([{ $match: { status: { $ne: "cancelled" } } }, { $group: { _id: null, sum: { $sum: "$orderTotal" } } }]),
    ReferralInvite.countDocuments(inviteFilter),
    ReferralConversion.countDocuments(conversionFilter),
    ReferralInvite.find(inviteFilter).sort({ createdAt: -1 }).skip((pg - 1) * lim).limit(lim).lean(),
    ReferralConversion.find(conversionFilter).sort({ createdAt: -1 }).skip((pg - 1) * lim).limit(lim).lean(),
  ]);

  const codes = inviteDocs.map((i) => i.code).filter(Boolean);
  const [usage, discounts] = await Promise.all([
    codes.length
      ? ReferralConversion.aggregate([
        { $match: { code: { $in: codes }, status: { $ne: "cancelled" } } },
        { $group: { _id: "$code", uses: { $sum: 1 }, rewards: { $sum: { $cond: [{ $eq: ["$status", "rewarded"] }, 1, 0] } } } },
      ])
      : [],
    codes.length ? Discount.find({ code: { $in: codes } }).select("code isActive").lean() : [],
  ]);
  const usageByCode = new Map(usage.map((u) => [u._id, u]));
  const activeByCode = new Map(discounts.map((d) => [d.code, d.isActive !== false]));

  return {
    stats: {
      invitesSent, invitesFailed, codesUsed, conversionsPending, rewardsIssued,
      revenueFromReferrals: Math.round((revenue[0]?.sum || 0) * 100) / 100,
    },
    invites: inviteDocs.map((i) => ({
      _id: String(i._id),
      referrerEmail: i.referrerEmail,
      firstName: i.firstName || "",
      code: i.code || "",
      discountId: i.discountId ? String(i.discountId) : null,
      active: i.code ? activeByCode.get(i.code) ?? false : false,
      status: i.status,
      error: i.status === "failed" ? i.error || "" : "",
      attempts: i.attempts || 0,
      sentAt: i.sentAt || null,
      createdAt: i.createdAt,
      uses: usageByCode.get(i.code)?.uses || 0,
      rewards: usageByCode.get(i.code)?.rewards || 0,
    })),
    conversions: conversionDocs.map((c) => ({
      _id: String(c._id),
      code: c.code,
      referrerEmail: c.referrerEmail,
      friendOrderId: String(c.friendOrderId),
      friendOrderNumber: c.friendOrderNumber || "",
      friendEmail: c.friendEmail || "",
      orderTotal: c.orderTotal || 0,
      status: c.status,
      rewardCode: c.rewardCode || "",
      rewardedAt: c.rewardedAt || null,
      rewardEmailSentAt: c.rewardEmailSentAt || null,
      note: c.note || "",
      createdAt: c.createdAt,
    })),
    total,
    conversionsTotal,
    page: pg,
    limit: lim,
  };
}
