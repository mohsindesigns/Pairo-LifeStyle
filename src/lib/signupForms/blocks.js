import { Parser } from "htmlparser2";
import { isSafeUrl } from "@/lib/richHtml";
import { newBlockId } from "@/components/admin/marketing/builder/blocks";

// Drag & drop mode of a sign-up form (contentMode "blocks"). Client-safe and pure: the admin
// builder, the storefront renderer (src/components/signup-forms/BlocksForm.js) and the admin API
// (normalisation on save) all use this module.
//
// Stored on the form as `blocks: { design, form: [block], success: [block] }`:
// - design: the frame (layout, panel image, sizes, colours, close button), see FORM_DESIGN_DEFAULTS;
// - form: what the visitor sees before signing up (exactly one email field and one submit button);
// - success: the thank-you view built from blocks (heading, text, coupon code, button…).
// A block is { id, type, props }; two-column blocks hold { left: [block], right: [block] }.

// ── catalogue ──────────────────────────────────────────────────────────────────────────────────

export const FORM_BLOCK_LIBRARY = [
  { type: "logo", label: "Logo", group: "Content", hint: "Your logo or any small image" },
  { type: "heading", label: "Heading", group: "Content", hint: "A big, bold title" },
  { type: "text", label: "Text", group: "Content", hint: "Paragraphs, bold, links" },
  { type: "image", label: "Image", group: "Content", hint: "A photo or banner" },
  { type: "button", label: "Button", group: "Content", hint: "A link, or a ‘No thanks’ that closes" },
  { type: "email", label: "Email field", group: "Form", hint: "Required: one per form" },
  { type: "first_name", label: "First name", group: "Form", hint: "Saved on the contact" },
  { type: "phone", label: "Phone / WhatsApp", group: "Form", hint: "Saved on the contact" },
  { type: "birthday", label: "Birthday", group: "Form", hint: "Day and month" },
  { type: "gender", label: "Gender", group: "Form", hint: "A short drop-down" },
  { type: "consent", label: "Consent", group: "Form", hint: "Checkbox with your opt-in wording" },
  { type: "submit", label: "Submit button", group: "Form", hint: "Required: one per form" },
  { type: "smallprint", label: "Small print", group: "Form", hint: "A short grey note" },
  { type: "coupon", label: "Coupon code", group: "After sign-up", hint: "Shows the reward code" },
  { type: "columns", label: "Two columns", group: "Layout", hint: "Side by side, stacks on phones" },
  { type: "divider", label: "Divider", group: "Layout", hint: "A thin rule" },
  { type: "spacer", label: "Spacer", group: "Layout", hint: "Empty vertical space" },
];

export const FORM_BLOCK_LABELS = Object.fromEntries(FORM_BLOCK_LIBRARY.map((b) => [b.type, b.label]));
export const FIELD_TYPES = ["email", "first_name", "phone", "birthday", "gender"];
/** Blocks that only make sense before signing up. */
export const FORM_ONLY_TYPES = [...FIELD_TYPES, "consent", "submit"];
/** Blocks that only make sense after signing up. */
export const SUCCESS_ONLY_TYPES = ["coupon"];
/** Blocks at most once per form. */
export const SINGLE_TYPES = ["email", "first_name", "phone", "birthday", "gender", "consent", "submit"];
/** Block types allowed inside a two-column block. */
export const FORM_COLUMN_CHILD_TYPES = ["logo", "heading", "text", "image", "button", "divider", "spacer"];
const KNOWN = new Set(FORM_BLOCK_LIBRARY.map((b) => b.type));

/** Library entries for one state ("form" or "success"). */
export function libraryFor(state) {
  return FORM_BLOCK_LIBRARY.filter((b) => (state === "success" ? !FORM_ONLY_TYPES.includes(b.type) : !SUCCESS_ONLY_TYPES.includes(b.type)));
}

export const LAYOUTS = [
  { id: "image-left", label: "Image left" },
  { id: "image-right", label: "Image right" },
  { id: "image-top", label: "Image top" },
  { id: "background", label: "Background image" },
  { id: "none", label: "No image" },
];
export const IMAGE_LAYOUTS = ["image-left", "image-right", "image-top", "background"];

