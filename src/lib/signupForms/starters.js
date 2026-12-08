// Starter layouts for the drag & drop sign-up form builder ("Start from"). Each one is a complete
// { design, form, success } content; `type` is the form type it is made for (applying it offers to
// switch the form to that type). Copy rules: honest claims only (no invented discounts or numbers).
// Panel images are left empty: the person picks one from the Media Library (an image the form
// already has is kept when a starter is applied).

import { defaultFormProps, normalizeFormBlocks } from "./blocks";

function make(key, list) {
  return list.map(([type, props = {}], i) => ({ id: `${key}-${i + 1}`, type, props: { ...defaultFormProps(type), ...props } }));
}

const GREY = "#737373";
const SPAM = "Don't worry, we hate spam as much as you do";

const thankYou = (key, { align = "center", dark = false, compact = false } = {}) =>
  make(`${key}-ty`, [
    ...(compact ? [] : [["logo", { width: 110, align }]]),
    ["heading", { text: "Welcome, {{ first_name }}", size: compact ? 15 : 30, weight: 800, uppercase: !compact, align }],
    ["text", { html: "<p>Thanks for signing up. Keep an eye on your inbox for new arrivals, offers and perks.</p>", size: compact ? 13 : 15, align }],
    ["coupon", { align, size: compact ? 15 : 22, style: dark ? "solid" : "dashed" }],
    ...(compact ? [] : [["button", { label: "Start shopping", url: "/shop", fullWidth: true, align }]]),
  ]);

