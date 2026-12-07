// Email block catalogue shared by the email builder (browser) and the renderer (server,
// src/lib/marketing/render.js). Pure module: no React, no Node APIs, no database.
//
// A design is { accent, background, contentBackground, font, radius }.
// Blocks are [{ id, type, props }]; the "footer" block is mandatory, always last and locked.

export const BRAND = {
  accent: "#4A2E1D", // PAIRO leather brown: actions and highlights
  ink: "#4A2E1D", // brown ink: headings
  body: "#5B4F45", // paragraph text
  muted: "#6F655B", // secondary text
  line: "#E3DACB", // hairlines
  surface: "#F6F2EA", // warm cream panels
  background: "#F3EFE7", // page behind the email card
  content: "#ffffff", // the email card
};

export const FONT_OPTIONS = [
  { id: "jakarta", label: "Plus Jakarta Sans", stack: "'Plus Jakarta Sans', Arial, sans-serif" },
  { id: "helvetica", label: "Helvetica", stack: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  { id: "system", label: "System UI", stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" },
  { id: "georgia", label: "Georgia (serif)", stack: "Georgia, 'Times New Roman', Times, serif" },
];

export const DEFAULT_DESIGN = {
  accent: BRAND.accent,
  background: BRAND.background,
  contentBackground: BRAND.content,
  font: "jakarta",
  radius: 12,
};

export const COLOR_SWATCHES = ["#4A2E1D", "#B98A4E", "#9A3B3B", "#2563eb", "#0f766e", "#F3EFE7", "#ffffff", "#F6F2EA"];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const isHexColor = (v) => typeof v === "string" && HEX.test(v.trim());

export function fontStack(id) {
  return (FONT_OPTIONS.find((f) => f.id === id) || FONT_OPTIONS[0]).stack;
}

/** Clean, complete design object. `brand` (MarketingSettings.brand) supplies the defaults. */
export function normalizeDesign(design, brand) {
  const d = design && typeof design === "object" ? design : {};
  const b = brand && typeof brand === "object" ? brand : {};
  const pick = (v, fallback) => (isHexColor(v) ? v.trim().toLowerCase() : fallback);
  const base = {
    accent: pick(b.accent, DEFAULT_DESIGN.accent),
    background: pick(b.background, DEFAULT_DESIGN.background),
  };
  const radius = Number(d.radius);
  return {
    accent: pick(d.accent, base.accent),
    background: pick(d.background, base.background),
    contentBackground: pick(d.contentBackground, DEFAULT_DESIGN.contentBackground),
    font: FONT_OPTIONS.some((f) => f.id === d.font) ? d.font : DEFAULT_DESIGN.font,
    radius: Number.isFinite(radius) ? Math.max(0, Math.min(24, Math.round(radius))) : DEFAULT_DESIGN.radius,
  };
}

// ── Merge tags (replaced per recipient by src/lib/marketing/merge.js) ─────────────────────
export const MERGE_TAGS = [
  { tag: "{{first_name|there}}", label: "First name, or “there”" },
  { tag: "{{first_name}}", label: "First name" },
  { tag: "{{last_name}}", label: "Last name" },
  { tag: "{{email}}", label: "Email address" },
  { tag: "{{store_name}}", label: "Store name" },
  { tag: "{{shop_url}}", label: "Store link" },
  { tag: "{{year}}", label: "Current year" },
  { tag: "{{preferences_url}}", label: "Email preferences link" },
  { tag: "{{unsubscribe_url}}", label: "Unsubscribe link" },
];

/** Values used when previewing merge tags in the builder. */
export const SAMPLE_CONTACT = { first_name: "Alex", last_name: "Morgan", email: "alex@example.com" };

// ── Block catalogue ───────────────────────────────────────────────────────────────────────
export const BLOCK_LIBRARY = [
  { type: "logo", label: "Logo", group: "Basics", hint: "Brand mark and store name" },
  { type: "heading", label: "Heading", group: "Basics", hint: "A title, with an optional eyebrow" },
  { type: "text", label: "Text", group: "Basics", hint: "Paragraphs, lists and links" },
  { type: "button", label: "Button", group: "Basics", hint: "A call to action" },
  { type: "image", label: "Image", group: "Basics", hint: "A photo or banner" },
  { type: "products", label: "Products", group: "Store", hint: "Cards from your catalog" },
  { type: "blog", label: "Journal posts", group: "Store", hint: "Your latest articles" },
  { type: "coupon", label: "Coupon", group: "Store", hint: "A discount code" },
  { type: "columns", label: "Two columns", group: "Layout", hint: "Side by side, stacks on phones" },
  { type: "divider", label: "Divider", group: "Layout", hint: "A thin rule" },
  { type: "spacer", label: "Spacer", group: "Layout", hint: "Empty vertical space" },
  { type: "social", label: "Social links", group: "Layout", hint: "Links to your profiles" },
];

export const BLOCK_LABELS = Object.fromEntries([...BLOCK_LIBRARY.map((b) => [b.type, b.label]), ["footer", "Footer"]]);
export const BLOCK_TYPES = [...BLOCK_LIBRARY.map((b) => b.type), "footer"];
const KNOWN = new Set(BLOCK_TYPES);

/** Block types allowed inside a two-column block. */
export const COLUMN_CHILD_TYPES = ["heading", "text", "button", "image", "divider", "spacer"];

export const SOCIAL_NETWORKS = [
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "x", label: "X" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "website", label: "Website" },
];

let idCounter = 0;
export function newBlockId() {
  idCounter = (idCounter + 1) % 1e6;
  const rand = Math.random().toString(36).slice(2, 8);
  return `b${Date.now().toString(36)}${idCounter.toString(36)}${rand}`;
}

export function defaultProps(type) {
  switch (type) {
    case "logo":
      return { layout: "mark_name", align: "center", size: 40 };
    case "heading":
      return { text: "A clear, helpful headline", level: 1, align: "center", eyebrow: "" };
    case "text":
      return { html: "<p>Write a short, useful message for your readers.</p>", align: "left", size: "md", panel: false };
    case "button":
      return { label: "Browse the catalog", url: "/shop", align: "center", color: "", variant: "solid", fullWidth: false };
    case "image":
      return { src: "", alt: "", url: "", width: "full", fullBleed: false };
    case "products":
      return { source: "manual", productIds: [], count: 4, columns: 2, showPrice: true, buttonLabel: "View product" };
    case "blog":
      return { count: 3, category: "", showImages: true, buttonLabel: "Read the article" };
    case "coupon":
      return { code: "YOURCODE", text: "Enter this code at checkout.", note: "" };
    case "divider":
      return { style: "line" };
    case "spacer":
      return { height: 24 };
    case "columns":
      return {
        panel: true,
        left: [
          { id: newBlockId(), type: "heading", props: { text: "Left column", level: 3, align: "left", eyebrow: "" } },
          { id: newBlockId(), type: "text", props: { html: "<p>A short note.</p>", align: "left", size: "sm", panel: false } },
        ],
        right: [
          { id: newBlockId(), type: "heading", props: { text: "Right column", level: 3, align: "left", eyebrow: "" } },
          { id: newBlockId(), type: "text", props: { html: "<p>A short note.</p>", align: "left", size: "sm", panel: false } },
        ],
      };
    case "social":
      return { items: [], align: "center" };
    default:
      return {};
  }
}

export function createBlock(type, props) {
  return { id: newBlockId(), type, props: { ...defaultProps(type), ...(props || {}) } };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function deepCopy(v) {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

/** Copy of a block with fresh ids (including the blocks inside columns). */
export function cloneBlock(block) {
  const copy = deepCopy(block);
  copy.id = newBlockId();
  if (copy.type === "columns" && isObj(copy.props)) {
    for (const side of ["left", "right"]) {
      copy.props[side] = (Array.isArray(copy.props[side]) ? copy.props[side] : []).map((c) => ({ ...c, id: newBlockId() }));
    }
  }
  return copy;
}

function normalizeChildren(list, seen) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const c of list.slice(0, 12)) {
    if (!isObj(c) || !COLUMN_CHILD_TYPES.includes(c.type)) continue;
    let id = typeof c.id === "string" && ID_RE.test(c.id) && !seen.has(c.id) ? c.id : newBlockId();
    seen.add(id);
    out.push({ id, type: c.type, props: { ...defaultProps(c.type), ...(isObj(c.props) ? deepCopy(c.props) : {}) } });
  }
  return out;
}

/**
 * Clean block list: known types only, unique ids, default props filled in, at most one footer
 * and always exactly one, last. Unknown or malformed entries are dropped.
 */
export function normalizeBlocks(input) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  let footerId = "footer";
  for (const b of list.slice(0, 200)) {
    if (!isObj(b) || !KNOWN.has(b.type)) continue;
    if (b.type === "footer") {
      if (typeof b.id === "string" && ID_RE.test(b.id)) footerId = b.id;
      continue;
    }
    let id = typeof b.id === "string" && ID_RE.test(b.id) && !seen.has(b.id) ? b.id : newBlockId();
    seen.add(id);
    const props = { ...defaultProps(b.type), ...(isObj(b.props) ? deepCopy(b.props) : {}) };
    if (b.type === "columns") {
      props.left = normalizeChildren(isObj(b.props) ? b.props.left : props.left, seen);
      props.right = normalizeChildren(isObj(b.props) ? b.props.right : props.right, seen);
    }
    out.push({ id, type: b.type, props });
  }
  if (seen.has(footerId)) footerId = newBlockId();
  out.push({ id: footerId, type: "footer", props: {} });
  return out;
}