export const FORM_FONTS = [
  { id: "inherit", label: "Site font", stack: "inherit" },
  { id: "jakarta", label: "Plus Jakarta Sans", stack: "'Plus Jakarta Sans', Arial, sans-serif" },
  { id: "helvetica", label: "Helvetica", stack: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  { id: "system", label: "System UI", stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" },
  { id: "georgia", label: "Georgia (serif)", stack: "Georgia, 'Times New Roman', Times, serif" },
];
export const formFontStack = (id) => (FORM_FONTS.find((f) => f.id === id) || FORM_FONTS[0]).stack;

export const FORM_DESIGN_DEFAULTS = {
  layout: "none",
  image: "",
  imageAlt: "",
  imageRatio: 45,
  imageFocus: "center",
  maxWidth: 480,
  background: "#ffffff",
  textColor: "#171717",
  buttonColor: "#000000",
  buttonTextColor: "#ffffff",
  buttonRadius: 0,
  inputBackground: "#ffffff",
  inputBorder: "#8c8c8c", // 3.4:1 on white: input borders need at least 3:1 to be seen (#d4d4d4 was 1.5:1)
  inputText: "#171717",
  inputRadius: 0,
  inputHeight: 48,
  overlayColor: "#000000",
  overlayOpacity: 45,
  backdropColor: "#000000",
  backdropOpacity: 65,
  radius: 0,
  padding: 40,
  gap: 12,
  valign: "center",
  font: "inherit",
  closeStyle: "plain",
  closePosition: "inside",
  closeColor: "",
};

/** Merge tags the form builder offers (thank-you view; first_name also works with a fallback). */
export const FORM_MERGE_TAGS = [
  { tag: "{{ first_name }}", label: "First name" },
  { tag: "{{ first_name|there }}", label: "First name, or “there”" },
  { tag: "{{ coupon_code }}", label: "Reward code (thank-you view)" },
];

export const GENDER_CHOICES = ["Woman", "Man", "Prefer not to say"];
export const DEFAULT_CONSENT_WORDING = "Yes, I'd like to receive email communications";

const pad = (top, bottom) => ({ padTop: top, padBottom: bottom });

export function defaultFormProps(type) {
  switch (type) {
    case "logo":
      return { src: "", alt: "", width: 120, align: "center", ...pad(0, 8) };
    case "heading":
      return { text: "Join the list", size: 32, weight: 800, color: "", align: "center", uppercase: true, tracking: 0, ...pad(0, 0) };
    case "text":
      return { html: "<p>Sign up for new arrivals, restocks and offers.</p>", size: 15, color: "", align: "center", ...pad(0, 0) };
    case "image":
      return { src: "", alt: "", url: "", width: "full", align: "center", radius: 0, ...pad(0, 0) };
    case "button":
      return { label: "Shop now", action: "link", url: "/shop", variant: "solid", bg: "", color: "", radius: null, fullWidth: false, align: "center", size: 14, weight: 700, uppercase: true, ...pad(4, 4) };
    case "email":
      return { label: "Email", showLabel: false, placeholder: "Email address", radius: null, fullWidth: true, width: 320, align: "center", ...pad(0, 0) };
    case "first_name":
      return { label: "First name", showLabel: false, placeholder: "First name", required: false, radius: null, fullWidth: true, width: 320, align: "center", ...pad(0, 0) };
    case "phone":
      return { label: "Phone / WhatsApp", showLabel: false, placeholder: "Phone / WhatsApp", required: false, radius: null, fullWidth: true, width: 320, align: "center", ...pad(0, 0) };
    case "birthday":
      return { label: "Birthday", showLabel: false, placeholder: "Birthday (DD/MM)", required: false, radius: null, fullWidth: true, width: 320, align: "center", ...pad(0, 0) };
    case "gender":
      return { label: "Gender", showLabel: false, placeholder: "Gender (optional)", required: false, radius: null, fullWidth: true, width: 320, align: "center", ...pad(0, 0) };
    case "consent":
      return { text: DEFAULT_CONSENT_WORDING, checkbox: true, required: true, size: 13, color: "", align: "left", ...pad(0, 0) };
    case "submit":
      return { label: "Subscribe", bg: "", color: "", radius: null, fullWidth: true, width: 240, height: 48, align: "center", size: 14, weight: 700, uppercase: true, ...pad(4, 0) };
    case "smallprint":
      return { text: "No spam. Unsubscribe any time.", size: 12, color: "", align: "center", ...pad(0, 0) };
    case "coupon":
      return { label: "Your code", style: "dashed", size: 22, align: "center", showCopy: true, ...pad(4, 4) };
    case "divider":
      return { color: "", thickness: 1, width: 100, align: "center", ...pad(4, 4) };
    case "spacer":
      return { height: 24 };
    case "columns":
      return {
        gap: 16,
        valign: "top",
        ...pad(0, 0),
        left: [{ id: newBlockId(), type: "heading", props: { ...defaultFormProps("heading"), text: "Left", size: 18, align: "left" } }],
        right: [{ id: newBlockId(), type: "heading", props: { ...defaultFormProps("heading"), text: "Right", size: 18, align: "left" } }],
      };
    default:
      return {};
  }
}

export function createFormBlock(type, props) {
  return { id: newBlockId(), type, props: { ...defaultFormProps(type), ...(props || {}) } };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const deepCopy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Copy of a block with fresh ids (including the blocks inside columns). */
export function cloneFormBlock(block) {
  const copy = deepCopy(block);
  copy.id = newBlockId();
  if (copy.type === "columns" && isObj(copy.props)) {
    for (const side of ["left", "right"]) copy.props[side] = (Array.isArray(copy.props[side]) ? copy.props[side] : []).map((c) => ({ ...c, id: newBlockId() }));
  }
  return copy;
}

// ── sanitising ─────────────────────────────────────────────────────────────────────────────────

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const isHex = (v) => typeof v === "string" && HEX.test(v.trim());
const color = (v, fallback = "") => (isHex(v) ? v.trim().toLowerCase() : fallback);
const str = (v, max) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, max);
const text = (v, max) => String(v ?? "").replace(/\u0000/g, "").replace(/\r\n/g, "\n").slice(0, max);
const int = (v, min, max, fallback) => {
  // null (a NaN sent as JSON), "" and booleans are not numbers: Number() would read them as 0 / 1.
  if (v === null || typeof v === "boolean" || (typeof v === "string" && !v.trim())) return fallback;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const bool = (v, fallback = false) => (v === undefined ? fallback : v === true || v === "true");
const optInt = (v, min, max) => (v === null || v === undefined || v === "" ? null : int(v, min, max, null));
const ALIGNS = ["left", "center", "right"];

/** A link typed by an admin: site paths, http(s), mailto and tel only. "" when unusable. */
export function cleanLink(raw) {
  const v = str(raw, 1000).replace(/[\u0000-\u001f\u007f]/g, "");
  if (!v) return "";
  if (/^(https?:\/\/|mailto:|tel:)/i.test(v)) return isSafeUrl(v) ? v : "";
  if (/^\/(?!\/)/.test(v) || v.startsWith("#")) return v;
  if (/^www\./i.test(v)) return `https://${v}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return "";
  return `/${v}`;
}

/** An image address: http(s) or a site path. "" otherwise (no data:, no javascript:). Spaces are encoded, not dropped. */
export function cleanImage(raw) {
  const v = str(raw, 1000).replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s/g, "%20");
  if (!v) return "";
  if (/^https?:\/\/[^\s"'<>]+$/i.test(v)) return v;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(v)) return v;
  if (/^\/\/[^\s"'<>]+$/.test(v)) return `https:${v}`;
  return "";
}

const RICH_TAGS = new Set(["p", "br", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li"]);
const RICH_DROP = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "textarea", "title", "svg", "math", "select", "option", "head"]);
const escText = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => escText(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Rich text of a text block: paragraphs, bold, italic, underline, lists and safe links only. */
export function sanitizeBlockHtml(html) {
  if (typeof html !== "string" || !html) return "";
  let out = "";
  let drop = 0;
  const open = [];
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (drop || RICH_DROP.has(name)) {
          if (name !== "br") drop += 1;
          return;
        }
        if (!RICH_TAGS.has(name)) return;
        let attrs = "";
        if (name === "a") {
          const href = cleanLink(attribs.href);
          if (href) attrs = ` href="${escAttr(href)}"`;
        }
        out += `<${name}${attrs}>`;
        if (name !== "br") open.push(name);
      },
      ontext(t) {
        if (!drop) out += escText(t);
      },
      onclosetag(name) {
        if (drop) {
          if (name !== "br") drop -= 1;
          return;
        }
        if (!RICH_TAGS.has(name) || name === "br") return;
        const at = open.lastIndexOf(name);
        if (at === -1) return;
        while (open.length > at) out += `</${open.pop()}>`;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true }
  );
  parser.write(html.slice(0, 20000));
  parser.end();
  while (open.length) out += `</${open.pop()}>`;
  return out.slice(0, 8000);
}

/** Plain text as rich-text paragraphs (used when converting visual-builder content). */
export function textToHtml(value) {
  const t = String(value ?? "").trim();
  if (!t) return "";
  return t
    .split(/\n{2,}/)
    .map((para) => `<p>${escText(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const padProps = (p) => ({ padTop: int(p.padTop, 0, 120, 0), padBottom: int(p.padBottom, 0, 120, 0) });

function cleanProps(type, raw) {
  const d = defaultFormProps(type === "columns" ? "spacer" : type);
  const p = { ...d, ...(isObj(raw) ? raw : {}) };
  const align = pick(p.align, ALIGNS, d.align || "center");
  switch (type) {
    case "logo":
      return { src: cleanImage(p.src), alt: str(p.alt, 200), width: int(p.width, 24, 400, d.width), align, ...padProps(p) };
    case "heading":
      return {
        text: text(p.text, 300).trim(),
        size: int(p.size, 10, 80, d.size),
        weight: pick(int(p.weight, 100, 900, d.weight), [400, 500, 600, 700, 800, 900], d.weight),
        color: color(p.color),
        align,
        uppercase: bool(p.uppercase, d.uppercase),
        tracking: int(p.tracking, -10, 40, 0),
        ...padProps(p),
      };
    case "text":
      return { html: sanitizeBlockHtml(p.html), size: int(p.size, 10, 32, d.size), color: color(p.color), align, ...padProps(p) };
    case "image":
      return {
        src: cleanImage(p.src),
        alt: str(p.alt, 200),
        url: cleanLink(p.url),
        width: p.width === "full" ? "full" : int(p.width, 40, 1200, 320),
        align,
        radius: int(p.radius, 0, 60, 0),
        ...padProps(p),
      };
    case "button":
      return {
        label: str(p.label, 80),
        action: pick(p.action, ["link", "close"], "link"),
        url: cleanLink(p.url),
        variant: pick(p.variant, ["solid", "outline", "link"], "solid"),
        bg: color(p.bg),
        color: color(p.color),
        radius: optInt(p.radius, 0, 60),
        fullWidth: bool(p.fullWidth),
        align,
        size: int(p.size, 10, 28, d.size),
        weight: pick(int(p.weight, 100, 900, d.weight), [400, 500, 600, 700, 800, 900], d.weight),
        uppercase: bool(p.uppercase, d.uppercase),
        ...padProps(p),
      };
    case "email":
    case "first_name":
    case "phone":
    case "birthday":
    case "gender":
      return {
        label: str(p.label, 80) || d.label,
        showLabel: bool(p.showLabel),
        placeholder: str(p.placeholder, 120),
        ...(type === "email" ? {} : { required: bool(p.required) }),
        radius: optInt(p.radius, 0, 60),
        fullWidth: bool(p.fullWidth, true),
        width: int(p.width, 120, 800, d.width),
        align,
        ...padProps(p),
      };
    case "consent":
      return {
        text: text(p.text, 600).trim(),
        checkbox: bool(p.checkbox, true),
        required: bool(p.required, true),
        size: int(p.size, 10, 20, d.size),
        color: color(p.color),
        align,
        ...padProps(p),
      };
    case "submit":
      return {
        label: str(p.label, 80),
        bg: color(p.bg),
        color: color(p.color),
        radius: optInt(p.radius, 0, 60),
        fullWidth: bool(p.fullWidth, true),
        width: int(p.width, 80, 800, d.width),
        height: int(p.height, 32, 80, d.height),
        align,
        size: int(p.size, 10, 28, d.size),
        weight: pick(int(p.weight, 100, 900, d.weight), [400, 500, 600, 700, 800, 900], d.weight),
        uppercase: bool(p.uppercase, d.uppercase),
        ...padProps(p),
      };
    case "smallprint":
      return { text: text(p.text, 400).trim(), size: int(p.size, 9, 18, d.size), color: color(p.color), align, ...padProps(p) };
    case "coupon":
      return { label: str(p.label, 80), style: pick(p.style, ["dashed", "solid", "plain"], "dashed"), size: int(p.size, 12, 40, d.size), align, showCopy: bool(p.showCopy, true), ...padProps(p) };
    case "divider":
      return { color: color(p.color), thickness: int(p.thickness, 1, 8, 1), width: int(p.width, 10, 100, 100), align, ...padProps(p) };
    case "spacer":
      return { height: int(p.height, 4, 200, 24) };
    default:
      return {};
  }
}

function normalizeChildren(list, seen) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const c of list.slice(0, 8)) {
    if (!isObj(c) || !FORM_COLUMN_CHILD_TYPES.includes(c.type)) continue;
    const id = typeof c.id === "string" && ID_RE.test(c.id) && !seen.has(c.id) ? c.id : newBlockId();
    seen.add(id);
    out.push({ id, type: c.type, props: cleanProps(c.type, c.props) });
  }
  return out;
}

/**
 * A clean block list for one state: known types only (form-only blocks are dropped from the
 * thank-you view and the coupon from the form), unique ids, every prop typed and clamped, colours
 * and links checked, rich text sanitised, at most one of each field / consent / submit.
 */
export function normalizeFormBlockList(input, state = "form", seenIds = new Set()) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  const once = new Set();
  for (const b of list.slice(0, 60)) {
    if (!isObj(b) || !KNOWN.has(b.type)) continue;
    if (state === "success" && FORM_ONLY_TYPES.includes(b.type)) continue;
    if (state !== "success" && SUCCESS_ONLY_TYPES.includes(b.type)) continue;
    if (SINGLE_TYPES.includes(b.type)) {
      if (once.has(b.type)) continue;
      once.add(b.type);
    }
    const id = typeof b.id === "string" && ID_RE.test(b.id) && !seenIds.has(b.id) ? b.id : newBlockId();
    seenIds.add(id);
    if (b.type === "columns") {
      const p = isObj(b.props) ? b.props : {};
      out.push({
        id,
        type: "columns",
        props: {
          gap: int(p.gap, 0, 64, 16),
          valign: pick(p.valign, ["top", "center"], "top"),
          ...padProps(p),
          left: normalizeChildren(p.left, seenIds),
          right: normalizeChildren(p.right, seenIds),
        },
      });
      continue;
    }
    out.push({ id, type: b.type, props: cleanProps(b.type, b.props) });
  }
  return out;
}

/**
 * The builder's light clean-up while editing (normalizeFormBlockList trims and clamps, which would
 * fight typing): known types for the state, one of each single block, unique ids and the default
 * props filled in. Values are cleaned for real when the form is saved.
 */
export function prepareFormBlockList(input, state = "form") {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const once = new Set();
  const out = [];
  const idFor = (v) => {
    const id = typeof v === "string" && ID_RE.test(v) && !seen.has(v) ? v : newBlockId();
    seen.add(id);
    return id;
  };
  for (const b of list.slice(0, 60)) {
    if (!isObj(b) || !KNOWN.has(b.type)) continue;
    if (state === "success" ? FORM_ONLY_TYPES.includes(b.type) : SUCCESS_ONLY_TYPES.includes(b.type)) continue;
    if (SINGLE_TYPES.includes(b.type)) {
      if (once.has(b.type)) continue;
      once.add(b.type);
    }
    const props = { ...defaultFormProps(b.type === "columns" ? "spacer" : b.type), ...(isObj(b.props) ? b.props : {}) };
    if (b.type === "columns") {
      delete props.height;
      for (const side of ["left", "right"]) {
        props[side] = (Array.isArray(props[side]) ? props[side] : [])
          .filter((c) => isObj(c) && FORM_COLUMN_CHILD_TYPES.includes(c.type))
          .map((c) => ({ id: idFor(c.id), type: c.type, props: { ...defaultFormProps(c.type), ...(isObj(c.props) ? c.props : {}) } }));
      }
      props.gap = props.gap ?? 16;
      props.valign = props.valign || "top";
    }
    out.push({ id: idFor(b.id), type: b.type, props });
  }
  return out;
}

export function normalizeFormDesign(input) {
  const d = isObj(input) ? input : {};
  const D = FORM_DESIGN_DEFAULTS;
  return {
    layout: pick(d.layout, LAYOUTS.map((l) => l.id), D.layout),
    image: cleanImage(d.image),
    imageAlt: str(d.imageAlt, 200),
    imageRatio: int(d.imageRatio, 25, 65, D.imageRatio),
    imageFocus: pick(d.imageFocus, ["center", "top", "bottom", "left", "right"], D.imageFocus),
    maxWidth: int(d.maxWidth, 260, 1200, D.maxWidth),
    background: color(d.background, D.background),
    textColor: color(d.textColor, D.textColor),
    buttonColor: color(d.buttonColor, D.buttonColor),
    buttonTextColor: color(d.buttonTextColor, D.buttonTextColor),
    buttonRadius: int(d.buttonRadius, 0, 60, D.buttonRadius),
    inputBackground: color(d.inputBackground, D.inputBackground),
    inputBorder: color(d.inputBorder, D.inputBorder),
    inputText: color(d.inputText, D.inputText),
    inputRadius: int(d.inputRadius, 0, 60, D.inputRadius),
    inputHeight: int(d.inputHeight, 32, 72, D.inputHeight),
    overlayColor: color(d.overlayColor, D.overlayColor),
    overlayOpacity: int(d.overlayOpacity, 0, 95, D.overlayOpacity),
    backdropColor: color(d.backdropColor, D.backdropColor),
    backdropOpacity: int(d.backdropOpacity, 0, 95, D.backdropOpacity),
    radius: int(d.radius, 0, 60, D.radius),
    padding: int(d.padding, 0, 96, D.padding),
    gap: int(d.gap, 0, 48, D.gap),
    valign: pick(d.valign, ["center", "top"], D.valign),
    font: pick(d.font, FORM_FONTS.map((f) => f.id), D.font),
    closeStyle: pick(d.closeStyle, ["plain", "circle", "square"], D.closeStyle),
    closePosition: pick(d.closePosition, ["inside", "outside"], D.closePosition),
    closeColor: color(d.closeColor),
  };
}

/** The whole drag & drop content, clean: { design, form, success }. */
export function normalizeFormBlocks(input) {
  const b = isObj(input) ? input : {};
  const seen = new Set();
  return {
    design: normalizeFormDesign(b.design),
    form: normalizeFormBlockList(b.form, "form", seen),
    success: normalizeFormBlockList(b.success, "success", seen),
  };
}

// ── checks ─────────────────────────────────────────────────────────────────────────────────────

const stripTags = (html) => String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** What the server checks before a drag & drop form can go live. */
export function checkFormBlocks(content) {
  const list = Array.isArray(content?.form) ? content.form : [];
  const count = (t) => list.filter((b) => b && b.type === t).length;
  const hasEmail = count("email") === 1;
  const hasSubmit = count("submit") === 1;
  return { hasEmail, hasSubmit, hasConsent: count("consent") > 0, ok: hasEmail && hasSubmit };
}

function checkBlock(b, push) {
  const p = b.props || {};
  switch (b.type) {
    case "heading":
      if (!String(p.text || "").trim()) push("warning", "text", "This heading is empty.");
      break;
    case "text":
      if (!stripTags(p.html)) push("warning", "html", "This text block is empty.");
      break;
    case "image":
      if (!String(p.src || "").trim()) push("error", "src", "Choose an image or paste its address.");
      else if (!cleanImage(p.src)) push("error", "src", "The image address must start with https:// or /.");
      if (String(p.url || "").trim() && !cleanLink(p.url)) push("error", "url", "The image link is not a valid web address.");
      break;
    case "logo":
      if (String(p.src || "").trim() && !cleanImage(p.src)) push("error", "src", "The logo address must start with https:// or /.");
      break;
    case "button":
      if (!String(p.label || "").trim()) push("error", "label", "Add a button label.");
      if ((p.action || "link") === "link") {
        if (!String(p.url || "").trim()) push("error", "url", "Add the link this button opens.");
        else if (!cleanLink(p.url)) push("error", "url", "Use a full web address (https://…), mailto: or a page path like /shop.");
      }
      break;
    case "submit":
      if (!String(p.label || "").trim()) push("warning", "label", "The button has no label: it will say “Subscribe”.");
      break;
    case "consent":
      if (!String(p.text || "").trim()) push("error", "text", "Write the consent wording: it is saved on the contact as proof of opt-in.");
      break;
    default:
      break;
  }
}

/**
 * Problems to show in the builder for one state: [{ blockId, childId, field, level, where, message }].
 * Errors on the form state (no email field, no submit button) also block going live on the server.
 */
export function validateFormBlockList(blocks, state = "form", design) {
  const issues = [];
  const list = Array.isArray(blocks) ? blocks : [];
  for (const b of list) {
    if (!b || !b.type) continue;
    checkBlock(b, (level, field, message) => issues.push({ blockId: b.id, childId: null, field, level, message }));
    if (b.type === "columns") {
      for (const side of ["left", "right"]) {
        for (const c of Array.isArray(b.props?.[side]) ? b.props[side] : []) {
          checkBlock(c, (level, field, message) => issues.push({ blockId: b.id, childId: c.id, field, level, message }));
        }
      }
    }
  }
  if (state === "form") {
    const c = checkFormBlocks({ form: list });
    if (!c.hasEmail) issues.unshift({ blockId: null, childId: null, field: "", level: "error", where: "Form", message: "Add an Email field: without it nobody can sign up." });
    if (!c.hasSubmit) issues.unshift({ blockId: null, childId: null, field: "", level: "error", where: "Form", message: "Add a Submit button." });
    if (!c.hasConsent) issues.push({ blockId: null, childId: null, field: "", level: "warning", where: "Form", message: "No consent checkbox: people will not see what they agree to (recommended)." });
  } else if (!list.length) {
    issues.push({ blockId: null, childId: null, field: "", level: "warning", where: "Thank-you", message: "The thank-you view is empty: the thank-you text from the After sign-up tab is shown instead." });
  }
  if (design && IMAGE_LAYOUTS.includes(design.layout) && !design.image) {
    issues.push({ blockId: null, childId: null, field: "", level: "warning", where: "Design", message: "Choose the panel image in Design, or switch the layout to No image." });
  }
  return issues;
}

/** The consent block of the form state, if any. */
export function consentBlockOf(content) {
  return (Array.isArray(content?.form) ? content.form : []).find((b) => b && b.type === "consent") || null;
}

/** What a visitor is told when a required field is empty (the storefront form says the same). */
export const REQUIRED_FIELD_MESSAGES = {
  first_name: "Please enter your first name.",
  phone: "Please enter your phone number.",
  birthday: "Please enter your birthday, for example 24/07.",
  gender: "Please choose your gender.",
};

/**
 * The first field marked Required that was left empty ({ type, label, message }), or null. values
 * are keyed by block type: { first_name, phone, birthday, gender }. The storefront checks the same
 * before sending; the subscribe API checks again.
 */
export function missingRequiredField(content, values = {}) {
  const list = Array.isArray(content?.form) ? content.form : [];
  const b = list.find((x) => x && REQUIRED_FIELD_MESSAGES[x.type] && x.props?.required === true && !String(values[x.type] ?? "").trim());
  return b ? { type: b.type, label: String(b.props.label || "").trim() || FORM_BLOCK_LABELS[b.type], message: REQUIRED_FIELD_MESSAGES[b.type] } : null;
}

// ── merge tags ─────────────────────────────────────────────────────────────────────────────────

const FIRST_NAME_TAG = /\{\{\s*first_name\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g;
const COUPON_TAG = /\{\{\s*coupon_code\s*\}\}/g;

/** Text with {{ first_name }} / {{ first_name|fallback }} and {{ coupon_code }} filled in. */
export function applyFormMerge(value, { firstName = "", couponCode = "" } = {}) {
  const name = String(firstName || "").trim();
  let out = String(value ?? "");
  // "Welcome, {{ first_name }}" without a name reads "Welcome" (as in the HTML mode).
  if (!name) out = out.replace(/,?\s*\{\{\s*first_name\s*\}\}/g, "");
  return out.replace(FIRST_NAME_TAG, (m, fallback) => name || String(fallback || "")).replace(COUPON_TAG, String(couponCode || ""));
}

/** Same for already-clean rich text: the values (and fallbacks) are escaped. */
export function applyFormMergeHtml(html, ctx = {}) {
  const name = escText(String(ctx.firstName || "").trim());
  let out = String(html ?? "");
  if (!name) out = out.replace(/,?\s*\{\{\s*first_name\s*\}\}/g, "");
  // A fallback inside clean HTML is already escaped text.
  return out.replace(FIRST_NAME_TAG, (m, fallback) => name || String(fallback || "")).replace(COUPON_TAG, escText(ctx.couponCode || ""));
}

// ── conversion from the visual builder ─────────────────────────────────────────────────────────

/**
 * The visual builder's content (image, badge, title, text, fields, button, consent, small print,
 * colours) and the After sign-up thank-you text as drag & drop blocks, so a form can switch modes
 * without retyping. The visual content itself is left untouched on the form.
 */
export function visualToBlocks(form = {}) {
  const v = form.visual || {};
  const st = v.style || {};
  const f = v.fields || {};
  const s = form.afterSignup?.success || {};
  const rounded = (st.corners || "rounded") !== "square";
  const hasImage = Boolean(String(v.image || "").trim());
  const pos = hasImage ? v.imagePosition || "left" : "none";
  const layout = pos === "left" ? "image-left" : pos === "top" ? "image-top" : pos === "background" ? "background" : "none";
  const textColor = isHex(st.textColor) ? st.textColor : "#171717";
  const type = form.type || "popup";
  const design = normalizeFormDesign({
    layout: ["popup", "slidein"].includes(type) ? layout : "none",
    image: hasImage ? v.image : "",
    imageRatio: 44,
    maxWidth: type === "slidein" ? 380 : layout === "image-left" ? 780 : 460,
    background: st.background,
    textColor: st.textColor,
    buttonColor: st.buttonColor,
    buttonTextColor: st.buttonTextColor,
    buttonRadius: rounded ? 12 : 0,
    inputRadius: rounded ? 12 : 0,
    inputHeight: 44,
    inputBorder: textColor,
    radius: type === "footer" ? 0 : rounded ? 16 : 0,
    padding: type === "footer" ? 0 : 32,
    gap: 10,
    overlayColor: st.background,
    overlayOpacity: 60,
    closeStyle: "circle",
  });
  const formBlocks = [];
  const add = (t, props) => formBlocks.push(createFormBlock(t, props));
  if (String(v.badge || "").trim()) add("heading", { text: v.badge, size: 11, weight: 700, uppercase: true, tracking: 20, align: "left" });
  if (String(v.title || "").trim()) add("heading", { text: v.title, size: type === "footer" ? 13 : 24, weight: 700, uppercase: true, align: "left" });
  if (String(v.text || "").trim()) add("text", { html: textToHtml(v.text), size: 14, align: "left" });
  if (f.firstName) add("first_name", { placeholder: "First name" });
  add("email", { placeholder: v.emailPlaceholder || "Your email address" });
  if (f.phone) add("phone", {});
  if (f.birthday) add("birthday", {});
  if (f.gender) add("gender", {});
  add("submit", { label: v.buttonLabel || "Subscribe", size: 12, height: 44 });
  // The visual builder showed its consent wording as a line of text (submitting was the opt-in).
  if (String(v.consentText || "").trim()) add("consent", { text: v.consentText, checkbox: false, required: false, size: 11 });
  if (String(v.smallPrint || "").trim()) add("smallprint", { text: v.smallPrint, size: 11, align: "left" });

  const success = [];
  const title = String(s.title || "").trim();
  if (title) success.push(createFormBlock("heading", { text: `${title}, {{ first_name }}`, size: 18, weight: 700, uppercase: true, align: "left" }));
  if (String(s.text || "").trim()) success.push(createFormBlock("text", { html: textToHtml(s.text), size: 14, align: "left" }));
  if (!title && !String(s.text || "").trim()) success.push(createFormBlock("heading", { text: "Thank you for signing up.", size: 14, weight: 600, uppercase: false, align: "left" }));
  success.push(createFormBlock("coupon", { align: "left", size: 16 }));
  return normalizeFormBlocks({ design, form: formBlocks, success });
}

/** One-line description of a block (layers list). */
export function formBlockSummary(block) {
  const p = block.props || {};
  switch (block.type) {
    case "heading":
      return p.text || "Empty heading";
    case "text":
      return stripTags(p.html) || "Empty text";
    case "button":
      return p.label ? `${p.label}${p.action === "close" ? " (closes)" : ""}` : "Button";
    case "image":
      return p.alt || (p.src ? "Image" : "No image yet");
    case "logo":
      return p.src ? p.alt || "Image" : "Store logo";
    case "email":
      return "Required";
    case "first_name":
    case "phone":
    case "birthday":
    case "gender":
      return p.required ? "Required" : "Optional";
    case "consent":
      return `${p.checkbox === false ? "Text only" : p.required ? "Must be ticked" : "Optional tick"} · ${p.text || "No wording"}`;
    case "submit":
      return p.label || "Subscribe";
    case "smallprint":
      return p.text || "Empty";
    case "coupon":
      return "{{ coupon_code }}";
    case "spacer":
      return `${p.height || 24}px`;
    case "divider":
      return `${p.thickness || 1}px line`;
    case "columns":
      return `${(p.left || []).length} + ${(p.right || []).length} blocks`;
    default:
      return "";
  }
}
