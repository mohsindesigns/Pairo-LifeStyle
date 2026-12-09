// Drag & drop sign-up forms (contentMode "blocks"), pure logic, no database: block normalisation
// and validation, the visual-builder conversion, the starters, merge tags, consent wording, the
// save-time checks and a server render of the storefront component.
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  normalizeFormBlocks,
  normalizeFormBlockList,
  prepareFormBlockList,
  validateFormBlockList,
  checkFormBlocks,
  sanitizeBlockHtml,
  cleanLink,
  cleanImage,
  visualToBlocks,
  applyFormMerge,
  applyFormMergeHtml,
  libraryFor,
  createFormBlock,
  missingRequiredField,
  FORM_DESIGN_DEFAULTS,
} from "@/lib/signupForms/blocks";
import { FORM_STARTERS, formStarter, starterForType } from "@/lib/signupForms/starters";
import { blankForm, normalizeFormInput, mapLegacyPopupToForm } from "@/lib/signupForms/defaults";
import { audienceAllows, describeRules, pickFormsForPage } from "@/lib/signupForms/rules";
import { confirmRedirectPath, consentTextFor, formHasReward, publicForm, rewardCodeFor } from "@/lib/signupForms/server";
import { readFormInput } from "@/app/api/admin/marketing/forms/_lib/forms-server";
import { OPT_IN_TEXT } from "@/lib/marketing/consent-text";
import BlocksForm from "@/components/signup-forms/BlocksForm";

const b = (type, props = {}, id) => ({ id: id || `${type}-1`, type, props });
const IDLE = { status: "idle", error: "", result: {}, submit: () => {}, reset: () => {} };

describe("normalizeFormBlocks", () => {
  it("drops unknown blocks, keeps the coupon out of the form and the fields out of the thank-you view", () => {
    const c = normalizeFormBlocks({
      form: [b("email"), b("script"), b("coupon"), b("submit"), { nope: 1 }, "x"],
      success: [b("heading", { text: "Thanks" }, "h"), b("email", {}, "e2"), b("submit", {}, "s2"), b("consent", {}, "c2"), b("coupon", {}, "cp")],
    });
    expect(c.form.map((x) => x.type)).toEqual(["email", "submit"]);
    expect(c.success.map((x) => x.type)).toEqual(["heading", "coupon"]);
  });

  it("keeps one email field, one submit button and one of each field", () => {
    const list = normalizeFormBlockList([b("email", {}, "a"), b("email", {}, "b"), b("submit", {}, "c"), b("submit", {}, "d"), b("first_name", {}, "e"), b("first_name", {}, "f")]);
    expect(list.map((x) => x.id)).toEqual(["a", "c", "e"]);
  });

  it("clamps sizes, checks colours and links, and gives every block a unique id", () => {
    const c = normalizeFormBlocks({
      design: { maxWidth: 99999, padding: -5, background: "red", textColor: "#ABC", layout: "sideways", overlayOpacity: 300, image: "javascript:alert(1)", font: "comic" },
      form: [
        b("heading", { size: 500, weight: 650, color: "blue", align: "middle", text: "  Hi  " }, "dup"),
        b("button", { url: "javascript:alert(1)", label: "Go", radius: 999 }, "dup"),
        b("image", { src: "data:image/png;base64,xx", url: "shop" }, "bad id!"),
        b("logo", { src: "//cdn.test/l.png", width: 5 }),
      ],
    });
    expect(c.design.maxWidth).toBe(1200);
    expect(c.design.padding).toBe(0);
    expect(c.design.background).toBe(FORM_DESIGN_DEFAULTS.background);
    expect(c.design.textColor).toBe("#abc");
    expect(c.design.layout).toBe(FORM_DESIGN_DEFAULTS.layout);
    expect(c.design.overlayOpacity).toBe(95);
    expect(c.design.image).toBe("");
    expect(c.design.font).toBe("inherit");
    const [h, btn, img, logo] = c.form;
    expect(h.props).toMatchObject({ size: 80, weight: 800, color: "", align: "center", text: "Hi" });
    expect(btn.props.url).toBe("");
    expect(btn.props.radius).toBe(60);
    expect(img.props.src).toBe("");
    expect(img.props.url).toBe("/shop");
    expect(logo.props.src).toBe("https://cdn.test/l.png");
    expect(logo.props.width).toBe(24);
    const ids = c.form.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("dup");
    expect(ids[2]).not.toBe("bad id!");
  });

  it("sanitises rich text: no scripts, handlers, styles or unsafe links", () => {
    const html = sanitizeBlockHtml('<p onclick="x()" style="color:red">Hi <a href="javascript:alert(1)">bad</a> <a href="/shop" target="_blank">ok</a><script>alert(1)</script><img src=x onerror=y></p><ul><li><strong>a</strong></li></ul>');
    expect(html).toBe('<p>Hi <a>bad</a> <a href="/shop">ok</a></p><ul><li><strong>a</strong></li></ul>');
    expect(normalizeFormBlocks({ form: [b("text", { html: "<p>x<script>1</script></p>" })] }).form[0].props.html).toBe("<p>x</p>");
  });

  it("links and images", () => {
    expect(cleanLink("shop")).toBe("/shop");
    expect(cleanLink(" JavaScript:alert(1)")).toBe("");
    expect(cleanLink("www.x.com")).toBe("https://www.x.com");
    expect(cleanLink("mailto:a@b.co")).toBe("mailto:a@b.co");
    expect(cleanImage("https://cdn.test/a.jpg")).toBe("https://cdn.test/a.jpg");
    expect(cleanImage("/uploads/a.jpg")).toBe("/uploads/a.jpg");
    expect(cleanImage("data:image/png;base64,AAA")).toBe("");
    expect(cleanImage('https://x.test/a.jpg" onerror="x')).toBe("");
  });

  it("is idempotent", () => {
    const once = normalizeFormBlocks(formStarter("image-left-join").content);
    expect(normalizeFormBlocks(once)).toEqual(once);
  });

  it("the builder's light clean-up keeps what is being typed", () => {
    const list = prepareFormBlockList([b("heading", { text: "Hello " }), b("coupon")], "form");
    expect(list).toHaveLength(1);
    expect(list[0].props.text).toBe("Hello ");
    expect(list[0].props.size).toBe(32);
  });

  it("offers form blocks before sign-up and the coupon after", () => {
    expect(libraryFor("form").map((x) => x.type)).toContain("email");
    expect(libraryFor("form").map((x) => x.type)).not.toContain("coupon");
    expect(libraryFor("success").map((x) => x.type)).toContain("coupon");
    expect(libraryFor("success").map((x) => x.type)).not.toContain("submit");
  });
});

