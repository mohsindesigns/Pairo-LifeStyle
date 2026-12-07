// The cookie consent banner's wording (Settings > Notices & Consent), saved in
// SiteConfig.notices.cookieConsent. An empty field shows the default below.
export const COOKIE_CONSENT_DEFAULTS = {
  title: "Cookie Settings",
  subtitle: "Privacy Consent",
  body: "We use cookies to improve your browsing experience, serve personalized ads or content, and analyze our traffic. By clicking \"Accept All\", you consent to our use of cookies.",
  shortBody: "We use cookies to improve your experience.",
  acceptLabel: "Accept All",
  declineLabel: "Decline",
};

export const COOKIE_CONSENT_FIELDS = Object.keys(COOKIE_CONSENT_DEFAULTS);

/** The wording to show: each saved field when it has text, else its default. */
export function cookieConsentText(saved) {
  const out = {};
  for (const k of COOKIE_CONSENT_FIELDS) {
    const v = saved && typeof saved[k] === "string" ? saved[k].trim() : "";
    out[k] = v || COOKIE_CONSENT_DEFAULTS[k];
  }
  return out;
}

/** What gets saved: known fields only, trimmed, length-limited. */
export function cleanCookieConsent(input) {
  const out = {};
  for (const k of COOKIE_CONSENT_FIELDS) {
    const v = input && typeof input[k] === "string" ? input[k].replace(/\r\n/g, "\n").trim() : "";
    if (v) out[k] = v.slice(0, k === "body" ? 600 : 80);
  }
  return out;
}
