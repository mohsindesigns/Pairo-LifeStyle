import crypto, { randomInt } from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import SignupForm from "@/models/SignupForm";
import SignupFormStat from "@/models/SignupFormStat";
import FormSignup from "@/models/FormSignup";
import SiteConfig from "@/models/SiteConfig";
import Discount from "@/models/Discount";
import { personalCodeBase } from "@/lib/abandonedCartService";
import { OPT_IN_TEXT } from "@/lib/marketing/consent-text";
import { LEGACY_POPUP_KEY, mapLegacyPopupToForm, FLOATING_TYPES } from "./defaults";
import { sanitizeFormHtml } from "./html";
import { consentBlockOf, normalizeFormBlocks } from "./blocks";

// Server side of sign-up forms: the one-time migration of the old storefront popup, the public
// (storefront) shape of a form, daily view / sign-up counters, reward codes, double opt-in tokens
// and the work done after a sign-up (contact, lists, tags, automation, team email).

// ── migration ──────────────────────────────────────────────────────────────────────────────────

function legacyPopupHasContent(p) {
  if (!p) return false;
  if (p.enabled) return true;
  if (p.kind === "newsletter") return true;
  return ["bannerUrl", "badgeText", "title", "description", "buttonLabel", "buttonLink"].some((k) => String(p[k] || "").trim());
}

/**
 * Turns the old Settings › General › Popup (SiteConfig.popup) into the first sign-up form, once.
 * Idempotent: SiteConfig.signupFormsMigratedAt marks it done (so deleting that form later does not
 * bring it back) and the form carries a unique legacyKey (so two concurrent first loads create one).
 * A popup that was never set up creates nothing. `config` (optional) is an already loaded SiteConfig.
 */
export async function ensureLegacyPopupMigrated(config) {
  try {
    await dbConnect();
    const cfg = config !== undefined ? config : await SiteConfig.findOne({ key: "main" }).select("popup signupFormsMigratedAt").lean();
    if (!cfg || cfg.signupFormsMigratedAt) return { migrated: false };
    let created = false;
    if (legacyPopupHasContent(cfg.popup) && !(await SignupForm.exists({ legacyKey: LEGACY_POPUP_KEY }))) {
      try {
        await SignupForm.create({ ...mapLegacyPopupToForm(cfg.popup), legacyKey: LEGACY_POPUP_KEY });
        created = true;
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    await SiteConfig.updateOne({ key: "main" }, { $set: { signupFormsMigratedAt: new Date() } }, { strict: false });
    return { migrated: true, created };
  } catch (err) {
    console.error("[signup-forms] popup migration failed:", err?.message || err);
    return { migrated: false, error: err?.message };
  }
}

// ── storefront shape ───────────────────────────────────────────────────────────────────────────

/** Whether signing up can give a code: a chosen coupon, or a personal code worth something. */
export function formHasReward(form) {
  const r = form?.afterSignup?.reward || {};
  if (r.mode === "coupon") return Boolean(r.couponId);
  if (r.mode === "personal") return Number(r.personal?.amount) > 0;
  return false;
}

/** What the shop may see of a form: no lists, tags, automations, team emails or coupon ids. */
export function publicForm(doc) {
  if (!doc) return null;
  const a = doc.afterSignup || {};
  const kind = doc.kind || "signup";
  // An announcement always shows its visual content; the drag & drop / HTML content it keeps for
  // when it is a sign-up form again is not sent.
  const mode = kind === "announcement" ? "visual" : doc.contentMode || "visual";
  const updated = doc.updatedAt ? new Date(doc.updatedAt) : null;
  return {
    _id: String(doc._id),
    name: doc.name,
    status: doc.status,
    type: doc.type,
    kind,
    contentMode: mode,
    visual: doc.visual || {},
    announcement: doc.announcement || {},
    html: mode === "html" ? sanitizeFormHtml(doc.html || "") : "",
    blocks: mode === "blocks" ? normalizeFormBlocks(doc.blocks) : null,
    rules: doc.rules || {},
    afterSignup: {
      success: a.success || {},
      doubleOptIn: Boolean(a.doubleOptIn),
      hasReward: formHasReward(doc),
    },
    // Breaks priority ties on the storefront: the most recently saved form wins (rules.js).
    updatedAt: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : null,
  };
}

/** Every live form, ready for the storefront (the root layout puts them in the site data). */
export async function liveFormsForSite() {
  await dbConnect();
  const docs = await SignupForm.find({ status: "live", isDeleted: { $ne: true } })
    .select("name status type kind contentMode visual announcement html blocks rules afterSignup updatedAt")
    .sort({ updatedAt: -1 })
    .limit(100)
    .maxTimeMS(4000)
    .lean();
  const now = Date.now();
  return docs
    .filter((d) => !(FLOATING_TYPES.includes(d.type) && d.rules?.endAt && new Date(d.rules.endAt).getTime() < now))
    .map(publicForm);
}

// ── counters ───────────────────────────────────────────────────────────────────────────────────

export function dayKey(date = new Date()) {
  return new Date(date).toISOString().slice(0, 10);
}

export async function bumpFormStat(formId, field, by = 1) {
  if (!["views", "signups"].includes(field) || !mongoose.isValidObjectId(String(formId))) return;
  await dbConnect();
  await SignupFormStat.updateOne(
    { formId: new mongoose.Types.ObjectId(String(formId)), day: dayKey() },
    { $inc: { [field]: by } },
    { upsert: true }
  );
}

/** { [formId]: { views, signups } } over the last `days` days (today included). */
export async function statsByForm(days = 30) {
  await dbConnect();
  const from = dayKey(new Date(Date.now() - (days - 1) * 86_400_000));
  const rows = await SignupFormStat.aggregate([
    { $match: { day: { $gte: from } } },
    { $group: { _id: "$formId", views: { $sum: "$views" }, signups: { $sum: "$signups" } } },
  ]);
  const out = {};
  for (const r of rows) out[String(r._id)] = { views: r.views || 0, signups: r.signups || 0 };
  return out;
}

/** List-page tiles from statsByForm and the forms. */
export function summariseStats(forms, stats) {
  let views = 0;
  let signups = 0;
  let best = null;
  for (const f of forms) {
    const s = stats[String(f._id)] || { views: 0, signups: 0 };
    views += s.views;
    signups += s.signups;
    const rate = s.views ? s.signups / s.views : 0;
    if (s.signups > 0 && (!best || s.signups > best.signups || (s.signups === best.signups && rate > best.rate))) {
      best = { _id: String(f._id), name: f.name, signups: s.signups, rate };
    }
  }
  return { views, signups, rate: views ? signups / views : 0, best };
}

// ── double opt-in tokens ───────────────────────────────────────────────────────────────────────

const CONFIRM_DAYS = 7;

function secret() {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET is not set; cannot sign confirmation links");
  return s;
}

function sign(payload) {
  return crypto.createHmac("sha256", secret()).update(`signup-confirm\n${payload}`).digest("base64url");
}

/** "<signupId>.<expiry ms>.<hmac>" */
export function makeConfirmToken(signupId, now = Date.now()) {
  const payload = `${String(signupId)}.${now + CONFIRM_DAYS * 86_400_000}`;
  return `${payload}.${sign(payload)}`;
}

/** The sign-up id when the token is genuine and not expired, else null. Never throws. */
export function readConfirmToken(token, now = Date.now()) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const [id, exp, sig] = parts;
    if (!/^[0-9a-f]{24}$/i.test(id) || !/^\d{10,16}$/.test(exp)) return null;
    const expected = Buffer.from(sign(`${id}.${exp}`));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
    if (Number(exp) < now) return null;
    return id;
  } catch {
    return null;
  }
}