describe("checks", () => {
  it("needs an email field and a submit button; a missing consent box is only a warning", () => {
    expect(checkFormBlocks({ form: [b("email"), b("submit")] })).toMatchObject({ ok: true, hasConsent: false });
    expect(checkFormBlocks({ form: [b("submit")] }).ok).toBe(false);
    expect(checkFormBlocks({ form: [b("email")] }).ok).toBe(false);
    expect(checkFormBlocks(null).ok).toBe(false);

    const issues = validateFormBlockList([b("email"), b("submit", { label: "Go" })], "form");
    expect(issues.filter((i) => i.level === "error")).toHaveLength(0);
    expect(issues.some((i) => i.level === "warning" && /consent/i.test(i.message))).toBe(true);

    const none = validateFormBlockList([b("heading", { text: "Hi" })], "form");
    expect(none.filter((i) => i.level === "error").map((i) => i.message).join(" ")).toMatch(/Email field[\s\S]*|Submit button/);
    expect(none.filter((i) => i.level === "error")).toHaveLength(2);
  });

  it("flags blocks that would look broken", () => {
    const issues = validateFormBlockList([b("email"), b("submit"), b("consent", { text: "" }), b("button", { label: "", url: "" }), b("image", { src: "" })], "form");
    expect(issues.filter((i) => i.level === "error").length).toBeGreaterThanOrEqual(4);
  });

  it("warns when an image layout has no image", () => {
    const issues = validateFormBlockList([b("email"), b("submit"), b("consent")], "form", { layout: "image-left", image: "" });
    expect(issues.some((i) => i.where === "Design")).toBe(true);
  });
});

