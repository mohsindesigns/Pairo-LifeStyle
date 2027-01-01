// Refer a Friend emails sent from a visual builder / HTML design (server only). See ./designs.js for the design shape
// and the merge tags, ./starters.js for the starter templates. The classic email (mode "classic") stays in
// src/lib/email.js (buildReferralInviteEmail / buildReferralRewardEmail).
//
// Like the classic email, a designed email is sent straight through SMTP, never through the server logs. It is
// recorded as one EmailMessage (no HTML kept, so the code is not stored twice) only so its unsubscribe link works.
import dbConnect from "@/lib/db";
import EmailMessage from "@/models/EmailMessage";
import { renderEmail } from "@/lib/marketing/render";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { personalize, escapeHtmlValue, htmlToText } from "@/lib/marketing/merge";
import { marketingBaseUrl, newMessageToken, unsubscribeUrl } from "@/lib/marketing/tokens";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import { formatPriceFixed } from "@/lib/money";
import { buildReferralInviteEmail, buildReferralRewardEmail, sendReferralMessage } from "@/lib/email";
import { fillSubject } from "./text";
import { isCustomDesign, referralTags } from "./designs";

/**
 * Replaces the referral merge tags ({{code}}, {{first_name|there}}, ...). Values are plain text, HTML-escaped here
 * (escape: false for a subject / preheader). Unknown tags are left for personalize() ({{unsubscribe_url}}, {{year}}...).
 */
export function applyReferralTags(html, tags, { escape = true } = {}) {
  if (typeof html !== "string" || !html.includes("{{")) return html;
  return html.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (whole, rawName, fallback) => {
    const name = rawName.toLowerCase();
    if (name === "unsubscribe_link") return "{{unsubscribe_url}}";
    if (!Object.prototype.hasOwnProperty.call(tags, name)) return whole;
    let v = tags[name];
    if (v === "" || v == null) v = (fallback ?? "").trim();
    return escape ? escapeHtmlValue(v) : String(v);
  });
}

function preheaderHtml(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtmlValue(t)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>`;
}

/** The {placeholders} the classic texts (and the subject line) use. */
function placeholderVars(kind, vars, storeName) {
  const firstName = String(vars.firstName || "").trim() || "there";
  if (kind === "reward") return { firstName, code: vars.code, percent: vars.percent, store: storeName };
  return { firstName, code: vars.code, percent: vars.friendPercent, rewardPercent: vars.rewardPercent, store: storeName };
}

/**
 * A designed email for one customer -> { subject, preheader, html, text }.
 * @param {"invite"|"reward"} kind
 * @param {object} o
 * @param {object} o.design           { mode: "visual"|"html", preheader, blocks, design, html }
 * @param {string} o.subjectTemplate  the saved subject ({placeholders} and {{tags}} both work)
 * @param {object} o.vars             invite: { firstName, code, friendPercent, rewardPercent, minPurchase };
 *                                    reward: { firstName, code, percent, expiresAt }
 * @param {string} [o.to]             the recipient (for {{email}})
 * @param {string} [o.token]          the message token behind {{unsubscribe_url}}; none = "#" (previews)
 * @param {boolean} [o.preview]       admin preview: links and images from `baseUrl`
 */
export async function renderReferralDesign(kind, { design, subjectTemplate = "", vars = {}, to = "", token = null, preview = false, baseUrl, settings } = {}) {
  const mkt = settings || (await getMarketingSettings());
  const currency = await getStoreCurrency();
  const storeName = String(mkt.fromName || "").trim() || process.env.STORE_NAME || "PAIRO Lifestyle";
  const site = preview && baseUrl ? baseUrl : marketingBaseUrl();
  const tags = referralTags(kind, vars, { storeName, shopUrl: `${site}/shop`, money: (n) => formatPriceFixed(n, currency) });
  const contact = { email: to, firstName: tags.first_name };
  const message = token ? { token, to } : null;

  const subjectRaw = applyReferralTags(fillSubject(subjectTemplate, placeholderVars(kind, vars, storeName)), tags, { escape: false });
  const subject = String(personalize(subjectRaw, { contact, message, settings: mkt, escape: false }) || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  const preheader = String(personalize(applyReferralTags(design?.preheader || "", tags, { escape: false }), { contact, message, settings: mkt, escape: false }) || "").trim();

  let html;
  if (design?.mode === "html") {
    const raw = String(design.html || "");
    const ph = preheaderHtml(preheader);
    html = !ph ? raw : /<body\b[^>]*>/i.test(raw) ? raw.replace(/<body\b[^>]*>/i, (m) => `${m}\n${ph}`) : ph + raw;
  } else {
    ({ html } = await renderEmail({
      blocks: design?.blocks || [],
      design: design?.design || {},
      subject,
      preheader,
      settings: mkt,
      ...(preview && baseUrl ? { baseUrl } : {}),
    }));
  }
  html = personalize(applyReferralTags(html, tags), { contact, message, settings: mkt });
  return { subject, preheader, html, text: htmlToText(html) };
}

/**
 * Sends a designed Refer a Friend email. THROWS when SMTP is missing or the send fails (like the classic email), so
 * the caller never marks it sent. `options`: the same as sendReferralInviteEmail / sendReferralRewardEmail in
 * src/lib/email.js, plus `design` and `test` (a test send: the unsubscribe link is recorded as a test).
 */
export async function sendDesignedReferralEmail(kind, to, options = {}) {
  const token = newMessageToken();
  const vars = kind === "reward"
    ? { firstName: options.firstName, code: options.code, percent: options.percent, expiresAt: options.expiresAt || null }
    : { firstName: options.firstName, code: options.code, friendPercent: options.friendPercent, rewardPercent: options.rewardPercent, minPurchase: options.minPurchase };
  const mkt = await getMarketingSettings();
  const { subject, html, text } = await renderReferralDesign(kind, { design: options.design, subjectTemplate: options.subject, vars, to, token, settings: mkt });
  const info = await sendReferralMessage(to, {
    subject,
    html,
    text,
    ...senderOf(mkt),
    headers: { "List-Unsubscribe": `<${unsubscribeUrl(token)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  });
  try {
    await dbConnect();
    await EmailMessage.create({
      kind: options.test ? "test" : "transactional",
      to,
      subject,
      label: kind === "reward" ? "Refer a Friend reward" : "Refer a Friend invite",
      status: "sent",
      sentAt: new Date(),
      token,
      ...(info?.messageId ? { providerMessageId: String(info.messageId).slice(0, 500) } : {}),
    });
  } catch (err) {
    // The email is already sent: only its unsubscribe link is affected. No address or code in the log.
    console.error("[Referral] Could not record the email for its unsubscribe link:", err?.name || "Error");
  }
  return { messageId: info?.messageId || "", subject };
}

