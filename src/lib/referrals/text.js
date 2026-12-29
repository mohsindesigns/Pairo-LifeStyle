// Pure helpers for the "Refer a friend" email texts (ReferralSettings.emailSubject / emailBody / ...): the store owner
// writes plain text with {placeholders}; these fill them in. Kept free of server imports so tests and the admin page
// can use them too.

export const INVITE_PLACEHOLDERS = ["firstName", "code", "percent", "rewardPercent", "store"];
export const REWARD_PLACEHOLDERS = ["firstName", "code", "percent", "store"];

/** Replaces {name} with vars[name] (as text). Unknown placeholders are left as written. */
export function fillPlaceholders(template, vars = {}) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (whole, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : whole
  );
}

/** A subject line: placeholders filled, line breaks removed (a header must stay one line). */
export function fillSubject(template, vars) {
  return fillPlaceholders(template, vars).replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 200);
}

/**
 * Plain text → paragraphs of escaped HTML. `escape` is the HTML escaper; every value (the template AND the filled-in
 * values) is escaped, so nothing the owner or a customer typed can become markup.
 */
export function plainTextToParagraphs(text, escape) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p.split("\n").map((l) => escape(l)).join("<br>"));
}

/** Refer-a-friend codes (the friend's code and the referrer's reward) are the order's one discount: no affiliate
 *  link discount is added on top of them. Used by checkout pricing (server) and the cart display. */
export const NO_EXTRA_DISCOUNT_SOURCES = ['referral', 'referral-reward'];
export function blocksAffiliateDiscount(discountDoc) {
  return !!discountDoc && NO_EXTRA_DISCOUNT_SOURCES.includes(discountDoc.source);
}
