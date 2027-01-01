import { badRequest } from "./http";

// What the owner may change, with the type check done here (the service checks ranges again and
// sets startFrom / updatedBy itself: they can never be sent).
const NUMBER_FIELDS = {
  delayDays: { min: 1, max: 365, int: true },
  friendPercent: { min: 1, max: 90, int: true },
  referrerPercent: { min: 1, max: 90, int: true },
  rewardValidDays: { min: 0, max: 3650, int: true },
  friendMinPurchase: { min: 0, max: 1_000_000, int: false },
};
const TEXT_FIELDS = {
  emailSubject: 200,
  emailHeading: 200,
  emailBody: 5000,
  rewardEmailSubject: 200,
  rewardEmailBody: 5000,
};
const REWARD_WHEN = ["delivered", "paid"];
// The look of each email (Edit email design); fully checked by the service (src/lib/referrals/designs.js).
export const DESIGN_FIELDS = ["inviteDesign", "rewardDesign"];
export const ALLOWED_FIELDS = ["enabled", "rewardWhen", ...Object.keys(NUMBER_FIELDS), ...Object.keys(TEXT_FIELDS), ...DESIGN_FIELDS];

const LABELS = {
  delayDays: "Days to wait",
  friendPercent: "Friend's discount",
  referrerPercent: "Your customer's reward",
  rewardValidDays: "Reward valid for",
  friendMinPurchase: "Friend's minimum order",
};

/** The allowed fields of `body`, type-checked; throws a 400 with a plain message on bad input. */
export function cleanSettingsPatch(body) {
  const patch = {};
  for (const key of ALLOWED_FIELDS) {
    if (!(key in body) || body[key] === undefined) continue;
    const v = body[key];
    if (key === "enabled") {
      if (typeof v !== "boolean") throw badRequest("The on/off switch must be on or off.");
      patch.enabled = v;
    } else if (key === "rewardWhen") {
      if (!REWARD_WHEN.includes(v)) throw badRequest("Choose when the reward is given: when the friend's order is delivered or paid.");
      patch.rewardWhen = v;
    } else if (key in NUMBER_FIELDS) {
      const rule = NUMBER_FIELDS[key];
      const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
      if (typeof n !== "number" || !Number.isFinite(n) || (rule.int && !Number.isInteger(n)) || n < rule.min || n > rule.max) {
        throw badRequest(`${LABELS[key]} must be a ${rule.int ? "whole " : ""}number from ${rule.min} to ${rule.max}.`);
      }
      patch[key] = n;
    } else if (DESIGN_FIELDS.includes(key)) {
      if (!v || typeof v !== "object" || Array.isArray(v)) throw badRequest("The email design must be an object.");
      patch[key] = v;
    } else if (key in TEXT_FIELDS) {
      if (typeof v !== "string") throw badRequest("Email texts must be text.");
      if (v.length > TEXT_FIELDS[key]) throw badRequest(`An email text is too long (at most ${TEXT_FIELDS[key]} characters).`);
      patch[key] = v;
    }
  }
  return patch;
}

const SETTINGS_OUT = ["enabled", "startFrom", ...ALLOWED_FIELDS.filter((k) => k !== "enabled"), "updatedAt"];
export function pickSettings(s) {
  const out = {};
  for (const k of SETTINGS_OUT) if (s && s[k] !== undefined) out[k] = s[k];
  return out;
}

/** The settings for the audit log: each design as its mode only (the blocks / HTML are far too big to log). */
export function auditSettings(s) {
  const out = { ...s };
  for (const k of DESIGN_FIELDS) if (out[k]) out[k] = { mode: out[k].mode };
  return out;
}

const INVITE_OUT = ["_id", "referrerEmail", "firstName", "code", "discountId", "sourceOrderId", "sourceOrderNumber", "status", "error", "sentAt", "createdAt", "uses", "rewards", "active"];
const CONVERSION_OUT = ["_id", "code", "referrerEmail", "friendOrderId", "friendOrderNumber", "friendEmail", "orderTotal", "status", "rewardCode", "rewardedAt", "rewardEmailSentAt", "note", "createdAt"];
const pick = (row, keys) => {
  const out = {};
  for (const k of keys) if (row?.[k] !== undefined) out[k] = row[k];
  return out;
};

export function pickOverview(o) {
  const stats = o?.stats || {};
  return {
    stats: {
      invitesSent: stats.invitesSent ?? 0,
      codesUsed: stats.codesUsed ?? 0,
      conversionsPending: stats.conversionsPending ?? 0,
      rewardsIssued: stats.rewardsIssued ?? 0,
      revenueFromReferrals: stats.revenueFromReferrals ?? 0,
    },
    invites: (Array.isArray(o?.invites) ? o.invites : []).map((r) => {
      const row = pick(r, INVITE_OUT);
      // Whether the referral code can still be used (the service may name it either way).
      if (row.active === undefined && r?.codeActive !== undefined) row.active = r.codeActive;
      if (row.uses === undefined && r?.usedCount !== undefined) row.uses = r.usedCount;
      return row;
    }),
    conversions: (Array.isArray(o?.conversions) ? o.conversions : []).map((r) => pick(r, CONVERSION_OUT)),
    total: Number(o?.total) || 0,
    conversionsTotal: Number(o?.conversionsTotal ?? o?.conversions?.length) || 0,
  };
}