/** True when the block list carries no real content (only the footer). */
export function isEmptyEmail(blocks) {
  return !(Array.isArray(blocks) && blocks.some((b) => b && b.type && b.type !== "footer"));
}

// ── Validation (shown inline in the builder; sending is not blocked by warnings) ────────
const MERGE_ONLY = /^\{\{\s*[a-z_]+(?:\|[^{}]*)?\s*\}\}$/i;

/** Whether a link a person typed is one the renderer will keep. */
export function isValidLink(url) {
  const u = String(url || "").trim();
  if (!u) return false;
  if (MERGE_ONLY.test(u)) return true;
  if (/^https?:\/\/[^\s<>"]+\.[^\s<>"]+/i.test(u) || /^https?:\/\/localhost(:\d+)?(\/|$)/i.test(u)) return true;
  if (/^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(u)) return true;
  if (/^\/(?!\/)[^\s<>"]*$/.test(u)) return true;
  return false;
}

const PLACEHOLDER = /\[[^\]\n]{3,80}\]/;

function stripTags(html) {
  return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function checkBlock(b, push) {
  const p = b.props || {};
  switch (b.type) {
    case "heading":
      if (!String(p.text || "").trim()) push("warning", "text", "This heading is empty.");
      else if (PLACEHOLDER.test(p.text)) push("warning", "text", "Replace the placeholder text in [brackets].");
      break;
    case "text": {
      const t = stripTags(p.html);
      if (!t) push("warning", "html", "This text block is empty.");
      else if (PLACEHOLDER.test(t)) push("warning", "html", "Replace the placeholder text in [brackets].");
      const hrefs = String(p.html || "").match(/href\s*=\s*("[^"]*"|'[^']*')/gi) || [];
      if (hrefs.some((h) => !isValidLink(h.replace(/^href\s*=\s*["']|["']$/gi, "").replace(/&amp;/g, "&"))))
        push("error", "html", "A link in this text is not a web address (https://…, mailto: or /page).");
      break;
    }
    case "button":
      if (!String(p.label || "").trim()) push("error", "label", "Add a button label.");
      if (!String(p.url || "").trim()) push("error", "url", "Add the link this button opens.");
      else if (!isValidLink(p.url)) push("error", "url", "Use a full web address (https://…), mailto: or a page path like /shop.");
      break;
    case "image":
      if (!String(p.src || "").trim()) push("error", "src", "Choose an image or paste its address.");
      else if (!isValidLink(p.src) || /^mailto:/i.test(p.src)) push("error", "src", "The image address must start with https:// or /.");
      if (!String(p.alt || "").trim()) push("warning", "alt", "Add alt text: it is read aloud by screen readers and shown when images are off.");
      if (String(p.url || "").trim() && !isValidLink(p.url)) push("error", "url", "The image link is not a valid web address.");
      break;
    case "products":
      if ((p.source || "manual") === "manual" && !(Array.isArray(p.productIds) && p.productIds.length))
        push("error", "productIds", "Choose at least one product.");
      break;
    case "coupon":
      if (!String(p.code || "").trim()) push("error", "code", "Add the coupon code.");
      else if (String(p.code).trim().toUpperCase() === "YOURCODE")
        push("warning", "code", "Replace YOURCODE with a real code created under Promotions.");
      if (PLACEHOLDER.test(String(p.text || "")) || PLACEHOLDER.test(String(p.note || "")))
        push("warning", "text", "Replace the placeholder text in [brackets].");
      break;
    case "social":
      for (const it of Array.isArray(p.items) ? p.items : []) {
        if (it && String(it.url || "").trim() && !isValidLink(it.url)) {
          push("error", "items", "A social link is not a valid web address.");
          break;
        }
      }
      break;
    default:
      break;
  }
}

/**
 * Problems a person should fix before sending: [{ blockId, childId, field, level, message }].
 * `level` is "error" (will look broken) or "warning" (worth a look).
 */
export function validateBlocks(blocks) {
  const issues = [];
  for (const b of Array.isArray(blocks) ? blocks : []) {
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
  return issues;
}

/** Signature of what a products/blog block needs from the database (used to cache lookups). */
export function dataSignature(block) {
  const p = block?.props || {};
  if (block?.type === "products") {
    const source = ["manual", "newest", "featured"].includes(p.source) ? p.source : "manual";
    const ids = source === "manual" ? (Array.isArray(p.productIds) ? p.productIds.map(String).slice(0, 12) : []) : [];
    return `products:${source}:${clampInt(p.count, 1, 12, 4)}:${ids.join(",")}`;
  }
  if (block?.type === "blog") return `blog:${clampInt(p.count, 1, 6, 3)}:${String(p.category || "").trim().toLowerCase()}`;
  return "";
}

export function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
