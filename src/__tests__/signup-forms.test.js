// Pure logic of sign-up forms (no database): HTML sanitising and tag rendering, display rules,
// the old-popup migration mapping and input normalisation.
import { describe, it, expect } from "vitest";
import { sanitizeFormHtml, renderFormHtml, checkFormHtml, cleanCss, expandTags } from "@/lib/signupForms/html";
import {
  pageAllows,
  audienceAllows,
  frequencyAllows,
  scheduleAllows,
  pickFormsForPage,
  describeRules,
  deviceFromWidth,
  utmFromSearch,
  isNeverShownPath,
  needsServerContext,
} from "@/lib/signupForms/rules";
import { mapLegacyPopupToForm, normalizeFormInput, blankForm, parseUtmRule, normalizeLink, HTML_TEMPLATES } from "@/lib/signupForms/defaults";
import { NEWSLETTER_POPUP_DEFAULTS } from "@/lib/popupNewsletter";

describe("sanitizeFormHtml", () => {
  it("removes scripts, iframes, objects, embeds and their content", () => {
    const out = sanitizeFormHtml('<div>Hi<script>alert(1)</script><iframe src="https://x.test"></iframe><object data="x"></object><embed src="y"></div>');
    expect(out).toBe("<div>Hi</div>");
  });

  it("drops on* attributes and javascript: links", () => {
    const out = sanitizeFormHtml('<a href="javascript:alert(1)" onclick="x()">go</a><img src="x.png" onerror="alert(1)"><p onmouseover="y">t</p>');
    expect(out).not.toMatch(/onclick|onerror|onmouseover|javascript:/i);
    expect(out).toContain("<a>go</a>");
    expect(out).toContain('<img src="x.png">');
  });

  it("catches obfuscated schemes and svg payloads", () => {
    const out = sanitizeFormHtml('<a href="java\tscript:alert(1)">a</a><svg onload="alert(1)"><circle/></svg><img src="data:text/html,x">');
    expect(out).toBe("<a>a</a><img>");
  });

  it("strips the admin's own form, inputs and buttons (the tags make the real ones)", () => {
    const out = sanitizeFormHtml('<form action="https://evil.test"><input name="email"><button>Go</button><select><option>a</option></select></form>');
    expect(out).toBe("");
  });

  it("keeps <style> with dangerous CSS removed", () => {
    const out = sanitizeFormHtml("<style>.a{color:red;background:url(javascript:alert(1))} @import url(evil.css); .b{width:expression(alert(1))}</style><p>x</p>");
    expect(out).toContain("<style>");
    expect(out).toContain(".a{color:red;");
    expect(out).not.toMatch(/javascript|@import|expression\(/i);
    expect(out).toContain("<p>x</p>");
  });

  it("a style block cannot close itself early", () => {
    const out = sanitizeFormHtml("<style>.a{} </style><script>alert(1)</script><style>.b{}</style>");
    expect(out).not.toContain("<script");
    expect(cleanCss("a</style><script>")).not.toContain("<");
  });

  it("keeps the success template and only data-state=success", () => {
    const out = sanitizeFormHtml('<template data-state="success" onclick="x"><p>Thanks</p></template><template data-state="evil"><b>x</b></template>');
    expect(out).toContain('<template data-state="success"><p>Thanks</p></template>');
    expect(out).toContain("<template><b>x</b></template>");
  });

  it("tags never expand inside attributes", () => {
    const out = sanitizeFormHtml('<div title="{{ form_start }}">{{ email_input }}</div>');
    expect(out).toContain('title="&#123;&#123; form_start &#125;&#125;"');
    const { form } = renderFormHtml(out, {});
    expect(form).toContain('title="&#123;&#123; form_start &#125;&#125;"');
    expect(form).toContain('<input type="email" name="email"');
  });

  it("is idempotent", () => {
    for (const t of HTML_TEMPLATES) {
      const once = sanitizeFormHtml(t.html);
      expect(sanitizeFormHtml(once)).toBe(once);
    }
  });

  it("adds noopener to new-tab links", () => {
    expect(sanitizeFormHtml('<a href="/x" target="_blank">x</a>')).toContain('rel="noopener noreferrer"');
  });
});

describe("renderFormHtml / expandTags", () => {
  const html = `<div>{{ close_button }}<h2>Hi</h2>{{ form_start }}{{ first_name_input }}{{ email_input }}{{ phone_input }}{{ submit_button }}<small>{{ consent_text }}</small>{{ form_end }}</div>
<template data-state="success"><p>Thanks, {{ first_name }}! Code: {{ coupon_code }}</p></template>`;

  it("turns the tags into the app's inputs, with a honeypot and an error slot", () => {
    const { form, success } = renderFormHtml(html, { buttonLabel: "Join <now>", emailPlaceholder: 'Email "here"', consentText: "I agree & more", closable: true });
    expect(form).toContain('<form data-pf-form novalidate><input type="text" name="hp_field"');
    expect(form).toContain('name="email"');
    expect(form).toContain('name="firstName"');
    expect(form).toContain('name="phone"');
    expect(form).toContain("data-pf-submit>Join &lt;now&gt;</button>");
    expect(form).toContain('placeholder="Email &quot;here&quot;"');
    expect(form).toContain("<span data-pf-consent>I agree &amp; more</span>");
    expect(form).toContain("data-pf-close");
    expect(form).toContain('<p data-pf-error role="alert" hidden></p></form>');
    expect(form).not.toContain("<template");
    expect(success).toContain("Thanks!");
  });

  it("fills the thank-you state with the name and the code (escaped)", () => {
    const { success } = renderFormHtml(html, { firstName: "Sa<rah", couponCode: "SARAH10" });
    expect(success).toContain("Thanks, Sa&lt;rah!");
    expect(success).toContain("<span data-pf-code>SARAH10</span>");
  });

  it("no close button on forms that cannot close", () => {
    expect(expandTags("{{ close_button }}", { closable: false })).toBe("");
  });

  it("checks report missing tags", () => {
    expect(checkFormHtml(html).ok).toBe(true);
    expect(checkFormHtml(html).hasConsent).toBe(true);
    expect(checkFormHtml(html).hasSuccess).toBe(true);
    const bad = checkFormHtml("{{ email_input }}{{ form_start }}{{ submit_button }}{{ form_end }}");
    expect(bad.hasEmail).toBe(true);
    expect(bad.emailInsideForm).toBe(false);
    expect(bad.ok).toBe(false);
    expect(checkFormHtml("<p>nothing</p>").hasSubmit).toBe(false);
  });

  it("every starter template passes the checks", () => {
    for (const t of HTML_TEMPLATES) expect(checkFormHtml(t.html).ok).toBe(true);
  });
});

const liveForm = (over = {}) => {
  const f = normalizeFormInput({ ...blankForm("popup"), name: "Test", status: "live", ...over });
  return { ...f, _id: over._id || "a".repeat(24) };
};

describe("display rules", () => {
  it("never shows on checkout, account, affiliate or admin pages", () => {
    for (const p of ["/checkout", "/checkout/success", "/profile", "/profile/orders", "/affiliate/dashboard", "/affiliate-login", "/admin", "/admin/marketing", "/admin-login", "/account"]) {
      expect(isNeverShownPath(p)).toBe(true);
      expect(pageAllows(liveForm(), p)).toBe(false);
    }
    expect(isNeverShownPath("/affiliates-program")).toBe(false);
    expect(pageAllows(liveForm(), "/")).toBe(true);
  });

  it("only these / every page except these, with /blog/* wildcards", () => {
    const only = liveForm({ rules: { pages: { mode: "include", paths: ["/", "/blog/*"] } } });
    expect(pageAllows(only, "/")).toBe(true);
    expect(pageAllows(only, "/blog")).toBe(true);
    expect(pageAllows(only, "/blog/how-to-care")).toBe(true);
    expect(pageAllows(only, "/shop")).toBe(false);
    const except = liveForm({ rules: { pages: { mode: "exclude", paths: ["/shop/*"] } } });
    expect(pageAllows(except, "/shop/men")).toBe(false);
    expect(pageAllows(except, "/about")).toBe(true);
  });

  it("who: new / returning, subscribed, opted-in customers, devices, utm, country", () => {
    const base = liveForm();
    expect(audienceAllows(base, { device: "mobile" })).toBe(true);
    expect(audienceAllows(liveForm({ rules: { audience: { visitors: "new" } } }), { returning: true })).toBe(false);
    expect(audienceAllows(liveForm({ rules: { audience: { visitors: "returning" } } }), { returning: false })).toBe(false);
    expect(audienceAllows(base, { subscribed: true })).toBe(false);
    expect(audienceAllows(base, { customerOptedIn: true })).toBe(false);
    expect(audienceAllows(liveForm({ rules: { audience: { hideSubscribed: false, hideOptedInCustomers: false } } }), { subscribed: true, customerOptedIn: true })).toBe(true);
    // announcements ignore "already subscribed"
    expect(audienceAllows(liveForm({ kind: "announcement" }), { subscribed: true })).toBe(true);
    expect(audienceAllows(liveForm({ rules: { audience: { devices: ["desktop"] } } }), { device: "mobile" })).toBe(false);
    const utm = liveForm({ rules: { audience: { utm: "utm_source=Instagram" } } });
    expect(audienceAllows(utm, { utm: { utm_source: "instagram" } })).toBe(true);
    expect(audienceAllows(utm, { utm: { utm_source: "google" } })).toBe(false);
    expect(audienceAllows(utm, {})).toBe(false);
    const uk = liveForm({ rules: { audience: { countryMode: "include", countries: ["gb"] } } });
    expect(audienceAllows(uk, { country: "GB" })).toBe(true);
    expect(audienceAllows(uk, { country: "US" })).toBe(false);
    expect(audienceAllows(uk, { country: "" })).toBe(false);
    const notUs = liveForm({ rules: { audience: { countryMode: "exclude", countries: ["US"] } } });
    expect(audienceAllows(notUs, { country: "US" })).toBe(false);
    expect(audienceAllows(notUs, { country: "" })).toBe(true);
    expect(needsServerContext([uk])).toBe(true);
    expect(needsServerContext([liveForm({ rules: { audience: { hideOptedInCustomers: false } } })])).toBe(false);
  });

  it("how often: once per visit, every few days, every page view, wait after close, signed up", () => {
    const now = Date.UTC(2026, 11, 7);
    const DAY = 86_400_000;
    const session = liveForm({ rules: { frequency: { mode: "session", afterCloseDays: 0 } } });
    expect(frequencyAllows(session, {}, now)).toBe(true);
    expect(frequencyAllows(session, { shownThisSession: true }, now)).toBe(false);
    const days = liveForm({ rules: { frequency: { mode: "days", everyDays: 3, afterCloseDays: 0 } } });
    expect(frequencyAllows(days, { lastShownAt: now - 2 * DAY }, now)).toBe(false);
    expect(frequencyAllows(days, { lastShownAt: now - 4 * DAY }, now)).toBe(true);
    const always = liveForm({ rules: { frequency: { mode: "always", afterCloseDays: 7 } } });
    expect(frequencyAllows(always, { shownThisSession: true }, now)).toBe(true);
    expect(frequencyAllows(always, { closedAt: now - 3 * DAY }, now)).toBe(false);
    expect(frequencyAllows(always, { closedAt: now - 8 * DAY }, now)).toBe(true);
    expect(frequencyAllows(always, { submitted: true }, now)).toBe(false);
  });

  it("run window", () => {
    const f = liveForm({ rules: { startAt: "2026-12-10T00:00:00Z", endAt: "2026-12-20T23:59:59Z" } });
    expect(scheduleAllows(f, new Date("2026-12-07"))).toBe(false);
    expect(scheduleAllows(f, new Date("2026-12-15"))).toBe(true);
    expect(scheduleAllows(f, new Date("2026-12-21"))).toBe(false);
  });

  it("one popup or slide-in per page: highest priority wins; top bar separately; click forms armed", () => {
    const low = liveForm({ _id: "1".repeat(24), rules: { priority: 1 } });
    const high = liveForm({ _id: "2".repeat(24), type: "slidein", rules: { priority: 50 } });
    const bar = liveForm({ _id: "3".repeat(24), type: "topbar" });
    const click = liveForm({ _id: "4".repeat(24), rules: { priority: 99, trigger: { type: "click" } } });
    const draft = liveForm({ _id: "5".repeat(24), status: "draft", rules: { priority: 500 } });
    const footer = liveForm({ _id: "6".repeat(24), type: "footer", rules: { priority: 900 } });
    const picked = pickFormsForPage([low, high, bar, click, draft, footer], { pathname: "/", device: "desktop" });
    expect(picked.overlay._id).toBe(high._id);
    expect(picked.topbar._id).toBe(bar._id);
    expect(picked.clickOnly.map((f) => f._id)).toEqual([click._id]);
    const none = pickFormsForPage([low], { pathname: "/checkout" });
    expect(none.overlay).toBe(null);
  });

  it("devices and utm helpers", () => {
    expect(deviceFromWidth(375)).toBe("mobile");
    expect(deviceFromWidth(800)).toBe("tablet");
    expect(deviceFromWidth(1440)).toBe("desktop");
    expect(utmFromSearch("?utm_source=ig&x=1&UTM_Campaign=Sale")).toEqual({ utm_source: "ig", utm_campaign: "Sale" });
    expect(parseUtmRule("source=ig")).toEqual({ key: "utm_source", value: "ig" });
    expect(parseUtmRule("nonsense")).toBe(null);
  });

  it("describes the rules in plain English", () => {
    const s = describeRules(liveForm({ rules: { pages: { mode: "include", paths: ["/blog/*"] }, trigger: { type: "scroll", scrollPercent: 40 }, frequency: { mode: "days", everyDays: 3, afterCloseDays: 7 } } }));
    expect(s).toBe("Popup shows on /blog/* after scrolling 40% of the page, to everyone (not to people who already subscribed and signed-in customers who opted in), at most once every 3 days, and not again for 7 days after it is closed.");
    expect(describeRules(liveForm({ type: "footer" }))).toMatch(/footer/i);
  });
});

describe("migration of the old storefront popup", () => {
  it("a newsletter popup becomes a live sign-up popup with the wording it showed", () => {
    const f = mapLegacyPopupToForm({
      enabled: true,
      kind: "newsletter",
      bannerUrl: "https://cdn.test/b.jpg",
      badgeText: "VIP",
      title: "",
      description: "Custom text",
      submitLabel: "",
      delaySeconds: 4,
      frequency: "daily",
      pageRule: "exclude",
      pagePaths: ["/blog/*"],
    });
    expect(f.status).toBe("live");
    expect(f.type).toBe("popup");
    expect(f.kind).toBe("signup");
    expect(f.contentMode).toBe("visual");
    expect(f.visual.image).toBe("https://cdn.test/b.jpg");
    expect(f.visual.imagePosition).toBe("left");
    expect(f.visual.badge).toBe("VIP");
    expect(f.visual.title).toBe(NEWSLETTER_POPUP_DEFAULTS.title);
    expect(f.visual.text).toBe("Custom text");
    expect(f.visual.buttonLabel).toBe(NEWSLETTER_POPUP_DEFAULTS.submitLabel);
    expect(f.visual.consentText).toBe("");
    expect(f.afterSignup.success.text).toBe(NEWSLETTER_POPUP_DEFAULTS.successMessage);
    expect(f.afterSignup.sourceName).toBe("Popup");
    expect(f.rules.trigger).toMatchObject({ type: "delay", delaySeconds: 4 });
    expect(f.rules.frequency).toMatchObject({ mode: "days", everyDays: 1, afterCloseDays: 0 });
    expect(f.rules.pages).toEqual({ mode: "exclude", paths: ["/blog/*"] });
    expect(f.rules.audience.hideSubscribed).toBe(true);
    expect(f.rules.audience.devices).toEqual(["desktop", "tablet", "mobile"]);
  });

  it("an announcement popup keeps its image, text and button link", () => {
    const f = mapLegacyPopupToForm({ enabled: false, kind: "announcement", title: "Sale", description: "50% off", buttonLabel: "Shop", buttonLink: "shop", openInNewTab: true, frequency: "always" });
    expect(f.status).toBe("draft");
    expect(f.kind).toBe("announcement");
    expect(f.visual.imagePosition).toBe("none");
    expect(f.visual.title).toBe("Sale");
    expect(f.announcement).toEqual({ buttonLabel: "Shop", buttonLink: "/shop", openInNewTab: true });
    expect(f.rules.frequency.mode).toBe("always");
    expect(f.rules.audience.hideSubscribed).toBe(false);
    expect(f.rules.pages.mode).toBe("all");
  });

  it("tolerates an empty popup", () => {
    const f = mapLegacyPopupToForm(undefined);
    expect(f.kind).toBe("announcement");
    expect(f.status).toBe("draft");
  });
});

describe("normalizeFormInput", () => {
  it("clamps numbers, drops unknown values and keeps only safe colours and links", () => {
    const f = normalizeFormInput({
      name: "  X  ",
      type: "weird",
      status: "published",
      visual: { style: { background: "red", buttonColor: "#ABC" } },
      announcement: { buttonLink: "javascript:alert(1)" },
      rules: { trigger: { type: "delay", delaySeconds: 99999 }, priority: -5, audience: { devices: ["desktop", "fridge"], countries: ["gb", "zzz"] } },
      afterSignup: { lists: ["nope", "b".repeat(24)], tags: "Popup 10, VIP,vip", notifyEmail: "not-an-email", reward: { mode: "personal", personal: { amount: 500, type: "percent" } } },
    });
    expect(f.name).toBe("X");
    expect(f.type).toBe("popup");
    expect(f.status).toBe("draft");
    expect(f.visual.style.background).toBe("#ffffff");
    expect(f.visual.style.buttonColor).toBe("#ABC");
    expect(f.announcement.buttonLink).toBe("");
    expect(f.rules.trigger.delaySeconds).toBe(600);
    expect(f.rules.priority).toBe(0);
    expect(f.rules.audience.devices).toEqual(["desktop"]);
    expect(f.rules.audience.countries).toEqual(["GB"]);
    expect(f.afterSignup.lists).toEqual(["b".repeat(24)]);
    expect(f.afterSignup.tags).toEqual(["popup-10", "vip"]);
    expect(f.afterSignup.notifyEmail).toBe("");
    expect(f.afterSignup.reward.personal.amount).toBe(100);
  });

  it("footer and section forms cannot be announcements", () => {
    expect(normalizeFormInput({ name: "F", type: "footer", kind: "announcement" }).kind).toBe("signup");
  });

  it("normalizeLink", () => {
    expect(normalizeLink("shop")).toBe("/shop");
    expect(normalizeLink("www.x.com")).toBe("https://www.x.com");
    expect(normalizeLink(" JavaScript:alert(1)")).toBe("");
    expect(normalizeLink("/a?b=1")).toBe("/a?b=1");
  });
});
