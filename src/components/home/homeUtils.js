// Small helpers shared by the revamped homepage sections.

const OWN_HOSTS = /^https?:\/\/(www\.)?pairolifestyle\.com(?=\/|$)/i;

/** A link the admin typed as a full pairolifestyle.com URL becomes a same-site path (works on any domain, no reload). */
export function siteHref(url, fallback = "/shop") {
  const raw = String(url || "").trim();
  if (!raw) return fallback;
  const local = raw.replace(OWN_HOSTS, "") || "/";
  return /^(\/(?!\/)|https?:\/\/)/.test(local) ? local : fallback;
}

/** "TOP SELLING" → "Top selling". Headings the admin typed in capitals read calmly in the serif display face. */
export function calmCase(text) {
  const t = String(text || "").trim();
  if (t.length < 4 || t !== t.toUpperCase() || !/[A-Z]/.test(t)) return t;
  const lower = t.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Absolute or site-relative image URL, or "" (callers decide the fallback). */
export function imageSrc(url) {
  const u = String(url || "").trim();
  if (!u) return "";
  if (/^(https?:|data:)/.test(u)) return u;
  return u.startsWith("/") ? u : `/${u}`;
}
