// Sign-up forms (Email Marketing › Sign-up forms): the shape of a form, its defaults, the starter
// HTML templates, input normalisation (used by the admin API on save) and the one-time mapping of
// the old single storefront popup (SiteConfig.popup) to a form. Client-safe: no server imports.

import { NEWSLETTER_POPUP_DEFAULTS } from "@/lib/popupNewsletter";
import { normalizePopupPaths } from "@/lib/popup-pages";
import { normalizeFormBlocks } from "./blocks";
import { starterForType } from "./starters";

export const FORM_TYPES = [
  { id: "popup", label: "Popup", hint: "A window in the middle of the screen." },
  { id: "slidein", label: "Slide-in", hint: "A small card in the bottom corner." },
  { id: "topbar", label: "Top bar", hint: "A thin bar across the top of the page." },
  { id: "footer", label: "Footer column", hint: "Shown in the site footer's newsletter column." },
  { id: "section", label: "Page section", hint: "Added to a page with the page builder." },
];
export const FORM_TYPE_IDS = FORM_TYPES.map((t) => t.id);
/** Types the storefront opens by itself (display rules apply); footer/section forms are placed by the admin. */
export const FLOATING_TYPES = ["popup", "slidein", "topbar"];
/** Types that can close (show a close button, "after close wait N days"). */
export const CLOSABLE_TYPES = ["popup", "slidein", "topbar"];

export function formTypeLabel(type) {
  return FORM_TYPES.find((t) => t.id === type)?.label || "Popup";
}

export const IMAGE_POSITIONS = [
  { id: "left", label: "Image left" },
  { id: "top", label: "Image on top" },
  { id: "background", label: "Background" },
  { id: "none", label: "No image" },
];

export const OPTIONAL_FIELDS = [
  { id: "firstName", label: "First name" },
  { id: "phone", label: "Phone / WhatsApp" },
  { id: "birthday", label: "Birthday" },
  { id: "gender", label: "Gender" },
];

export const GENDER_OPTIONS = ["Woman", "Man", "Prefer not to say"];

export const TRIGGERS = [
  { id: "delay", label: "After a few seconds" },
  { id: "scroll", label: "After scrolling down the page" },
  { id: "exit", label: "When they are about to leave (desktop)" },
  { id: "pageviews", label: "After viewing a number of pages" },
  { id: "click", label: "Only when a link to #join is clicked" },
];

export const FREQUENCIES = [
  { id: "session", label: "Once per visit" },
  { id: "days", label: "Once every few days" },
  { id: "always", label: "On every page view" },
];

export const DEVICES = ["desktop", "tablet", "mobile"];

export const DEFAULT_CONSENT_TEXT = "Email me about new arrivals, restocks and offers. Unsubscribe any time.";

export const DEFAULT_STYLE = {
  background: "#ffffff",
  textColor: "#171717",
  buttonColor: "#000000",
  buttonTextColor: "#ffffff",
  corners: "rounded",
};

export const FOOTER_STYLE = {
  background: "#000000",
  textColor: "#ffffff",
  buttonColor: "#ffffff",
  buttonTextColor: "#000000",
  corners: "square",
};

/** Editors of a form's content: drag & drop blocks, the fixed visual builder, or HTML code. */
export const CONTENT_MODES = ["blocks", "visual", "html"];

/** The drag & drop content a brand-new form of `type` starts with (a starter; the footer's colours on footer forms). */
export function starterBlocks(type = "popup") {
  const starter = starterForType(type);
  const content = JSON.parse(JSON.stringify(starter.content));
  if (type === "footer") {
    content.design = {
      ...content.design,
      background: FOOTER_STYLE.background,
      textColor: FOOTER_STYLE.textColor,
      buttonColor: FOOTER_STYLE.buttonColor,
      buttonTextColor: FOOTER_STYLE.buttonTextColor,
      inputBorder: "#ffffff",
      radius: 0,
      padding: 0,
      maxWidth: 600,
    };
  }
  return normalizeFormBlocks(content);
}