/**
 * Where a confirmed double opt-in sign-up is sent when the form redirects: a page of this shop only
 * ("/welcome", never "//other.site"), percent-encoded for the Location header, with the reward code
 * as ?code= (as the form itself does after a sign-up). "" when the address is not a shop page.
 */
export function confirmRedirectPath(redirectUrl, code = "") {
  const value = String(redirectUrl || "").trim();
  if (!value.startsWith("/")) return "";
  const BASE = "https://shop.invalid";
  try {
    const u = new URL(value, BASE);
    if (u.origin !== BASE) return ""; // "//other.site", "/\other.site"
    if (code) u.searchParams.set("code", code);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return "";
  }
}

export function storeBaseUrl() {
  return String(process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || "https://pairolifestyle.com").replace(/\/+$/, "");
}

// ── rewards ────────────────────────────────────────────────────────────────────────────────────

export const SIGNUP_CODE_SOURCE = "signup-form";
const RANDOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomSuffix = (n) => Array.from({ length: n }, () => RANDOM_ALPHABET[randomInt(RANDOM_ALPHABET.length)]).join("");

/** A personal one-time code like SARAH10 (10% off) or SARAH5OFF ($5 off), locked to the email. */
async function createPersonalCode({ email, firstName, personal }) {
  const fixed = personal?.type === "fixed";
  const amount = Math.max(0, Number(personal?.amount) || 0);
  const days = Math.max(1, Number(personal?.expiresDays) || 14);
  const base = `${personalCodeBase({ contact: { firstName } }, email)}${Math.round(amount)}${fixed ? "OFF" : ""}`;
  const suffixes = ["", ..."ABCDEFGHJKLMNPQRSTUVWXYZ".split(""), ...Array.from({ length: 30 }, () => randomSuffix(2)), ...Array.from({ length: 30 }, () => randomSuffix(3))];
  for (const suffix of suffixes) {
    const code = base + suffix;
    try {
      await Discount.create({
        code,
        type: fixed ? "fixed" : "percentage",
        value: amount,
        minPurchase: Math.max(0, Number(personal?.minOrder) || 0),
        startDate: new Date(Date.now() - 60_000),
        endDate: new Date(Date.now() + days * 86_400_000),
        usageLimit: 1,
        usagePerUserLimit: 1,
        specificCustomerEmails: [email],
        // Customer-specific codes cannot be represented in Stripe (same as the cart-reminder codes).
        stripeSyncStatus: "unsupported",
        source: SIGNUP_CODE_SOURCE,
        isActive: true,
      });
      return code;
    } catch (err) {
      if (err?.code === 11000) continue;
      throw err;
    }
  }
  throw new Error("Could not create a unique discount code");
}

