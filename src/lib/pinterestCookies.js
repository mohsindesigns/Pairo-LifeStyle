// First-party cookies behind Pinterest's customer matching, shared by the browser tag and the server events so both
// send the same values. No raw personal data is stored: contact details are kept only as SHA-256 hashes.

export const XID_COOKIE = "pairo_xid"; // the customer's account id, or a random id for a guest (hashed before sending)
export const MATCH_COOKIE = "pairo_match"; // hashed details the shopper gave us: "em.<hash>_ph.<hash>"
export const CONSENT_COOKIE = "pairo_cookie_consent"; // "accepted" / "declined", mirrors the banner's localStorage choice
export const COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export const MATCH_KEYS = ["em", "ph", "fn", "ln", "ct", "st", "zp", "country"];

const XID_RE = /^[a-zA-Z0-9-]{8,64}$/;
const HASH_RE = /^[a-f0-9]{64}$/;

export const validXid = (value) => (XID_RE.test(String(value || "")) ? String(value) : "");

/** { em, ph, ... } from the cookie: known keys holding a SHA-256 hash only, so a tampered cookie can't add anything else. */
export function parseMatch(value) {
  const out = {};
  for (const part of String(value || "").split("_")) {
    const [key, hash] = part.split(".");
    if (MATCH_KEYS.includes(key) && HASH_RE.test(hash || "")) out[key] = hash;
  }
  return out;
}

export function serializeMatch(match = {}) {
  return MATCH_KEYS.filter((key) => HASH_RE.test(match[key] || "")).map((key) => `${key}.${match[key]}`).join("_");
}