describe("starters", () => {
  it("are all valid, ready to go live and use unique ids", () => {
    expect(FORM_STARTERS.length).toBeGreaterThanOrEqual(5);
    for (const s of FORM_STARTERS) {
      expect(checkFormBlocks(s.content).ok, s.key).toBe(true);
      expect(normalizeFormBlocks(s.content), s.key).toEqual(s.content);
      const ids = [...s.content.form, ...s.content.success].flatMap((x) => [x.id, ...(x.props.left || []).map((c) => c.id), ...(x.props.right || []).map((c) => c.id)]);
      expect(new Set(ids).size, s.key).toBe(ids.length);
      const errors = validateFormBlockList(s.content.form, "form", { ...s.content.design, image: "https://x.test/a.jpg" }).filter((i) => i.level === "error");
      expect(errors, s.key).toEqual([]);
    }
  });

  it("includes the reference popup: image left, logo, JOIN THE SQUAD, email, consent tick, black Subscribe, small print", () => {
    const s = formStarter("image-left-join");
    expect(s.name).toBe("Image left — join the list");
    expect(s.content.design).toMatchObject({ layout: "image-left", buttonColor: "#000000", closePosition: "inside" });
    expect(s.content.form.map((x) => x.type)).toEqual(["logo", "heading", "text", "email", "consent", "submit", "smallprint"]);
    expect(s.content.form[1].props.text).toBe("JOIN THE SQUAD");
    expect(s.content.form[2].props.html).toContain("Sign up now to receive exclusive offers, promotions and perks.");
    expect(s.content.form[4].props).toMatchObject({ text: "Yes, I'd like to receive email communications", checkbox: true });
    expect(s.content.form[5].props).toMatchObject({ label: "Subscribe", fullWidth: true });
    expect(s.content.form[6].props.text).toBe("Don't worry, we hate spam as much as you do");
    expect(s.content.success.map((x) => x.type)).toContain("coupon");
  });

  it("new forms start in drag & drop with a starter that fits their type", () => {
    for (const type of ["popup", "slidein", "topbar", "footer", "section"]) {
      const f = blankForm(type);
      expect(f.contentMode).toBe("blocks");
      expect(checkFormBlocks(f.blocks).ok).toBe(true);
    }
    expect(starterForType("topbar").key).toBe("topbar");
    expect(blankForm("footer").blocks.design.background).toBe("#000000");
  });
});

describe("visual builder → blocks", () => {
  const visualForm = {
    type: "popup",
    visual: {
      image: "https://cdn.test/p.jpg",
      imagePosition: "left",
      badge: "MEMBERS",
      title: "Join us",
      text: "Line one\nline two\n\nSecond paragraph <b>",
      fields: { firstName: true, phone: true, birthday: false, gender: true },
      buttonLabel: "Count me in",
      emailPlaceholder: "you@example.com",
      consentText: "Email me offers.",
      smallPrint: "No spam.",
      style: { background: "#111111", textColor: "#fafafa", buttonColor: "#ff0000", buttonTextColor: "#000000", corners: "square" },
    },
    afterSignup: { success: { title: "You're in", text: "Check your inbox." } },
  };

  it("maps the image, wording, fields, button, consent, small print and colours", () => {
    const c = visualToBlocks(visualForm);
    expect(c.design).toMatchObject({ layout: "image-left", image: "https://cdn.test/p.jpg", background: "#111111", textColor: "#fafafa", buttonColor: "#ff0000", buttonTextColor: "#000000", radius: 0, inputRadius: 0 });
    expect(c.form.map((x) => x.type)).toEqual(["heading", "heading", "text", "first_name", "email", "phone", "gender", "submit", "consent", "smallprint"]);
    expect(c.form[1].props.text).toBe("Join us");
    expect(c.form[2].props.html).toBe("<p>Line one<br>line two</p><p>Second paragraph &lt;b&gt;</p>");
    expect(c.form.find((x) => x.type === "email").props.placeholder).toBe("you@example.com");
    expect(c.form.find((x) => x.type === "submit").props.label).toBe("Count me in");
    // The visual builder showed the consent wording as text: submitting stays the opt-in.
    expect(c.form.find((x) => x.type === "consent").props).toMatchObject({ text: "Email me offers.", checkbox: false, required: false });
    expect(c.form.find((x) => x.type === "smallprint").props.text).toBe("No spam.");
    expect(c.success.map((x) => x.type)).toEqual(["heading", "text", "coupon"]);
    expect(checkFormBlocks(c).ok).toBe(true);
  });

  it("works for the migrated newsletter popup (no image, no consent line)", () => {
    const legacy = mapLegacyPopupToForm({ enabled: true, kind: "newsletter", title: "", description: "" });
    expect(legacy.blocks).toBeNull();
    const c = visualToBlocks(legacy);
    expect(c.design.layout).toBe("none");
    expect(c.form.some((x) => x.type === "consent")).toBe(false);
    expect(checkFormBlocks(c).ok).toBe(true);
  });
});

