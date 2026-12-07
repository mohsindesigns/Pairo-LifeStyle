import dbConnect from "@/lib/db";
import MarketingSettings from "@/models/MarketingSettings";
import SiteConfig from "@/models/SiteConfig";
import { isSmtpConfigured } from "@/lib/email";
import { EMAIL_RE } from "@/models/MarketingContact";

// Email-marketing settings: one document (key "main"), created with defaults on first read.

export const MARKETING_SETTINGS_DEFAULTS = Object.freeze({
  fromName: "PAIRO Lifestyle",
  fromEmail: "",
  replyTo: "",
  physicalAddress: "",
  footerText: "",
  deliveryMode: "sandbox",
  ratePerMinute: 60,
  testRecipients: [],
  doubleOptIn: false,
  defaultUtm: { source: "email", medium: "email" },
  brand: { logoUrl: "", accent: "#4A2E1D", ink: "#4A2E1D", background: "#F3EFE7" },
});

/** Settings keys an admin may change (everything else in a patch is ignored). */
export const EDITABLE_SETTINGS_KEYS = [
  "fromName", "fromEmail", "replyTo", "physicalAddress", "footerText", "deliveryMode",
  "ratePerMinute", "testRecipients", "doubleOptIn", "defaultUtm", "brand",
];

function withDefaults(doc) {
  const d = doc || {};
  const D = MARKETING_SETTINGS_DEFAULTS;
  return {
    _id: d._id,
    key: "main",
    fromName: d.fromName ?? D.fromName,
    fromEmail: d.fromEmail ?? D.fromEmail,
    replyTo: d.replyTo ?? D.replyTo,
    physicalAddress: d.physicalAddress ?? D.physicalAddress,
    footerText: d.footerText ?? D.footerText,
    deliveryMode: d.deliveryMode === "live" ? "live" : "sandbox",
    ratePerMinute: Number.isFinite(d.ratePerMinute) && d.ratePerMinute > 0 ? d.ratePerMinute : D.ratePerMinute,
    testRecipients: Array.isArray(d.testRecipients) ? d.testRecipients : [],
    doubleOptIn: Boolean(d.doubleOptIn),
    defaultUtm: { ...D.defaultUtm, ...(d.defaultUtm || {}) },
    brand: { ...D.brand, ...(d.brand || {}) },
    tick: d.tick || {},
    lastSyncAt: d.lastSyncAt || null,
    updatedAt: d.updatedAt,
    createdAt: d.createdAt,
  };
}

/** The settings as a plain object with every default filled in. Creates the document if missing. */
/**
 * First-run values for Pairo. Pairo already sent abandoned-cart emails through SMTP before these
 * settings existed, so when SMTP is set up and those emails were on, sending starts "live" (not
 * test mode): deploying the reminder emails must not silently stop the store's recovery emails.
 */
async function firstRunValues() {
  try {
    const cfg = await SiteConfig.findOne({ key: "main" }).select("commerce.abandonedCart.enabled").lean();
    const oldEmailsOn = cfg?.commerce?.abandonedCart?.enabled !== false;
    return isSmtpConfigured() && oldEmailsOn ? { deliveryMode: "live" } : {};
  } catch {
    return {};
  }
}

/** The site header logo (Appearance › Header), used in emails until a marketing logo is set. */
async function siteLogo() {
  try {
    const cfg = await SiteConfig.findOne({ key: "main" }).select("headerConfig.logoUrl").lean();
    return String(cfg?.headerConfig?.logoUrl || "").trim();
  } catch {
    return "";
  }
}

export async function getMarketingSettings() {
  const s = await readMarketingSettings();
  if (!s.brand.logoUrl) s.brand = { ...s.brand, logoUrl: await siteLogo() };
  return s;
}