export const FORM_STARTERS = [
  {
    key: "image-left-join",
    name: "Image left — join the list",
    description: "Photo on the left; logo, bold heading, email, consent tick and a black Subscribe button on the right.",
    type: "popup",
    content: {
      design: {
        layout: "image-left",
        imageRatio: 50,
        maxWidth: 820,
        background: "#ffffff",
        textColor: "#111111",
        buttonColor: "#000000",
        buttonTextColor: "#ffffff",
        buttonRadius: 0,
        inputBorder: "#111111",
        inputRadius: 0,
        inputHeight: 48,
        radius: 0,
        padding: 48,
        gap: 14,
        valign: "center",
        closeStyle: "plain",
        closePosition: "inside",
      },
      form: make("ilj", [
        ["logo", { width: 120, align: "center", padBottom: 6 }],
        ["heading", { text: "JOIN THE SQUAD", size: 36, weight: 800, uppercase: true, align: "center" }],
        ["text", { html: "<p>Sign up now to receive exclusive offers, promotions and perks.</p>", size: 15, align: "center", padBottom: 4 }],
        ["email", { placeholder: "Email address" }],
        ["consent", { text: "Yes, I'd like to receive email communications", checkbox: true, required: true, size: 13, align: "left" }],
        ["submit", { label: "Subscribe", fullWidth: true, height: 50 }],
        ["smallprint", { text: SPAM, size: 12, color: GREY, align: "center" }],
      ]),
      success: thankYou("ilj"),
    },
  },
  {
    key: "centred",
    name: "Centred — no image",
    description: "A compact centred card: heading, short text, first name and email.",
    type: "popup",
    content: {
      design: { layout: "none", maxWidth: 460, radius: 16, padding: 40, gap: 12, buttonRadius: 10, inputRadius: 10, closeStyle: "circle" },
      form: make("cen", [
        ["heading", { text: "The PAIRO list", size: 28, weight: 800, uppercase: true }],
        ["text", { html: "<p>New arrivals, restocks and members-only offers, straight to your inbox.</p>", size: 15 }],
        ["first_name", { placeholder: "First name" }],
        ["email", { placeholder: "Email address" }],
        ["submit", { label: "Sign me up" }],
        ["consent", { text: "Yes, I'd like to receive email communications", checkbox: true, required: true, size: 12 }],
        ["smallprint", { text: "Unsubscribe any time.", color: GREY }],
      ]),
      success: thankYou("cen"),
    },
  },
  {
    key: "background",
    name: "Full-bleed background image",
    description: "Your photo behind the whole popup with a dark overlay and light text.",
    type: "popup",
    content: {
      design: {
        layout: "background",
        maxWidth: 560,
        background: "#1a1a1a",
        textColor: "#ffffff",
        buttonColor: "#ffffff",
        buttonTextColor: "#111111",
        buttonRadius: 60,
        inputRadius: 60,
        inputBorder: "#ffffff",
        overlayColor: "#000000",
        overlayOpacity: 55,
        radius: 12,
        padding: 56,
        gap: 12,
        closeStyle: "circle",
        closeColor: "#ffffff",
      },
      form: make("bg", [
        ["heading", { text: "First in line", size: 34, weight: 800, uppercase: true }],
        ["text", { html: "<p>Early access to new leather, restocks and private sales.</p>", size: 16, padBottom: 6 }],
        ["email", { placeholder: "Your email address", fullWidth: false, width: 360 }],
        ["submit", { label: "Join", fullWidth: false, width: 360 }],
        ["consent", { text: "Yes, I'd like to receive email communications", checkbox: true, required: true, size: 12, align: "center" }],
      ]),
      success: thankYou("bg", { dark: true }),
    },
  },
  {
    key: "topbar",
    name: "Slim top bar",
    description: "One line across the top of the page: a short message, email and a button.",
    type: "topbar",
    content: {
      design: {
        layout: "none",
        maxWidth: 1100,
        background: "#111111",
        textColor: "#ffffff",
        buttonColor: "#ffffff",
        buttonTextColor: "#111111",
        inputBorder: "#ffffff",
        inputHeight: 38,
        inputRadius: 4,
        buttonRadius: 4,
        radius: 0,
        padding: 10,
        gap: 10,
        closeStyle: "plain",
        closeColor: "#ffffff",
      },
      form: make("tb", [
        ["heading", { text: "New drops first. No spam.", size: 14, weight: 700, uppercase: false }],
        ["email", { placeholder: "Email address", fullWidth: false, width: 240 }],
        ["submit", { label: "Sign up", fullWidth: false, width: 120, height: 38, size: 12 }],
        ["consent", { text: "By signing up you agree to receive our emails.", checkbox: false, required: false, size: 11 }],
      ]),
      success: thankYou("tb", { compact: true, dark: true }),
    },
  },
  {
    key: "slidein",
    name: "Slide-in card",
    description: "A small card in the corner with a photo on top.",
    type: "slidein",
    content: {
      design: { layout: "image-top", maxWidth: 380, radius: 14, padding: 24, gap: 10, buttonRadius: 8, inputRadius: 8, inputHeight: 44, closeStyle: "circle" },
      form: make("si", [
        ["heading", { text: "Stay in the loop", size: 22, weight: 800, uppercase: true, align: "left" }],
        ["text", { html: "<p>Restocks, new colours and offers, now and then.</p>", size: 14, align: "left" }],
        ["email", { placeholder: "Email address" }],
        ["submit", { label: "Subscribe", height: 44 }],
        ["consent", { text: "Yes, I'd like to receive email communications", checkbox: true, required: true, size: 12 }],
      ]),
      success: thankYou("si", { align: "left" }),
    },
  },
  {
    key: "blank",
    name: "Blank",
    description: "Just the email field, a consent tick and the button.",
    type: null,
    content: {
      design: {},
      form: make("bl", [
        ["email", {}],
        ["consent", {}],
        ["submit", {}],
      ]),
      success: make("bl-ty", [["heading", { text: "Thanks for signing up!", size: 22 }], ["coupon", {}]]),
    },
  },
].map((s) => ({ ...s, content: normalizeFormBlocks(s.content) }));

export const DEFAULT_FORM_STARTER = "image-left-join";

export function formStarter(key) {
  return FORM_STARTERS.find((s) => s.key === key) || null;
}

/** The starter a brand-new form of `type` begins with. */
export function starterForType(type) {
  if (type === "topbar") return formStarter("topbar");
  if (type === "slidein") return formStarter("slidein");
  if (type === "footer" || type === "section") return formStarter("centred");
  return formStarter(DEFAULT_FORM_STARTER);
}