describe("merge tags", () => {
  it("fills in the first name (or its fallback) and the code", () => {
    expect(applyFormMerge("Welcome, {{ first_name }}!", { firstName: "Sam" })).toBe("Welcome, Sam!");
    expect(applyFormMerge("Welcome, {{ first_name }}!", {})).toBe("Welcome!");
    expect(applyFormMerge("Hi {{first_name|there}}", {})).toBe("Hi there");
    expect(applyFormMerge("Code: {{ coupon_code }}", { couponCode: "SAM10" })).toBe("Code: SAM10");
    expect(applyFormMergeHtml("<p>Hi {{ first_name|there }}</p>", { firstName: "<b>" })).toBe("<p>Hi &lt;b&gt;</p>");
  });
});

describe("saving and serving", () => {
  const blocksForm = (form, extra = {}) => ({ name: "DnD", type: "popup", contentMode: "blocks", blocks: { form, success: [] }, ...extra });

  it("normalizeFormInput keeps the drag & drop content whichever mode is active", () => {
    const f = normalizeFormInput({ name: "X", contentMode: "visual", blocks: { form: [b("email"), b("submit"), b("bogus")] } });
    expect(f.contentMode).toBe("visual");
    expect(f.blocks.form.map((x) => x.type)).toEqual(["email", "submit"]);
    expect(normalizeFormInput({ name: "X", contentMode: "blocks" }).contentMode).toBe("blocks");
    expect(normalizeFormInput({ name: "X", contentMode: "weird" }, { ...blankForm("popup"), contentMode: "visual" }).contentMode).toBe("visual");
  });

  it("refuses to make a drag & drop form live without an email field and a submit button", () => {
    expect(() => readFormInput(blocksForm([b("submit")], { status: "live" }))).toThrow(/Email field and a Submit button/);
    expect(() => readFormInput(blocksForm([b("email")], { status: "live" }))).toThrow(/Email field and a Submit button/);
    expect(readFormInput(blocksForm([b("email")], { status: "draft" })).status).toBe("draft");
    const ok = readFormInput(blocksForm([b("email"), b("submit")], { status: "live" }));
    expect(ok.status).toBe("live");
    // An existing visual form keeps its mode on save.
    const existing = { ...blankForm("popup"), name: "Old", contentMode: "visual", blocks: null };
    expect(readFormInput({ name: "Old" }, existing).contentMode).toBe("visual");
  });

  it("serves the clean blocks to the shop only in drag & drop mode", () => {
    const doc = { _id: "a".repeat(24), ...blocksForm([b("email"), b("submit"), b("text", { html: "<p>x<script>1</script></p>" })]) };
    expect(publicForm(doc).blocks.form[2].props.html).toBe("<p>x</p>");
    expect(publicForm({ ...doc, contentMode: "visual" }).blocks).toBeNull();
  });

  it("records the consent block's wording as the proof of opt-in", () => {
    const form = (props) => ({ name: "F", contentMode: "blocks", blocks: { form: [b("email"), b("consent", { text: "Yes please", ...props }), b("submit")] } });
    expect(consentTextFor(form({ checkbox: true, required: true }), { consentChecked: true })).toBe("Yes please (F)");
    expect(consentTextFor(form({ checkbox: true, required: false }), { consentChecked: false })).toBe(`${OPT_IN_TEXT.newsletter} (F)`);
    expect(consentTextFor(form({ checkbox: false }))).toBe("Yes please (F)");
    expect(consentTextFor({ name: "F", contentMode: "blocks", blocks: { form: [b("email"), b("submit")] } })).toBe(`${OPT_IN_TEXT.newsletter} (F)`);
    // The other modes are unchanged.
    expect(consentTextFor({ name: "V", contentMode: "visual", visual: { consentText: "Mine" } })).toBe("Mine (V)");
    expect(consentTextFor({ name: "H", contentMode: "html", visual: { consentText: "Mine" } })).toBe(`${OPT_IN_TEXT.newsletter} (H)`);
  });
});