async function readMarketingSettings() {
  await dbConnect();
  let doc = await MarketingSettings.findOne({ key: "main" }).lean();
  if (!doc) {
    try {
      doc = await MarketingSettings.findOneAndUpdate(
        { key: "main" },
        { $setOnInsert: { key: "main", ...(await firstRunValues()) } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      ).lean();
    } catch (err) {
      if (err?.code !== 11000) throw err;
      doc = await MarketingSettings.findOne({ key: "main" }).lean();
    }
  }
  return withDefaults(doc);
}

function badRequest(message, details) {
  const err = new Error(message);
  err.status = 400;
  if (details) err.details = details;
  return err;
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function cleanString(v, field, max, errors) {
  if (v === null || v === undefined) return "";
  if (typeof v !== "string") {
    errors.push(`${field} must be text`);
    return undefined;
  }
  const s = v.trim();
  if (s.length > max) {
    errors.push(`${field} must be at most ${max} characters`);
    return undefined;
  }
  return s;
}

function isSafeUrlOrPath(v) {
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validates and normalises a settings patch. Returns { set, ignored } where `set` is a flat
 * Mongo $set object. Throws a 400 error listing every problem.
 */
export function validateSettingsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw badRequest("Settings must be a JSON object");
  const errors = [];
  const set = {};
  const ignored = Object.keys(patch).filter((k) => !EDITABLE_SETTINGS_KEYS.includes(k));

  const str = (key, max) => {
    if (!(key in patch)) return;
    const v = cleanString(patch[key], key, max, errors);
    if (v !== undefined) set[key] = v;
  };
  str("fromName", 120);
  str("physicalAddress", 500);
  str("footerText", 1000);
  if ("fromName" in set && !set.fromName) errors.push("fromName cannot be empty");

  for (const key of ["fromEmail", "replyTo"]) {
    if (!(key in patch)) continue;
    const v = cleanString(patch[key], key, 254, errors);
    if (v === undefined) continue;
    const lower = v.toLowerCase();
    if (lower && !EMAIL_RE.test(lower)) errors.push(`${key} is not a valid email address`);
    else set[key] = lower;
  }

  if ("deliveryMode" in patch) {
    if (patch.deliveryMode === "sandbox" || patch.deliveryMode === "live") set.deliveryMode = patch.deliveryMode;
    else errors.push('deliveryMode must be "sandbox" or "live"');
  }

  if ("ratePerMinute" in patch) {
    const n = Number(patch.ratePerMinute);
    if (!Number.isInteger(n) || n < 1 || n > 1000) errors.push("ratePerMinute must be a whole number from 1 to 1000");
    else set.ratePerMinute = n;
  }

  if ("doubleOptIn" in patch) {
    if (typeof patch.doubleOptIn !== "boolean") errors.push("doubleOptIn must be true or false");
    else set.doubleOptIn = patch.doubleOptIn;
  }

  if ("testRecipients" in patch) {
    let list = patch.testRecipients;
    if (typeof list === "string") list = list.split(/[\s,;]+/);
    if (!Array.isArray(list)) errors.push("testRecipients must be a list of email addresses");
    else {
      const clean = [...new Set(list.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().toLowerCase()))];
      const bad = clean.filter((x) => x.length > 254 || !EMAIL_RE.test(x));
      if (bad.length) errors.push(`testRecipients has invalid addresses: ${bad.slice(0, 5).join(", ")}`);
      else if (clean.length > 10) errors.push("testRecipients can hold at most 10 addresses");
      else set.testRecipients = clean;
    }
  }

  if ("defaultUtm" in patch) {
    const u = patch.defaultUtm;
    if (!u || typeof u !== "object" || Array.isArray(u)) errors.push("defaultUtm must be an object");
    else {
      for (const k of ["source", "medium"]) {
        if (!(k in u)) continue;
        const v = cleanString(u[k], `defaultUtm.${k}`, 100, errors);
        if (v === undefined) continue;
        if (v && !/^[\w.\-+ ]+$/.test(v)) errors.push(`defaultUtm.${k} may only contain letters, numbers, spaces and . - _ +`);
        else set[`defaultUtm.${k}`] = v;
      }
    }
  }

  if ("brand" in patch) {
    const b = patch.brand;
    if (!b || typeof b !== "object" || Array.isArray(b)) errors.push("brand must be an object");
    else {
      if ("logoUrl" in b) {
        const v = cleanString(b.logoUrl, "brand.logoUrl", 1000, errors);
        if (v !== undefined) {
          if (v && !isSafeUrlOrPath(v)) errors.push("brand.logoUrl must be a site path (/...) or an http(s) URL");
          else set["brand.logoUrl"] = v;
        }
      }
      for (const k of ["accent", "ink", "background"]) {
        if (!(k in b)) continue;
        if (typeof b[k] !== "string" || !HEX_RE.test(b[k].trim())) errors.push(`brand.${k} must be a hex colour like #4A2E1D`);
        else set[`brand.${k}`] = b[k].trim().toLowerCase();
      }
    }
  }

  if (errors.length) throw badRequest(errors.join("; "), errors);
  return { set, ignored };
}

/**
 * What is missing before live sending can be switched on (empty array = ready). Pass the merged
 * settings that would be in effect.
 */
export function liveModeBlockers(settings) {
  const missing = [];
  if (!isSmtpConfigured()) {
    missing.push("SMTP is not configured on the server (set EMAIL_SERVER, EMAIL_USER and EMAIL_PASS, or AWS SES credentials, in the deployment environment)");
  }
  if (!String(settings?.physicalAddress || "").trim()) {
    missing.push("A physical mailing address is required in every marketing email (CAN-SPAM); add it under Sender details");
  }
  return missing;
}

/**
 * Applies a validated patch. Refuses deliveryMode "live" (409) while SMTP or the physical address
 * is missing, and refuses clearing the physical address while live. Returns the new settings.
 */
export async function updateMarketingSettings(patch, { staffId, allowNoAddress = false } = {}) {
  const { set, ignored } = validateSettingsPatch(patch);
  const current = await getMarketingSettings();
  const next = { ...current, ...Object.fromEntries(Object.entries(set).filter(([k]) => !k.includes("."))) };

  if (next.deliveryMode === "live") {
    const missing = liveModeBlockers(allowNoAddress ? { ...next, physicalAddress: next.physicalAddress || "-" } : next);
    if (missing.length) {
      const err = new Error(`Live sending cannot be switched on yet: ${missing.join("; ")}.`);
      err.status = 409;
      err.details = missing;
      throw err;
    }
  }

  if (staffId && /^[a-f0-9]{24}$/i.test(String(staffId))) set.updatedBy = String(staffId);
  await dbConnect();
  const doc = await MarketingSettings.findOneAndUpdate(
    { key: "main" },
    { $set: set, $setOnInsert: { key: "main" } },
    { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true }
  ).lean();
  const settings = withDefaults(doc);
  settings.ignoredKeys = ignored;
  return settings;
}

/** Records the outcome of the last marketing tick (best effort, never throws). */
export async function recordTick(result) {
  try {
    await dbConnect();
    await MarketingSettings.updateOne(
      { key: "main" },
      { $set: { "tick.lastRunAt": new Date(), "tick.lastResult": result } },
      { upsert: true, timestamps: false }
    );
  } catch {
    // bookkeeping only
  }
}

/** Records that a contact back-fill (syncAllContacts) just ran. Returns the time, or null on failure. */
export async function markSyncRun(at = new Date()) {
  try {
    await dbConnect();
    const when = at instanceof Date && !Number.isNaN(at.getTime()) ? at : new Date();
    await MarketingSettings.updateOne({ key: "main" }, { $set: { lastSyncAt: when } }, { upsert: true, timestamps: false });
    return when;
  } catch (err) {
    console.error("[marketing] markSyncRun failed:", err?.message || err);
    return null;
  }
}
