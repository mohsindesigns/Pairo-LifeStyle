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
  FORM_DESIGN_DEFAULTS,
} from "@/lib/signupForms/blocks";
import { FORM_STARTERS, formStarter, starterForType } from "@/lib/signupForms/starters";
import { blankForm, normalizeFormInput, mapLegacyPopupToForm } from "@/lib/signupForms/defaults";
import { consentTextFor, publicForm } from "@/lib/signupForms/server";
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