// What the editor sends on Save goes through readFormInput (the PUT route) and is stored with $set; the
// editor then shows what comes back. Anything the save changes looks to the admin like "it did not save".
describe("saving keeps what the editor set", () => {
  const json = (x) => JSON.parse(JSON.stringify(x));
  const create = (body, id = "c".repeat(24)) => json({ ...readFormInput(body), _id: id });
  const put = (doc, body) => json({ ...doc, ...readFormInput(json(body), doc) });
  const setIn = (o, path, v) => {
    const [h, ...rest] = path.split(".");
    return { ...o, [h]: rest.length ? setIn(o?.[h] || {}, rest.join("."), v) : v };
  };
  const getIn = (o, path) => path.split(".").reduce((x, k) => x?.[k], o);
  const edit = (doc, edits) => Object.entries(edits).reduce((o, [k, v]) => setIn(o, k, v), doc);

  it("every visual builder, display rule and After sign-up field comes back as sent", () => {
    const doc = create({ ...blankForm("slidein"), name: "Round trip", status: "draft" });
    const edits = {
      contentMode: "visual",
      "visual.image": "https://cdn.test/a.jpg",
      "visual.imagePosition": "top",
      "visual.badge": "MEMBERS",
      "visual.title": "New title",
      "visual.text": "Line\n\nParagraph",
      "visual.fields.firstName": true,
      "visual.fields.gender": true,
      "visual.buttonLabel": "Count me in",
      "visual.emailPlaceholder": "you@example.com",
      "visual.consentText": "Email me offers.",
      "visual.smallPrint": "No spam.",
      "visual.style.background": "#123456",
      "visual.style.textColor": "#abcdef",
      "visual.style.buttonColor": "#ff0000",
      "visual.style.buttonTextColor": "#00ff00",
      "visual.style.corners": "square",
      "rules.pages.mode": "include",
      "rules.pages.paths": ["/", "/blog/*"],
      "rules.trigger.type": "scroll",
      "rules.trigger.scrollPercent": 70,
      "rules.trigger.pageViews": 4,
      "rules.audience.visitors": "new",
      "rules.audience.hideSubscribed": false,
      "rules.audience.devices": ["desktop"],
      "rules.audience.utm": "utm_source=instagram",
      "rules.audience.countryMode": "include",
      "rules.audience.countries": ["GB", "US"],
      "rules.frequency.mode": "days",
      "rules.frequency.everyDays": 5,
      "rules.frequency.afterCloseDays": 0,
      "rules.startAt": "2026-12-01T00:00:00.000Z",
      "rules.endAt": "2026-12-31T23:59:59.000Z",
      "rules.priority": 50,
      "afterSignup.reward.mode": "personal",
      "afterSignup.reward.personal.type": "fixed",
      "afterSignup.reward.personal.amount": 15,
      "afterSignup.reward.personal.expiresDays": 30,
      "afterSignup.reward.personal.minOrder": 50,
      "afterSignup.success.mode": "redirect",
      "afterSignup.success.redirectUrl": "/welcome",
      "afterSignup.success.autoCloseSeconds": 4,
      "afterSignup.lists": ["a".repeat(24)],
      "afterSignup.tags": ["vip"],
      "afterSignup.sourceName": "Slide-in",
      "afterSignup.doubleOptIn": true,
      "afterSignup.automationId": "b".repeat(24),
      "afterSignup.notifyEmail": "team@example.com",
    };
    const back = put(doc, edit(doc, edits));
    for (const [k, v] of Object.entries(edits)) expect(getIn(back, k), k).toEqual(v);
  });

  it("every drag & drop block setting and design setting comes back as sent", () => {
    const doc = create({ ...blankForm("popup"), name: "Blocks", status: "draft" });
    const design = {
      layout: "image-right", image: "https://cdn.test/p.jpg", imageAlt: "Jacket", imageRatio: 60, imageFocus: "top", maxWidth: 700,
      background: "#fafafa", textColor: "#222222", buttonColor: "#4a2e1d", buttonTextColor: "#fefefe", buttonRadius: 8,
      inputBackground: "#f0f0f0", inputBorder: "#999999", inputText: "#111111", inputRadius: 6, inputHeight: 52,
      overlayColor: "#101010", overlayOpacity: 30, backdropColor: "#202020", backdropOpacity: 50, radius: 20, padding: 24, gap: 18,
      valign: "top", font: "georgia", closeStyle: "square", closePosition: "outside", closeColor: "#ff0000",
    };
    expect(Object.keys(design).sort()).toEqual(Object.keys(FORM_DESIGN_DEFAULTS).sort());
    const pads = { padTop: 6, padBottom: 10 };
    const field = (extra) => ({ showLabel: true, placeholder: "Type here", radius: 4, fullWidth: false, width: 300, align: "left", ...pads, ...extra });
    const form = [
      createFormBlock("logo", { src: "https://cdn.test/l.png", alt: "Logo", width: 140, align: "left", ...pads }),
      createFormBlock("heading", { text: "Hi {{ first_name|there }}", size: 40, weight: 600, color: "#333333", align: "right", uppercase: false, tracking: 5, ...pads }),
      createFormBlock("text", { html: '<p>Hello <strong>you</strong> <a href="/shop">shop</a></p><ul><li><p>one</p></li></ul>', size: 18, color: "#444444", align: "left", ...pads }),
      createFormBlock("image", { src: "https://cdn.test/i.jpg", alt: "Pic", url: "https://example.com/x", width: 300, align: "left", radius: 12, ...pads }),
      createFormBlock("button", { label: "No thanks", action: "close", url: "/shop", variant: "outline", bg: "#00ff00", color: "#0000ff", radius: 20, fullWidth: true, align: "right", size: 16, weight: 800, uppercase: false, ...pads }),
      createFormBlock("email", field({ label: "Your email" })),
      createFormBlock("first_name", field({ label: "Name", required: true, radius: null })),
      createFormBlock("phone", field({ label: "WhatsApp", required: true })),
      createFormBlock("birthday", field({ label: "Birthday", required: false })),
      createFormBlock("gender", field({ label: "Gender", required: true })),
      createFormBlock("consent", { text: "Yes please", checkbox: true, required: false, size: 14, color: "#555555", align: "center", ...pads }),
      createFormBlock("submit", { label: "Join", bg: "#123456", color: "#abcdef", radius: 30, fullWidth: false, width: 200, height: 56, align: "left", size: 15, weight: 900, uppercase: false, ...pads }),
      createFormBlock("smallprint", { text: "Small", size: 10, color: "#666666", align: "right", ...pads }),
      createFormBlock("divider", { color: "#cccccc", thickness: 3, width: 50, align: "left", ...pads }),
      createFormBlock("spacer", { height: 40 }),
      createFormBlock("columns", { gap: 24, valign: "center", ...pads, left: [createFormBlock("heading", { text: "Left", size: 18 })], right: [createFormBlock("button", { label: "Shop", url: "/shop" })] }),
    ];
    const success = [createFormBlock("heading", { text: "Thanks" }), createFormBlock("coupon", { label: "Code", style: "solid", size: 30, align: "left", showCopy: false, ...pads })];
    const sent = { design, form, success };
    const back = put(doc, { ...doc, blocks: sent });
    expect(back.blocks).toEqual(json(sent));
  });

  it("an announcement keeps the drag & drop mode for when it is a sign-up form again; the shop gets its visual content", () => {
    const doc = create({ ...blankForm("popup"), name: "A", status: "draft" });
    expect(doc.contentMode).toBe("blocks");
    const announcement = put(doc, { ...doc, kind: "announcement", status: "live" });
    expect(announcement.contentMode).toBe("blocks");
    expect(announcement.blocks).toEqual(doc.blocks);
    expect(publicForm(announcement)).toMatchObject({ kind: "announcement", contentMode: "visual", blocks: null, html: "" });
    expect(put(announcement, { ...announcement, kind: "signup", status: "draft" }).contentMode).toBe("blocks");
  });

  it("a cleared number box keeps the saved value (instead of a 0 % code, 1-day expiry or 1 % scroll)", () => {
    const doc = put(create({ ...blankForm("popup"), name: "N", status: "draft" }), {});
    const saved = put(doc, edit(doc, {
      "rules.trigger.scrollPercent": 60,
      "rules.trigger.pageViews": 3,
      "rules.frequency.everyDays": 4,
      "rules.priority": 20,
      "afterSignup.reward.mode": "personal",
      "afterSignup.reward.personal.amount": 15,
      "afterSignup.reward.personal.expiresDays": 30,
    }));
    for (const blank of ["", "  ", null]) {
      const back = put(saved, edit(saved, {
        "rules.trigger.scrollPercent": blank,
        "rules.trigger.pageViews": blank,
        "rules.frequency.everyDays": blank,
        "rules.priority": blank,
        "afterSignup.reward.personal.amount": blank,
        "afterSignup.reward.personal.expiresDays": blank,
      }));
      expect(back.rules.trigger).toMatchObject({ scrollPercent: 60, pageViews: 3 });
      expect(back.rules.frequency.everyDays).toBe(4);
      expect(back.rules.priority).toBe(20);
      expect(back.afterSignup.reward.personal).toMatchObject({ amount: 15, expiresDays: 30 });
    }
    // A typed 0 is still a 0 where 0 means something.
    const zero = put(saved, edit(saved, { "rules.trigger.delaySeconds": 0, "rules.frequency.afterCloseDays": 0, "rules.priority": 0 }));
    expect([zero.rules.trigger.delaySeconds, zero.rules.frequency.afterCloseDays, zero.rules.priority]).toEqual([0, 0, 0]);
  });

  it("a saved form missing whole sections can still be saved (no 500)", () => {
    const partial = { _id: "e".repeat(24), name: "Old", type: "popup", status: "draft", contentMode: "visual", visual: {}, rules: {}, afterSignup: {} };
    const out = readFormInput({ name: "Old", visual: { title: "Kept" } }, partial);
    expect(out.visual.title).toBe("Kept");
    expect(out.rules.trigger.type).toBe("delay");
    expect(out.afterSignup.reward).toMatchObject({ mode: "none", personal: { amount: 10 } });
  });

  it("a null or empty number in a block keeps its default; spaces in an image address are encoded, not dropped", () => {
    const c = normalizeFormBlocks({ design: { maxWidth: null, padding: "" }, form: [b("heading", { size: null }), b("spacer", { height: "" }, "s")] });
    expect(c.design.maxWidth).toBe(FORM_DESIGN_DEFAULTS.maxWidth);
    expect(c.design.padding).toBe(FORM_DESIGN_DEFAULTS.padding);
    expect(c.form[0].props.size).toBe(32);
    expect(c.form[1].props.height).toBe(24);
    expect(cleanImage(" https://cdn.test/my photo.jpg ")).toBe("https://cdn.test/my%20photo.jpg");
    expect(cleanImage("https://cdn.test/my%20photo.jpg")).toBe("https://cdn.test/my%20photo.jpg");
  });
});