/** A brand-new form of `type`, wording filled in so it can go live as is. */
export function blankForm(type = "popup") {
  const t = FORM_TYPE_IDS.includes(type) ? type : "popup";
  return {
    name: "",
    status: "draft",
    type: t,
    kind: "signup",
    // New forms start in the drag & drop builder; existing forms keep the mode they were saved with.
    contentMode: "blocks",
    blocks: starterBlocks(t),
    visual: {
      image: "",
      imagePosition: t === "popup" ? "left" : "none",
      badge: "",
      title: NEWSLETTER_POPUP_DEFAULTS.title,
      text: NEWSLETTER_POPUP_DEFAULTS.description,
      fields: { firstName: false, phone: false, birthday: false, gender: false },
      buttonLabel: NEWSLETTER_POPUP_DEFAULTS.submitLabel,
      emailPlaceholder: NEWSLETTER_POPUP_DEFAULTS.emailPlaceholder,
      consentText: DEFAULT_CONSENT_TEXT,
      smallPrint: NEWSLETTER_POPUP_DEFAULTS.smallPrint,
      // The footer is black: a footer form starts in the footer's colours.
      style: t === "footer" ? { ...FOOTER_STYLE } : { ...DEFAULT_STYLE },
    },
    announcement: { buttonLabel: "", buttonLink: "", openInNewTab: false },
    html: "",
    htmlTemplate: "",
    rules: {
      pages: { mode: "all", paths: [] },
      trigger: { type: "delay",delaySeconds: t === "topbar" ? 0 : 5, scrollPercent: 50, pageViews: 2 },
      audience: {
        visitors: "all",
        hideSubscribed: true,
        hideOptedInCustomers: true,
        devices: [...DEVICES],
        utm: "",
        countryMode: "all",
        countries: [],
      },
      frequency: { mode: "session", everyDays: 3, afterCloseDays: 7 },
      startAt: null,
      endAt: null,
      priority: 10,
    },
    afterSignup: {
      reward: {
        mode: "none",
        couponId: "",
        personal: { type: "percent", amount: 10, expiresDays: 14, minOrder: 0 },
      },
      success: {
        mode: "message",
        title: "You're on the list",
        text: NEWSLETTER_POPUP_DEFAULTS.successMessage,
        redirectUrl: "",
        autoCloseSeconds: 0,
      },
      lists: [],
      tags: [],
      sourceName: "",
      doubleOptIn: false,
      automationId: "",
      notifyEmail: "",
    },
  };
}

// ── normalisation (admin save) ──────────────────────────────────────────────────────────────────

const str = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const bool = (v) => v === true || v === "true";
/** A number from the editor, clamped. A cleared box ("") or null keeps `fallback` (the saved value): Number() would read them as 0. */
const num = (v, min, max, fallback) => {
  if (v === null || v === undefined || typeof v === "boolean" || typeof v === "object" || (typeof v === "string" && !v.trim())) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};
const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const color = (v, fallback) => (HEX.test(String(v || "").trim()) ? String(v).trim() : fallback);
const date = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const id24 = (v) => (/^[0-9a-f]{24}$/i.test(String(v || "")) ? String(v) : "");