const EMAIL_SHAPE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

/**
 * Pure: the sender from Marketing › Settings. From email / Reply-to are used only when filled in; otherwise the store's
 * default sender (EMAIL_FROM / FROM_EMAIL on the server) is kept.
 */
export function senderOf(mkt = {}) {
  const out = {};
  const email = String(mkt.fromEmail || "").trim().toLowerCase();
  const name = String(mkt.fromName || "").replace(/["<>\r\n]/g, "").trim() || process.env.STORE_NAME || "PAIRO Lifestyle";
  if (EMAIL_SHAPE.test(email)) out.from = `"${name}" <${email}>`;
  const replyTo = String(mkt.replyTo || "").trim().toLowerCase();
  if (EMAIL_SHAPE.test(replyTo)) out.replyTo = replyTo;
  return out;
}

/** Sample values for previews and test sends. */
export function sampleVars(kind, settings) {
  const s = settings || {};
  if (kind === "reward") {
    const days = Number(s.rewardValidDays) || 0;
    return { firstName: "Alex", code: "RWD-SAMPLE", percent: s.referrerPercent, expiresAt: days > 0 ? new Date(Date.now() + days * 864e5) : null };
  }
  return { firstName: "Alex", code: "REF-SAMPLE", friendPercent: s.friendPercent, rewardPercent: s.referrerPercent, minPurchase: s.friendMinPurchase };
}

/**
 * The admin preview of one email with sample values: { subject, preheader, html }. Works for every mode ("classic"
 * builds the built-in email from the saved heading / body).
 */
export async function previewReferralEmail(kind, { design, subject, heading, body, settings, baseUrl }) {
  const vars = sampleVars(kind, settings);
  if (isCustomDesign(design)) {
    const out = await renderReferralDesign(kind, { design, subjectTemplate: subject, vars, to: "alex@example.com", preview: true, baseUrl });
    return { subject: out.subject, preheader: out.preheader, html: out.html };
  }
  if (kind === "reward") {
    const r = buildReferralRewardEmail({ ...vars, subject, body });
    return { subject: r.subject, preheader: "", html: r.html };
  }
  const r = buildReferralInviteEmail({ ...vars, subject, heading, body, currency: await getStoreCurrency() });
  return { subject: r.subject, preheader: "", html: r.html };
}