describe("going live and signing up", () => {
  const live = (id, extra = {}) => publicForm({ ...normalizeFormInput({ ...blankForm("popup"), name: id, status: "live" }), _id: id.repeat(24), ...extra });
  const ctx = { pathname: "/", device: "desktop", now: Date.parse("2026-12-09T12:00:00Z") };

  it("on equal priority the most recently saved popup wins (a new popup is not hidden behind an older one)", () => {
    const older = live("1", { updatedAt: "2026-01-01T00:00:00Z" });
    const newer = live("2", { updatedAt: "2026-12-01T00:00:00Z" });
    expect(pickFormsForPage([older, newer], ctx).overlay._id).toBe(newer._id);
    expect(pickFormsForPage([newer, older], ctx).overlay._id).toBe(newer._id);
    // The priority number still comes first.
    const boosted = { ...older, rules: { ...older.rules, priority: 11 } };
    expect(pickFormsForPage([boosted, newer], ctx).overlay._id).toBe(older._id);
  });

  it("no device ticked means nobody sees the form, as the editor says", () => {
    const f = live("3");
    const none = { ...f, rules: { ...f.rules, audience: { ...f.rules.audience, devices: [] } } };
    expect(audienceAllows(none, { device: "mobile" })).toBe(false);
    expect(pickFormsForPage([none], ctx).overlay).toBeNull();
    expect(describeRules(none)).toMatch(/nobody/);
    expect(audienceAllows(f, { device: "mobile" })).toBe(true);
  });

  it("reports the first required field left empty (checked by the subscribe API as well as the browser)", () => {
    const content = { form: [b("email"), b("first_name", { label: "First name", required: true }), b("phone", { required: false }, "p"), b("gender", { label: "", required: true }, "g"), b("submit")] };
    expect(missingRequiredField(content, {})).toEqual({ type: "first_name", label: "First name", message: "Please enter your first name." });
    expect(missingRequiredField(content, { first_name: "Sam", gender: " " })).toEqual({ type: "gender", label: "Gender", message: "Please choose your gender." });
    expect(missingRequiredField(content, { first_name: "Sam", gender: "Woman" })).toBeNull();
    expect(missingRequiredField({ form: [b("email"), b("submit")] }, {})).toBeNull();
  });

  it("a reward that cannot give a code is not announced, and no 0-value personal code is made", async () => {
    const reward = (r) => ({ afterSignup: { reward: r } });
    expect(formHasReward(reward({ mode: "coupon", couponId: "" }))).toBe(false);
    expect(formHasReward(reward({ mode: "coupon", couponId: "a".repeat(24) }))).toBe(true);
    expect(formHasReward(reward({ mode: "personal", personal: { amount: 0 } }))).toBe(false);
    expect(formHasReward(reward({ mode: "personal", personal: { amount: 10 } }))).toBe(true);
    expect(formHasReward(reward({ mode: "none" }))).toBe(false);
    expect(await rewardCodeFor(reward({ mode: "personal", personal: { amount: 0 } }), { email: "a@b.co" })).toBe("");
  });

  it("a confirmed double opt-in goes only to a shop page, with the code", () => {
    expect(confirmRedirectPath("/welcome", "SAM10")).toBe("/welcome?code=SAM10");
    expect(confirmRedirectPath("/welcome?x=1#top", "SAM10")).toBe("/welcome?x=1&code=SAM10#top");
    expect(confirmRedirectPath("/welcome", "")).toBe("/welcome");
    expect(confirmRedirectPath("/bienvenue-été", "")).toBe("/bienvenue-%C3%A9t%C3%A9");
    for (const bad of ["//evil.test/x", "/\\evil.test/x", "https://evil.test/", "mailto:a@b.co", ""]) expect(confirmRedirectPath(bad, "C"), bad).toBe("");
  });
});

