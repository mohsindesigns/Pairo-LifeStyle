// Refer a Friend email designs (Marketing › Refer a Friend › Edit email design). Client-safe: no database, no Node
// APIs (the admin screens import it too).
//
// Each of the two emails (the invite and the reward) has a design:
//   { mode: "classic" | "visual" | "html", preheader, blocks, design, html }
// "classic" is the built-in email made from the plain-text heading / body (src/lib/email.js). "visual" is the email
// builder (the same one as campaigns and abandoned-cart reminders), "html" is hand-written HTML sent as written.
// Both carry {{merge_tags}}, filled in per customer by src/lib/referrals/design.js.

import { normalizeBlocks } from "@/components/admin/marketing/builder/blocks";

export const DESIGN_MODES = ["classic", "visual", "html"];
export const EMAIL_KINDS = ["invite", "reward"];
export const MAX_DESIGN_HTML_BYTES = 290 * 1024;
export const MAX_DESIGN_BLOCKS = 200;

export const DEFAULT_DESIGN = Object.freeze({ mode: "classic", preheader: "", blocks: [], design: {}, html: "" });

/** True when the email is sent from a builder / HTML design instead of the classic email. */
export function isCustomDesign(d) {
  return Boolean(d && (d.mode === "visual" || d.mode === "html"));
}

const utf8Bytes = (s) => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s).length : String(s).length);

/**
 * Pure: a design as sent by the admin page -> { value, error }. Only the known fields are kept; blocks go through the
 * builder's own normalizeBlocks (unknown block types dropped, footer added).
 */
export function cleanReferralDesign(input, label = "Email design") {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: `${label} must be an object.` };
  const mode = DESIGN_MODES.includes(input.mode) ? input.mode : null;
  if (!mode) return { error: `${label}: choose Classic, Visual builder or HTML code.` };
  const html = typeof input.html === "string" ? input.html : "";
  if (utf8Bytes(html) > MAX_DESIGN_HTML_BYTES) return { error: `${label}: the HTML is larger than 290 KB.` };
  if (mode === "html" && !html.trim()) return { error: `${label}: the HTML code is empty.` };
  if (input.blocks !== undefined && !Array.isArray(input.blocks)) return { error: `${label}: blocks must be a list.` };
  const rawBlocks = Array.isArray(input.blocks) ? input.blocks : [];
  if (rawBlocks.length > MAX_DESIGN_BLOCKS) return { error: `${label}: an email can have at most ${MAX_DESIGN_BLOCKS} blocks.` };
  const blocks = normalizeBlocks(rawBlocks);
  const design = input.design && typeof input.design === "object" && !Array.isArray(input.design) ? input.design : {};
  const preheader = String(input.preheader || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  return { value: { mode, preheader, blocks, design, html } };
}

// ── merge tags ─────────────────────────────────────────────────────────────────────────────────

export const INVITE_MERGE_TAGS = [
  { tag: "{{first_name|there}}", meaning: "Customer’s first name, or “there” if unknown" },
  { tag: "{{code}}", meaning: "Their personal code to share, e.g. REF-7KQ2MX" },
  { tag: "{{friend_percent}}", meaning: "The friend’s discount, e.g. 30" },
  { tag: "{{reward_percent}}", meaning: "The customer’s reward, e.g. 30" },
  { tag: "{{terms}}", meaning: "The small print: once per friend, first order, minimum order" },
  { tag: "{{shop_link}}", meaning: "Link to your shop" },
  { tag: "{{store_name}}", meaning: "Your store name" },
];

export const REWARD_MERGE_TAGS = [
  { tag: "{{first_name|there}}", meaning: "Customer’s first name, or “there” if unknown" },
  { tag: "{{code}}", meaning: "Their one-time reward code, e.g. RWD-4HT9PA" },
  { tag: "{{reward_percent}}", meaning: "What the code gives, e.g. 30" },
  { tag: "{{expiry_note}}", meaning: "“Valid until March 3, 2027”, or “Valid on any future order”" },
  { tag: "{{terms}}", meaning: "The small print: once, this email address only, end date" },
  { tag: "{{shop_link}}", meaning: "Link to your shop" },
  { tag: "{{store_name}}", meaning: "Your store name" },
];

export const mergeTagsFor = (kind) => (kind === "reward" ? REWARD_MERGE_TAGS : INVITE_MERGE_TAGS);

const formatDate = (d) => new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/**
 * Pure: the merge tag values for one email. `money(n)` formats an amount in the store currency. Values are plain text
 * (they are HTML-escaped where they are put into the email).
 * invite vars: { firstName, code, friendPercent, rewardPercent, minPurchase }
 * reward vars: { firstName, code, percent, expiresAt }
 */
export function referralTags(kind, vars = {}, { storeName = "PAIRO Lifestyle", shopUrl = "/shop", money = (n) => String(n) } = {}) {
  const base = {
    first_name: String(vars.firstName || "").trim(),
    code: String(vars.code || ""),
    shop_link: shopUrl,
    store_name: storeName,
  };
  if (kind === "reward") {
    const until = vars.expiresAt ? formatDate(vars.expiresAt) : "";
    return {
      ...base,
      reward_percent: String(vars.percent ?? ""),
      expiry_note: until ? `Valid until ${until}` : "Valid on any future order",
      terms: `This code was made just for you. It can be used once, only with the email address this message was sent to${until ? `, until ${until}` : ""}. One coupon code can be used per order.`,
    };
  }
  const min = Number(vars.minPurchase) > 0 ? ` of ${money(Number(vars.minPurchase))} or more` : "";
  return {
    ...base,
    friend_percent: String(vars.friendPercent ?? ""),
    reward_percent: String(vars.rewardPercent ?? ""),
    terms: `Each friend can use your code once, on their first order${min}. You can't use your own code. One coupon code can be used per order.`,
  };
}