/**
 * The code to show / send after a sign-up, or "" (no reward, coupon gone). The same person signing
 * up again through the same form gets the code they were already given, not a new one.
 */
export async function rewardCodeFor(form, { email, firstName, previousCode } = {}) {
  const reward = form?.afterSignup?.reward || {};
  if (reward.mode === "coupon" && reward.couponId && mongoose.isValidObjectId(reward.couponId)) {
    const c = await Discount.findOne({ _id: reward.couponId, isActive: true, isDeleted: { $ne: true } }).select("code endDate usageLimit usageCount").lean();
    if (!c) return "";
    if (c.endDate && new Date(c.endDate) < new Date()) return "";
    if (c.usageLimit && (c.usageCount || 0) >= c.usageLimit) return "";
    return c.code;
  }
  if (reward.mode === "personal") {
    // A 0 % / 0 off code is worth nothing: none is made (the form then shows no code).
    if (!(Number(reward.personal?.amount) > 0)) return "";
    if (previousCode) {
      const still = await Discount.exists({ code: previousCode, source: SIGNUP_CODE_SOURCE, isActive: true, isDeleted: { $ne: true } });
      if (still) return previousCode;
    }
    return createPersonalCode({ email, firstName, personal: reward.personal || {} });
  }
  return "";
}

// ── sign-up ────────────────────────────────────────────────────────────────────────────────────

/**
 * The consent wording recorded on the contact: the form's own wording (what they saw), plus the form.
 * Drag & drop forms record their consent block's wording when its box was ticked (or when it is
 * shown as text only); otherwise the standard newsletter wording, as for forms without any.
 */
export function consentTextFor(form, { consentChecked = false } = {}) {
  let shown = OPT_IN_TEXT.newsletter;
  if (form?.contentMode === "blocks") {
    const c = consentBlockOf(form.blocks);
    const wording = String(c?.props?.text || "").trim();
    if (c && wording && (c.props.checkbox === false || consentChecked)) shown = wording;
  } else if (form?.contentMode !== "html" && String(form?.visual?.consentText || "").trim()) {
    shown = String(form.visual.consentText).trim();
  }
  return `${shown} (${String(form?.name || "Sign-up form").slice(0, 120)})`.slice(0, 1000);
}

export function sourceLabelFor(form) {
  const name = String(form?.afterSignup?.sourceName || "").trim() || String(form?.name || "Sign-up form").trim();
  return `Newsletter form (${name})`.slice(0, 300);
}

/**
 * Everything after a confirmed sign-up, run after the response (scheduleCapture): the contact
 * (subscribed, consent = the form's wording; re-subscribes someone who unsubscribed, as the
 * newsletter form always did), its lists and tags, the chosen automation and the team email.
 */
export async function afterSignupTasks(form, signup) {
  const { captureContact, addToList } = await import("@/lib/marketing/contacts");
  const a = form.afterSignup || {};
  const r = await captureContact({
    email: signup.email,
    firstName: signup.firstName,
    phone: signup.phone,
    source: { type: "newsletter", refId: String(signup._id), label: sourceLabelFor(form) },
    consent: { method: "newsletter_form", text: signup.consentText || consentTextFor(form), ip: signup.ip || undefined },
    tags: a.tags || [],
  });
  const contactId = r?.contact?._id;
  if (contactId) {
    for (const listId of a.lists || []) {
      try {
        await addToList([String(contactId)], listId);
      } catch (err) {
        console.error(`[signup-forms] adding to list ${listId} failed:`, err?.message || err);
      }
    }
    if (a.automationId) {
      try {
        const EmailAutomation = (await import("@/models/EmailAutomation")).default;
        const flow = await EmailAutomation.findById(a.automationId).select("status").lean();
        if (flow?.status === "active") {
          const { enrollContacts } = await import("@/lib/marketing/automations");
          await enrollContacts(a.automationId, { contactIds: [String(contactId)] });
        }
      } catch (err) {
        console.error("[signup-forms] starting the automation failed:", err?.message || err);
      }
    }
  }
  if (a.notifyEmail) {
    try {
      const { sendSignupTeamNotification } = await import("@/lib/email");
      await sendSignupTeamNotification({ to: a.notifyEmail, formName: form.name, email: signup.email, firstName: signup.firstName, phone: signup.phone, rewardCode: signup.rewardCode });
    } catch (err) {
      console.error("[signup-forms] team notification failed:", err?.message || err);
    }
  }
}

/** Loads a live (or, for confirmations, any non-deleted) form by id. */
export async function loadForm(id, { liveOnly = true } = {}) {
  if (!mongoose.isValidObjectId(String(id || ""))) return null;
  await dbConnect();
  const q = { _id: id, isDeleted: { $ne: true } };
  if (liveOnly) q.status = "live";
  return SignupForm.findOne(q).lean();
}

export { FormSignup };