/** Link typed by an admin: relative paths get a leading slash, www. gets https://, unsafe schemes are dropped. */
export function normalizeLink(raw) {
  let v = str(raw, 1000);
  if (!v) return "";
  if (/^(javascript|data|vbscript):/i.test(v.replace(/[\s\u0000-\u001f]/g, ""))) return "";
  if (/^(https?:|mailto:|tel:|#|\/)/i.test(v)) return v;
  if (v.startsWith("www.")) return `https://${v}`;
  return `/${v}`;
}

export function normalizeTags(input) {
  const list = Array.isArray(input) ? input : String(input || "").split(",");
  const out = [];
  for (const t of list) {
    const v = String(t || "").trim().toLowerCase().replace(/\s+/g, "-").slice(0, 50);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 20);
}

/** utm match typed as "utm_source=instagram" (also "source=instagram"); returns { key, value } or null. */
export function parseUtmRule(raw) {
  const v = String(raw || "").trim();
  if (!v) return null;
  const [k, ...rest] = v.split("=");
  const value = rest.join("=").trim().toLowerCase();
  let key = k.trim().toLowerCase();
  if (!key || !value) return null;
  if (!key.startsWith("utm_")) key = `utm_${key}`;
  if (!/^utm_[a-z_]{2,20}$/.test(key)) return null;
  return { key, value };
}

/**
 * Cleans a form coming from the admin (or the migration) into the stored shape. Unknown keys are
 * dropped, numbers are clamped and enums fall back to their defaults. HTML is NOT sanitised here
 * (that needs the HTML module; the API does both).
 */
export function normalizeFormInput(input = {}, base = blankForm(input?.type)) {
  const i = input || {};
  const b = obj(base);
  const type = pick(i.type, FORM_TYPE_IDS, pick(b.type, FORM_TYPE_IDS, "popup"));
  // Fallbacks come from `base` (on an update: the saved form), completed from a blank form so a
  // saved form missing a section can still be saved (instead of failing on br.trigger.x).
  const blank = blankForm(type);
  const v = i.visual || {};
  const bv = { ...blank.visual, ...obj(b.visual) };
  const r = i.rules || {};
  const rb = obj(b.rules);
  const br = {
    ...blank.rules,
    ...rb,
    pages: { ...blank.rules.pages, ...obj(rb.pages) },
    trigger: { ...blank.rules.trigger, ...obj(rb.trigger) },
    audience: { ...blank.rules.audience, ...obj(rb.audience) },
    frequency: { ...blank.rules.frequency, ...obj(rb.frequency) },
  };
  const a = i.afterSignup || {};
  const ab = obj(b.afterSignup);
  const ba = {
    ...blank.afterSignup,
    ...ab,
    reward: { ...blank.afterSignup.reward, ...obj(ab.reward), personal: { ...blank.afterSignup.reward.personal, ...obj(obj(ab.reward).personal) } },
  };
  const style = v.style || {};
  const aud = r.audience || {};
  const trig = r.trigger || {};
  const freq = r.frequency || {};
  const reward = a.reward || {};
  const personal = reward.personal || {};
  const success = a.success || {};
  const kind = type === "popup" || type === "slidein" || type === "topbar" ? pick(i.kind, ["signup", "announcement"], "signup") : "signup";

  return {
    name: str(i.name, 120) || str(b.name, 120),
    status: pick(i.status, ["live", "draft"], pick(b.status, ["live", "draft"], "draft")),
    type,
    kind,
    // Kept for announcements too (they always show the visual content): switching back to a sign-up
    // form then reopens the drag & drop or HTML content the form had.
    contentMode: pick(i.contentMode, CONTENT_MODES, pick(b.contentMode, CONTENT_MODES, blank.contentMode)),
    // Kept whichever mode is active, so switching modes never loses the other mode's content.
    blocks: i.blocks && typeof i.blocks === "object" ? normalizeFormBlocks(i.blocks) : null,
    visual: {
      image: str(v.image, 1000),
      imagePosition: pick(v.imagePosition, IMAGE_POSITIONS.map((p) => p.id), bv.imagePosition),
      badge: str(v.badge, 80),
      title: str(v.title, 200),
      text: str(v.text, 1000),
      fields: {
        firstName: bool(v.fields?.firstName),
        phone: bool(v.fields?.phone),
        birthday: bool(v.fields?.birthday),
        gender: bool(v.fields?.gender),
      },
      buttonLabel: str(v.buttonLabel, 80),
      emailPlaceholder: str(v.emailPlaceholder, 120),
      consentText: str(v.consentText, 600),
      smallPrint: str(v.smallPrint, 400),
      style: {
        background: color(style.background, DEFAULT_STYLE.background),
        textColor: color(style.textColor, DEFAULT_STYLE.textColor),
        buttonColor: color(style.buttonColor, DEFAULT_STYLE.buttonColor),
        buttonTextColor: color(style.buttonTextColor, DEFAULT_STYLE.buttonTextColor),
        corners: pick(style.corners, ["rounded", "square"], DEFAULT_STYLE.corners),
      },
    },
    announcement: {
      buttonLabel: str(i.announcement?.buttonLabel, 80),
      buttonLink: normalizeLink(i.announcement?.buttonLink),
      openInNewTab: bool(i.announcement?.openInNewTab),
    },
    html: String(i.html ?? "").slice(0, 60000),
    htmlTemplate: str(i.htmlTemplate, 40),
    rules: {
      pages: {
        mode: pick(r.pages?.mode, ["all", "include", "exclude"], br.pages.mode),
        paths: normalizePopupPaths(Array.isArray(r.pages?.paths) ? r.pages.paths : []).slice(0, 100),
      },
      trigger: {
        type: pick(trig.type, TRIGGERS.map((t) => t.id), br.trigger.type),
        delaySeconds: num(trig.delaySeconds, 0, 600, br.trigger.delaySeconds),
        scrollPercent: num(trig.scrollPercent, 1, 100, br.trigger.scrollPercent),
        pageViews: Math.round(num(trig.pageViews, 1, 50, br.trigger.pageViews)),
      },
      audience: {
        visitors: pick(aud.visitors, ["all", "new", "returning"], "all"),
        hideSubscribed: aud.hideSubscribed === undefined ? br.audience.hideSubscribed : bool(aud.hideSubscribed),
        hideOptedInCustomers: aud.hideOptedInCustomers === undefined ? br.audience.hideOptedInCustomers : bool(aud.hideOptedInCustomers),
        devices: Array.isArray(aud.devices) ? DEVICES.filter((d) => aud.devices.includes(d)) : [...DEVICES],
        utm: parseUtmRule(aud.utm) ? str(aud.utm, 120) : "",
        countryMode: pick(aud.countryMode, ["all", "include", "exclude"], "all"),
        countries: (Array.isArray(aud.countries) ? aud.countries : [])
          .map((c) => String(c || "").trim().toUpperCase())
          .filter((c) => /^[A-Z]{2}$/.test(c))
          .slice(0, 250),
      },
      frequency: {
        mode: pick(freq.mode, FREQUENCIES.map((f) => f.id), br.frequency.mode),
        everyDays: Math.round(num(freq.everyDays, 1, 365, br.frequency.everyDays)),
        afterCloseDays: Math.round(num(freq.afterCloseDays, 0, 365, br.frequency.afterCloseDays)),
      },
      startAt: date(r.startAt),
      endAt: date(r.endAt),
      priority: Math.round(num(r.priority, 0, 1000, br.priority)),
    },
    afterSignup: {
      reward: {
        mode: pick(reward.mode, ["none", "coupon", "personal"], "none"),
        couponId: id24(reward.couponId),
        personal: {
          type: pick(personal.type, ["percent", "fixed"], "percent"),
          amount: num(personal.amount, 0, personal.type === "fixed" ? 100000 : 100, ba.reward.personal.amount),
          expiresDays: Math.round(num(personal.expiresDays, 1, 365, ba.reward.personal.expiresDays)),
          minOrder: num(personal.minOrder, 0, 1000000, 0),
        },
      },
      success: {
        mode: pick(success.mode, ["message", "redirect"], "message"),
        title: str(success.title, 200),
        text: str(success.text, 1000),
        redirectUrl: normalizeLink(success.redirectUrl),
        autoCloseSeconds: Math.round(num(success.autoCloseSeconds, 0, 120, 0)),
      },
      lists: (Array.isArray(a.lists) ? a.lists : []).map(id24).filter(Boolean).slice(0, 20),
      tags: normalizeTags(a.tags),
      sourceName: str(a.sourceName, 100),
      doubleOptIn: bool(a.doubleOptIn),
      automationId: id24(a.automationId),
      notifyEmail: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(a.notifyEmail, 254)) ? str(a.notifyEmail, 254).toLowerCase() : "",
    },
  };
}

// ── migration of the old storefront popup ───────────────────────────────────────────────────────

export const LEGACY_POPUP_KEY = "site-popup";

/**
 * The old Settings › General › Popup (SiteConfig.popup) as a sign-up form, so nothing the store
 * shows today is lost: same wording (the defaults it showed for empty fields are written in),
 * image, button link, delay, frequency and page rule; live when the popup was switched on.
 */
export function mapLegacyPopupToForm(popup = {}) {
  const p = popup || {};
  const newsletter = p.kind === "newsletter";
  const base = blankForm("popup");
  const textOr = (k) => String(p[k] || "").trim() || (newsletter ? NEWSLETTER_POPUP_DEFAULTS[k] || "" : "");
  const banner = String(p.bannerUrl || "").trim();
  const frequency = p.frequency === "daily" ? { mode: "days", everyDays: 1 } : p.frequency === "always" ? { mode: "always", everyDays: 1 } : { mode: "session", everyDays: 1 };
  const delay = Number(p.delaySeconds);

  return normalizeFormInput(
    {
      ...base,
      name: newsletter ? "Newsletter popup" : "Announcement popup",
      status: p.enabled ? "live" : "draft",
      type: "popup",
      kind: newsletter ? "signup" : "announcement",
      contentMode: "visual",
      blocks: null,
      visual: {
        ...base.visual,
        image: banner,
        imagePosition: banner ? "left" : "none",
        badge: String(p.badgeText || "").trim(),
        title: newsletter ? textOr("title") : String(p.title || "").trim(),
        text: newsletter ? textOr("description") : String(p.description || "").trim(),
        buttonLabel: newsletter ? textOr("submitLabel") : "",
        emailPlaceholder: newsletter ? textOr("emailPlaceholder") : base.visual.emailPlaceholder,
        // The old popup showed no consent line; it recorded the standard newsletter wording.
        consentText: "",
        smallPrint: newsletter ? textOr("smallPrint") : "",
        style: { ...DEFAULT_STYLE },
      },
      announcement: {
        buttonLabel: String(p.buttonLabel || "").trim(),
        buttonLink: String(p.buttonLink || "").trim(),
        openInNewTab: Boolean(p.openInNewTab),
      },
      rules: {
        ...base.rules,
        pages: { mode: ["include", "exclude"].includes(p.pageRule) ? p.pageRule : "all", paths: Array.isArray(p.pagePaths) ? p.pagePaths : [] },
        trigger: { ...base.rules.trigger, type: "delay", delaySeconds: Number.isFinite(delay) ? Math.max(0, delay) : 1 },
        // The old popup only hid itself from subscribers when it was a newsletter popup.
        audience: { ...base.rules.audience, hideSubscribed: newsletter, hideOptedInCustomers: false },
        frequency: { ...frequency, afterCloseDays: 0 },
      },
      afterSignup: {
        ...base.afterSignup,
        success: {
          mode: "message",
          title: "",
          text: newsletter ? textOr("successMessage") : "",
          redirectUrl: "",
          // The old popup closed itself 2.6 s after a sign-up.
          autoCloseSeconds: 3,
        },
        sourceName: "Popup",
      },
    },
    base
  );
}

// ── HTML mode ───────────────────────────────────────────────────────────────────────────────────

export const HTML_TAGS = [
  { tag: "{{ form_start }}", meaning: "Opens the form. Put everything people fill in between this and {{ form_end }}.", required: true },
  { tag: "{{ form_end }}", meaning: "Closes the form.", required: true },
  { tag: "{{ email_input }}", meaning: "The email box.", required: true },
  { tag: "{{ first_name_input }}", meaning: "First name box (optional)." },
  { tag: "{{ phone_input }}", meaning: "Phone / WhatsApp box (optional)." },
  { tag: "{{ submit_button }}", meaning: "The sign-up button, with the button label from the visual tab.", required: true },
  { tag: "{{ consent_text }}", meaning: "Your consent wording. Saved on the contact as proof of opt-in." },
  { tag: "{{ close_button }}", meaning: "A close (×) button. Popups and slide-ins only." },
  { tag: "{{ coupon_code }}", meaning: "The reward code. Use it in the thank-you state." },
  { tag: "{{ first_name }}", meaning: "The person's first name. Use it in the thank-you state." },
];

const TEMPLATE_CSS = `<style>
  .pf { display: flex; font-family: inherit; color: #171717; background: #fff; border-radius: 16px; overflow: hidden; }
  .pf-img { flex: 0 0 44%; background: #f0f0f0 center/cover no-repeat; min-height: 260px; }
  .pf-body { flex: 1; padding: 32px; display: flex; flex-direction: column; gap: 12px; justify-content: center; }
  .pf h2 { margin: 0; font-size: 24px; text-transform: uppercase; }
  .pf p { margin: 0; font-size: 14px; line-height: 1.5; color: #525252; }
  .pf form { display: flex; flex-direction: column; gap: 8px; }
  .pf input { height: 44px; border: 1px solid #d4d4d4; border-radius: 10px; padding: 0 14px; font-size: 14px; }
  .pf button[type=submit] { height: 44px; border: 0; border-radius: 10px; background: #000; color: #fff; font-weight: 700; text-transform: uppercase; letter-spacing: .12em; cursor: pointer; }
  .pf small { font-size: 11px; color: #737373; }
  @media (max-width: 640px) { .pf { flex-direction: column; } .pf-img { min-height: 160px; } }
  @container (max-width: 640px) { .pf { flex-direction: column; } .pf-img { min-height: 160px; } }
</style>`;

export const HTML_TEMPLATES = [
  {
    key: "image-left",
    name: "Image left + email",
    html: `${TEMPLATE_CSS}
<div class="pf">
  {{ close_button }}
  <div class="pf-img" style="background-image: none; background-color: #e7e0d8;"></div>
  <div class="pf-body">
    <h2>Get 10% off your first order</h2>
    <p>Join the PAIRO list for new arrivals, restocks and members-only offers.</p>
    {{ form_start }}
      {{ email_input }}
      {{ submit_button }}
      <small>{{ consent_text }}</small>
    {{ form_end }}
  </div>
</div>
<template data-state="success">
  <div class="pf"><div class="pf-body">
    <h2>Welcome, {{ first_name }}</h2>
    <p>Your code: <strong>{{ coupon_code }}</strong></p>
  </div></div>
</template>`,
  },
  {
    key: "minimal",
    name: "Minimal one-line",
    html: `<style>
  .pf-line { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px 18px; background: #111; color: #fff; font-size: 14px; }
  .pf-line form { display: flex; gap: 6px; flex: 1 1 260px; }
  .pf-line input { flex: 1; height: 38px; border: 0; border-radius: 8px; padding: 0 12px; }
  .pf-line button[type=submit] { height: 38px; border: 0; border-radius: 8px; padding: 0 16px; background: #fff; color: #111; font-weight: 700; cursor: pointer; }
</style>
<div class="pf-line">
  <strong>New drops first. No spam.</strong>
  {{ form_start }}
    {{ email_input }}
    {{ submit_button }}
  {{ form_end }}
  {{ close_button }}
</div>
<template data-state="success">
  <div class="pf-line"><strong>You're on the list. Thank you!</strong></div>
</template>`,
  },
  {
    key: "full-bleed",
    name: "Full-bleed background",
    html: `<style>
  .pf-bleed { position: relative; padding: 48px 32px; text-align: center; color: #fff; background: #3b2a1e; border-radius: 16px; }
  .pf-bleed h2 { margin: 0 0 8px; font-size: 28px; text-transform: uppercase; }
  .pf-bleed p { margin: 0 0 18px; opacity: .85; }
  .pf-bleed form { display: flex; flex-direction: column; gap: 8px; max-width: 360px; margin: 0 auto; }
  .pf-bleed input { height: 46px; border: 0; border-radius: 999px; padding: 0 18px; }
  .pf-bleed button[type=submit] { height: 46px; border: 0; border-radius: 999px; background: #fff; color: #3b2a1e; font-weight: 700; cursor: pointer; }
  .pf-bleed small { display: block; margin-top: 8px; font-size: 11px; opacity: .7; }
</style>
<div class="pf-bleed">
  {{ close_button }}
  <h2>The PAIRO list</h2>
  <p>Early access to new leather, restocks and private sales.</p>
  {{ form_start }}
    {{ first_name_input }}
    {{ email_input }}
    {{ submit_button }}
    <small>{{ consent_text }}</small>
  {{ form_end }}
</div>
<template data-state="success">
  <div class="pf-bleed"><h2>Thank you, {{ first_name }}</h2><p>Check your inbox for a welcome from us.</p></div>
</template>`,
  },
  {
    key: "blank",
    name: "Blank",
    html: `{{ form_start }}
  {{ email_input }}
  {{ submit_button }}
  {{ consent_text }}
{{ form_end }}
<template data-state="success">
  <p>Thanks for signing up!</p>
</template>`,
  },
];