describe("storefront rendering", () => {
  const starter = formStarter("image-left-join");
  const form = { _id: "f1", name: "Squad", type: "popup", contentMode: "blocks", blocks: { ...starter.content, design: { ...starter.content.design, image: "https://cdn.test/p.jpg" } }, afterSignup: {} };

  it("renders the form as real, labelled inputs (no injected HTML for the fields)", () => {
    const html = renderToStaticMarkup(createElement(BlocksForm, { form, placement: "popup", sub: IDLE, onClose: () => {} }));
    expect(html).toContain("JOIN THE SQUAD");
    expect(html).toMatch(/<input[^>]*type="email"/);
    expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*class="sr-only"[^>]*>Email/);
    expect(html).toMatch(/<input[^>]*type="checkbox"/);
    expect(html).toContain("Yes, I&#x27;d like to receive email communications");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Subscribe<\/button>/);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('name="hp_field"');
    expect(html).toContain("cdn.test/p.jpg");
    expect(html).not.toContain("data-eb-id");
  });

  it("shows the thank-you blocks with the code after a sign-up, and marks blocks for the builder", () => {
    const done = renderToStaticMarkup(createElement(BlocksForm, { form, sub: { ...IDLE, status: "success", result: { firstName: "Sam", couponCode: "SAM10" } } }));
    expect(done).toContain("Welcome, Sam");
    expect(done).toContain("SAM10");
    expect(done).not.toMatch(/type="email"/);
    const editing = renderToStaticMarkup(createElement(BlocksForm, { form, sub: IDLE, editing: { state: "form" } }));
    expect((editing.match(/data-eb-id=/g) || []).length).toBe(starter.content.form.length);
  });

  it("shows the error message under the submit button", () => {
    const html = renderToStaticMarkup(createElement(BlocksForm, { form, sub: { ...IDLE, status: "error", error: "Please enter a valid email address." } }));
    expect(html).toMatch(/role="alert"[^>]*>Please enter a valid email address\./);
  });
});
