import dbConnect from "@/lib/db";
import CartReminder from "@/models/CartReminder";
import CartReminderSettings from "@/models/CartReminderSettings";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { getFromAddress, isSmtpConfigured } from "@/lib/email";
import { getAbandonedCartSettings } from "@/lib/abandonedCartSettings";
import { SEED_REMINDERS, seedDocument } from "./content";

// Settings of the abandoned-cart reminder emails (one document, key "main") and the one-time
// creation of the three starter emails.

export const CHECK_INTERVAL_MINUTES = 5; // src/lib/abandonedCartScheduler.js

export const SETTINGS_DEFAULTS = Object.freeze({
  enabled: false,
  idleMinutes: 60,
  audience: "everyone",
  frequency: { count: 1, days: 7 },
  stopAfterDays: 7,
  exclude: [],
});

function withDefaults(d = {}) {
  const D = SETTINGS_DEFAULTS;
  const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : fallback);
  return {
    enabled: Boolean(d.enabled),
    idleMinutes: num(d.idleMinutes, D.idleMinutes),
    audience: d.audience === "opted_in" ? "opted_in" : "everyone",
    frequency: { count: num(d.frequency?.count, D.frequency.count), days: num(d.frequency?.days, D.frequency.days) },
    stopAfterDays: num(d.stopAfterDays, D.stopAfterDays),
    exclude: Array.isArray(d.exclude) ? d.exclude : [],
    seeded: Boolean(d.seeded),
    lastRun: d.lastRun?.at ? d.lastRun : null,
    updatedAt: d.updatedAt,
  };
}

/**
 * First-run values from Pairo's earlier recovery-email settings (SiteConfig.commerce.abandonedCart:
 * on/off, quiet time, maximum cart age), so the switch to the reminder sequence keeps them.
 */
async function firstRunValues() {
  try {
    const old = await getAbandonedCartSettings();
    return {
      enabled: Boolean(old.enabled),
      idleMinutes: Math.max(5, Math.min(10080, Number(old.idleMinutes) || SETTINGS_DEFAULTS.idleMinutes)),
      stopAfterDays: Math.max(1, Math.min(90, Math.ceil((Number(old.maxAgeHours) || 72) / 24))),
    };
  } catch {
    return {};
  }
}

export async function getCartReminderSettings() {
  await dbConnect();
  let doc = await CartReminderSettings.findOne({ key: "main" }).lean();
  if (!doc) {
    try {
      doc = await CartReminderSettings.findOneAndUpdate(
        { key: "main" },
        { $setOnInsert: { key: "main", ...(await firstRunValues()) } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      ).lean();
    } catch (err) {
      if (err?.code !== 11000) throw err;
      doc = await CartReminderSettings.findOne({ key: "main" }).lean();
    }
  }
  return withDefaults(doc);
}

function bad(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

const intIn = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
};

/** Validates a patch from the Settings tab and saves it. Returns the saved settings. */
export async function updateCartReminderSettings(patch) {
  if (!patch || typeof patch !== "object") throw bad("Settings must be a JSON object.");
  const set = {};
  if ("enabled" in patch) set.enabled = Boolean(patch.enabled);
  if ("idleMinutes" in patch) set.idleMinutes = intIn(patch.idleMinutes, 5, 10080, "“A cart counts as left after”");
  if ("audience" in patch) {
    if (!["everyone", "opted_in"].includes(patch.audience)) throw bad("Choose who receives emails.");
    set.audience = patch.audience;
  }
  if ("frequency" in patch) {
    set["frequency.count"] = intIn(patch.frequency?.count, 1, 50, "The number of reminder sequences");
    set["frequency.days"] = intIn(patch.frequency?.days, 1, 365, "The number of days");
  }
  if ("stopAfterDays" in patch) set.stopAfterDays = intIn(patch.stopAfterDays, 1, 90, "“Stop after”");
  if ("exclude" in patch) {
    const raw = Array.isArray(patch.exclude) ? patch.exclude : String(patch.exclude || "").split(/\r?\n/);
    const list = [...new Set(raw.map((s) => String(s).trim().toLowerCase()).filter(Boolean))];
    const badLine = list.find((s) => !/^(@[a-z0-9.-]+\.[a-z]{2,}|[^\s@]+@[^\s@]+\.[^\s@]{2,})$/.test(s));
    if (badLine) throw bad(`“${badLine}” is not an email address or @domain.`);
    if (list.length > 1000) throw bad("Exclude at most 1000 addresses or domains.");
    set.exclude = list;
  }
  await getCartReminderSettings();
  await CartReminderSettings.updateOne({ key: "main" }, { $set: set });
  return getCartReminderSettings();
}

/** True when the address is on the Exclude list (exact address or @domain). */
export function isExcluded(email, exclude) {
  const e = String(email || "").toLowerCase().trim();
  const domain = e.slice(e.lastIndexOf("@"));
  return (exclude || []).some((x) => (x.startsWith("@") ? domain === x || e.endsWith(x.replace(/^@/, ".")) : e === x));
}

/**
 * Creates the three starter emails the first time (idempotent, safe to run concurrently). Once
 * they were created, deleting them never brings them back.
 */
export async function ensureSeeded() {
  await dbConnect();
  const s = await getCartReminderSettings();
  if (s.seeded) return false;
  for (const seed of SEED_REMINDERS) {
    try {
      await CartReminder.updateOne({ seedKey: seed.seedKey }, { $setOnInsert: seedDocument(seed) }, { upsert: true });
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  await CartReminderSettings.updateOne({ key: "main" }, { $set: { seeded: true } });
  return true;
}

/** Facts the admin notices need: master switch, delivery mode, last check, sender, address. */
export async function sendingStatus(settings) {
  const s = settings || (await getCartReminderSettings());
  const mkt = await getMarketingSettings();
  const fromName = String(mkt.fromName || "").trim() || "PAIRO Lifestyle";
  let fromEmail = String(mkt.fromEmail || "").trim();
  if (!fromEmail) {
    const m = getFromAddress(fromName).match(/<([^>]+)>/);
    fromEmail = m ? m[1] : "";
  }
  return {
    enabled: s.enabled,
    deliveryMode: mkt.deliveryMode,
    smtpConfigured: isSmtpConfigured(),
    addressMissing: !String(mkt.physicalAddress || "").trim(),
    lastRunAt: s.lastRun?.at || null,
    checkIntervalMinutes: CHECK_INTERVAL_MINUTES,
    sendFrom: `${fromName} <${fromEmail}>`,
  };
}
