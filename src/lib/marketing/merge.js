import { marketingBaseUrl, clickUrl, openPixelUrl, unsubscribeUrl, preferencesUrl } from "./tokens";

// Merge tags and tracking for marketing HTML. Pure string functions (no DB).

/** Escapes text for HTML content and attribute values (does not touch "/"). */
export function escapeHtmlValue(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeAttr(v) {
  return String(v)
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#x2F;|&#47;/gi, "/")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export const MERGE_TAGS = [
  "first_name", "last_name", "full_name", "email", "store_name", "shop_url", "year",
  "unsubscribe_url", "preferences_url", "physical_address",
];

/**
 * Replaces merge tags in an HTML (or plain-text) string. Supports `{{tag}}`, `{{ tag }}` and a
 * fallback `{{first_name|there}}`. Values are HTML-escaped. Unknown tags are left untouched.
 * Without a message token (previews), the unsubscribe and preferences tags become "#".
 * Pass `escape: false` for plain text such as a subject line.
 */
export function personalize(html, { contact, message, settings, escape = true } = {}) {
  if (typeof html !== "string" || !html.includes("{{")) return html;
  const c = contact || {};
  const s = settings || {};
  const token = message?.token;
  const base = marketingBaseUrl();
  const values = {
    first_name: c.firstName || "",
    last_name: c.lastName || "",
    full_name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    email: c.email || message?.to || "",
    store_name: s.fromName || process.env.STORE_NAME || "PAIRO Lifestyle",
    shop_url: `${base}/shop`,
    year: String(new Date().getFullYear()),
    unsubscribe_url: token ? unsubscribeUrl(token) : "#",
    preferences_url: token ? preferencesUrl(token) : "#",
    physical_address: s.physicalAddress || "",
  };
  return html.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (whole, rawName, fallback, offset) => {
    const name = rawName.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(values, name)) return whole;
    const v = values[name];
    let out = v === "" || v === null || v === undefined ? decodeAttr((fallback ?? "").trim()) : v;
    // A tag that starts a link / image URL (e.g. href="{{first_name|https://...}}") must yield a
    // web URL: a name typed into a public form ("javascript:...") must never become the link.
    if (escape && /\b(?:href|src)\s*=\s*["']?\s*$/i.test(html.slice(Math.max(0, offset - 40), offset))) {
      const u = String(out).replace(/[\u0000- \u007f]+/g, "");
      if (!/^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(u)) out = "#";
    }
    return escape ? escapeHtmlValue(out) : String(out);
  });
}

function isOwnHost(url) {
  try {
    const u = new URL(url);
    const own = new URL(marketingBaseUrl());
    const h = u.hostname.replace(/^www\./, "");
    return h === own.hostname.replace(/^www\./, "") || /(^|\.)pairolifestyle\.com$/i.test(h);
  } catch {
    return false;
  }
}

/** Adds utm_* parameters to a URL on the store's own host (existing utm_* values win). */
export function addUtm(url, utm) {
  if (!utm || !isOwnHost(url)) return url;
  try {
    const u = new URL(url);
    for (const k of ["source", "medium", "campaign", "content"]) {
      const v = utm[k];
      if (v && !u.searchParams.has(`utm_${k}`)) u.searchParams.set(`utm_${k}`, String(v).slice(0, 150));
    }
    return u.toString();
  } catch {
    return url;
  }
}

function isUntrackedLink(url) {
  return /\/api\/marketing\/(unsubscribe|c\/|o\/)|\/email-preferences(\?|$|#)/i.test(url);
}

/**
 * Rewrites every <a href="http(s)://..."> to a signed click-tracking URL (except unsubscribe,
 * preferences and already-tracked links, and anchors marked data-no-track) and appends the open
 * pixel. Idempotent: running it twice changes nothing. `options.utm` adds UTM parameters to links
 * on the store's own domain before signing.
 */
export function injectTracking(html, token, options = {}) {
  if (typeof html !== "string" || !html || !token) return html;
  const utm = options.utm || null;
  let out = html.replace(/<a\b([^>]*?)\shref\s*=\s*(["'])(.*?)\2([^>]*)>/gis, (whole, pre, quote, rawHref, post) => {
    if (/\bdata-no-track\b/i.test(pre + post)) return whole;
    const href = decodeAttr(rawHref.trim());
    if (!/^https?:\/\//i.test(href) || isUntrackedLink(href)) return whole;
    const target = addUtm(href, utm);
    return `<a${pre} href=${quote}${escapeHtmlValue(clickUrl(token, target))}${quote}${post}>`;
  });
  const pixelSrc = openPixelUrl(token);
  if (!out.includes(pixelSrc)) {
    const pixel = `<img src="${escapeHtmlValue(pixelSrc)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;opacity:0;" />`;
    out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, `${pixel}</body>`) : out + pixel;
  }
  return out;
}

/** Plain-text version of an HTML email (for the multipart text/plain part). */
export function htmlToText(html) {
  if (typeof html !== "string") return "";
  return decodeAttr(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (m, q, href, text) => {
        const t = text.replace(/<[^>]+>/g, "").trim();
        return t && !href.startsWith("#") ? `${t} (${href})` : t;
      })
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}
