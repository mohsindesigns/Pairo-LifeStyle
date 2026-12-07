import crypto from "crypto";

// Per-message tokens and the signed, absolute URLs built from them (open pixel, click redirect,
// unsubscribe, preferences). Server-only (uses NEXTAUTH_SECRET).

const FALLBACK_BASE_URL = "https://pairolifestyle.com";

/** Absolute base URL of the store, without a trailing slash. */
export function marketingBaseUrl() {
  const raw = process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || FALLBACK_BASE_URL;
  return String(raw).trim().replace(/\/+$/, "") || FALLBACK_BASE_URL;
}

/** A fresh unguessable message token: 24 random bytes, base64url (32 chars). */
export function newMessageToken() {
  return crypto.randomBytes(24).toString("base64url");
}

/** Shape check only (no DB): tokens are 32 base64url characters. */
export function isValidTokenShape(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32}$/.test(token);
}

function secret() {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET is not set; cannot sign marketing links");
  return s;
}

/** HMAC-SHA256 over token + url, base64url. Binds a click URL to the message it was sent in. */
export function signUrl(token, url) {
  return crypto
    .createHmac("sha256", secret())
    .update(`mkt-click\n${String(token)}\n${String(url)}`)
    .digest("base64url");
}

/** Constant-time check of a signature made by signUrl. Never throws. */
export function verifyUrl(token, url, sig) {
  try {
    if (typeof token !== "string" || typeof url !== "string" || typeof sig !== "string") return false;
    if (!token || !url || !sig || sig.length > 128) return false;
    const expected = Buffer.from(signUrl(token, url));
    const given = Buffer.from(sig);
    if (expected.length !== given.length) return false;
    return crypto.timingSafeEqual(expected, given);
  } catch {
    return false;
  }
}

export function openPixelUrl(token) {
  return `${marketingBaseUrl()}/api/marketing/o/${encodeURIComponent(token)}`;
}

export function clickUrl(token, url) {
  const u = String(url);
  return `${marketingBaseUrl()}/api/marketing/c/${encodeURIComponent(token)}?u=${encodeURIComponent(u)}&s=${signUrl(token, u)}`;
}

/**
 * The List-Unsubscribe target. POST = RFC 8058 one-click unsubscribe; GET (a person clicking the
 * link) lands on the preferences page with the unsubscribe confirmation open, so link scanners
 * that prefetch URLs can never unsubscribe anyone.
 */
export function unsubscribeUrl(token) {
  return `${marketingBaseUrl()}/api/marketing/unsubscribe?t=${encodeURIComponent(token)}`;
}

export function preferencesUrl(token) {
  return `${marketingBaseUrl()}/email-preferences?t=${encodeURIComponent(token)}`;
}
