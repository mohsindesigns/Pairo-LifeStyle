// Email HTML renderer: blocks + design + resolved data -> bulletproof email HTML and plain text.
//
// Pure and isomorphic. The server (src/lib/marketing/render.js -> renderEmail) resolves the
// database-backed blocks (products, journal posts, social links, settings) and calls buildEmail;
// the builder canvas calls the very same function with the same resolved data, so the preview
// is the email that is sent.
//
// Email-client rules followed here: table layout, inline styles, a 600px container, hybrid
// (fluid) columns with Outlook ghost tables plus a media query, VML buttons for Outlook, a hidden
// preheader, dark-mode overrides, absolute URLs only, every user string escaped.

import {
  BRAND,
  SAMPLE_CONTACT,
  clampInt,
  fontStack,
  normalizeBlocks,
  normalizeDesign,
  dataSignature,
} from "./blocks";
import { formatPrice as formatStorePrice, normalizeCurrency } from "@/lib/money";

export const EMAIL_WIDTH = 600;
const PAD = 40; // side padding inside the card
const INNER = EMAIL_WIDTH - PAD * 2; // 520
export const DEFAULT_BASE_URL = "https://pairolifestyle.com";

// ── Escaping and URLs ───────────────────────────────────────────────────────────────────────

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Upper-cases text but leaves merge tags such as {{first_name|there}} untouched. */
function upperKeepTags(s) {
  return String(s).split(/(\{\{[^{}]*\}\})/).map((part, i) => (i % 2 ? part : part.toUpperCase())).join("");
}

/** Escaped text with line breaks kept. */
function escMultiline(value) {
  return escapeHtml(String(value == null ? "" : value).trim()).replace(/\r?\n/g, "<br>");
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function decodeEntities(s) {
  return String(s || "").replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});?/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] === "#") {
      const code = k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m;
  });
}

export function cleanBaseUrl(baseUrl) {
  const raw = String(baseUrl || "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+/i.test(raw) ? raw : DEFAULT_BASE_URL;
}

const MERGE_ONLY = /^\{\{\s*[a-z_]+(?:\|[^{}]*)?\s*\}\}$/i;

/**
 * Absolute, safe URL or "" when the value cannot be used. Accepts http(s), mailto (when
 * allowed), a bare merge tag such as {{shop_url}}, site paths (/shop) and "www." hosts.
 * Every other scheme (javascript:, data:, vbscript:, file: ...) is refused.
 */
export function absoluteUrl(value, base, { mailto = true } = {}) {
  // Entities are decoded and control characters / whitespace removed first, so "jav&#x09;ascript:"
  // or "java\nscript:" cannot slip past the scheme check.
  let u = decodeEntities(String(value == null ? "" : value)).replace(/[\u0000-\u001f\u007f\s]+/g, (m) => (m === " " ? "%20" : "")).trim();
  u = u.replace(/^(%20)+|(%20)+$/g, "");
  if (!u) return "";
  if (MERGE_ONLY.test(u)) return u;
  if (/^mailto:/i.test(u)) return mailto && /^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(u) ? u : "";
  if (u.startsWith("//")) u = "https:" + u;
  if (/^https?:\/\//i.test(u)) {
    try {
      const parsed = new URL(u.replace(/\{\{/g, "__MT_OPEN__").replace(/\}\}/g, "__MT_CLOSE__"));
      if (!/^https?:$/.test(parsed.protocol)) return "";
      return parsed.href.replace(/__MT_OPEN__/g, "{{").replace(/__MT_CLOSE__/g, "}}").replace(/%7C/gi, "|");
    } catch {
      return "";
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ""; // any other scheme
  if (/^www\./i.test(u)) return absoluteUrl("https://" + u, base, { mailto });
  const b = cleanBaseUrl(base);
  if (u.startsWith("/")) return b + u;
  if (u.startsWith("?") || u.startsWith("#")) return b + "/" + u;
  return b + "/" + u.replace(/^\.\/+/, "");
}

/** Image URL: absolute http(s) only. */
function imageUrl(value, base) {
  const u = absoluteUrl(value, base, { mailto: false });
  return /^https?:\/\//i.test(u) ? u : "";
}

// ── Rich text sanitiser (text blocks) ───────────────────────────────────────────────────────

const ALLOWED_TAGS = new Set(["b", "strong", "i", "em", "a", "br", "p", "ul", "ol", "li"]);
const DROP_WITH_CONTENT =
  /<(script|style|iframe|object|embed|svg|math|template|noscript|textarea|select|xmp|title|head|noembed|noframes)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;

function escapeTextRun(s) {
  return s
    .replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Keeps only b, i, strong, em, a[href http/https/mailto], br, p, ul, ol, li; every attribute is
 * dropped and replaced by our own inline styles. Output is balanced (no unclosed tags).
 * Returns { html, text }.
 */
export function sanitizeRichText(input, { base, accent = BRAND.accent, pStyle = "", align = "" } = {}) {
  const src = String(input == null ? "" : input).slice(0, 50000).replace(DROP_WITH_CONTENT, "");
  const out = [];
  const stack = []; // open allowed tags (name) or "a!" for a dropped anchor
  const blockStarts = []; // indexes in `out` of top-level p/ul/ol openings
  const textAlign = align ? `text-align:${align};` : "";
  const open = (name, html) => {
    if (stack.length === 0 && (name === "p" || name === "ul" || name === "ol")) blockStarts.push(out.length);
    out.push(html);
    stack.push(name);
  };
  const closeTo = (name) => {
    const i = stack.lastIndexOf(name);
    if (i < 0) return false;
    while (stack.length > i) {
      const t = stack.pop();
      if (t !== "a!") out.push(`</${t === "b" ? "strong" : t === "i" ? "em" : t}>`);
    }
    return true;
  };
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(src))) {
    const tok = m[0];
    if (tok.startsWith("<!--")) continue;
    if (m[2] === undefined) {
      out.push(escapeTextRun(tok));
      continue;
    }
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    if (!ALLOWED_TAGS.has(name)) continue; // unknown tag: dropped, its text kept
    if (closing) {
      if (name === "a") {
        const i = Math.max(stack.lastIndexOf("a"), stack.lastIndexOf("a!"));
        if (i >= 0) {
          while (stack.length > i) {
            const t = stack.pop();
            if (t !== "a!") out.push(`</${t === "b" ? "strong" : t === "i" ? "em" : t}>`);
          }
        }
      } else if (name !== "br") closeTo(name === "strong" ? "b" : name === "em" ? "i" : name);
      continue;
    }
    switch (name) {
      case "br":
        out.push("<br>");
        break;
      case "p":
        if (stack.includes("p")) closeTo("p");
        open("p", `<p style="margin:0 0 16px;${pStyle}${textAlign}">`);
        break;
      case "ul":
      case "ol":
        if (stack.includes("p")) closeTo("p");
        open(name, `<${name} style="margin:0 0 16px;padding:0 0 0 24px;${pStyle}">`);
        break;
      case "li": {
        const listAt = Math.max(stack.lastIndexOf("ul"), stack.lastIndexOf("ol"));
        if (listAt < 0) break; // stray li: keep its text only
        const liAt = stack.lastIndexOf("li");
        if (liAt > listAt) closeTo("li");
        open("li", `<li style="margin:0 0 6px;">`);
        break;
      }
      case "b":
      case "strong":
        open("b", `<strong style="font-weight:700;">`);
        break;
      case "i":
      case "em":
        open("i", "<em>");
        break;
      case "a": {
        if (stack.includes("a")) closeTo("a");
        const hm = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[3] || "");
        const href = hm ? absoluteUrl(hm[1] ?? hm[2] ?? hm[3], base) : "";
        if (!href) {
          stack.push("a!");
          break;
        }
        out.push(`<a href="${escapeHtml(href)}" target="_blank" style="color:${accent};text-decoration:underline;">`);
        stack.push("a");
        break;
      }
      default:
        break;
    }
  }
  while (stack.length) {
    const t = stack.pop();
    if (t !== "a!") out.push(`</${t === "b" ? "strong" : t === "i" ? "em" : t}>`);
  }
  // The last paragraph or list should not add space below the block.
  const last = blockStarts[blockStarts.length - 1];
  if (last !== undefined) out[last] = out[last].replace("margin:0 0 16px;", "margin:0;");
  const html = out.join("").trim();
  return { html, text: htmlToText(html) };
}

/** Plain-text rendering of sanitised rich text. */
export function htmlToText(html) {
  return decodeEntities(
    String(html || "")
      .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, label) => {
        const l = label.replace(/<[^>]*>/g, "").trim();
        const h = decodeEntities(href);
        return l && l !== h ? `${l} (${h})` : h;
      })
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<\/(li|ul|ol)>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ── Shared pieces ───────────────────────────────────────────────────────────────────────────

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
/** A product price in the store currency: "$199.00" (USD, as before) / "Rs 39,200". */
export function formatPrice(n, currency = "USD") {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  return normalizeCurrency(currency) === "USD" ? USD.format(v) : formatStorePrice(v, currency);
}

function alignOf(v, fallback = "left") {
  return v === "center" || v === "right" || v === "left" ? v : fallback;
}

function previewAttr(ctx, id, parentId) {
  if (!ctx.preview || !id) return "";
  return ` data-eb-id="${escapeHtml(id)}"${parentId ? ` data-eb-parent="${escapeHtml(parentId)}"` : ""}`;
}

function placeholder(ctx, label, hint) {
  if (!ctx.preview) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:22px 16px;border:2px dashed #c9ced6;border-radius:${Math.min(ctx.radius, 12)}px;background-color:#fafbfc;font-family:${ctx.font};font-size:14px;line-height:20px;color:#6b7280;"><strong style="color:#3b4350;">${escapeHtml(label)}</strong>${hint ? `<br>${escapeHtml(hint)}` : ""}</td></tr></table>`;
}

/** Outlook-safe button: VML roundrect for Outlook on Windows, padded link everywhere else. */
function buttonHtml(ctx, { label, url, color, variant = "solid", align = "center", fullWidth = false, width = INNER }) {
  const href = absoluteUrl(url, ctx.base) || ctx.base + "/";
  const bg = variant === "outline" ? "transparent" : color;
  const fg = variant === "outline" ? color : "#ffffff";
  const radius = Math.min(ctx.radius, 24);
  const text = escapeHtml(label);
  const estWidth = fullWidth ? width : Math.min(width, Math.max(140, Math.round(String(label).length * 9.2 + 64)));
  const arc = Math.min(50, Math.round((radius / 48) * 100));
  const vml = `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(href)}" style="height:48px;v-text-anchor:middle;width:${estWidth}px;" arcsize="${arc}%" strokecolor="${color}" strokeweight="1px" fillcolor="${variant === "outline" ? "#ffffff" : color}"><w:anchorlock/><center style="color:${fg};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${text}</center></v:roundrect><![endif]-->`;
  const link = `<a href="${escapeHtml(href)}" target="_blank" class="eb-btn" style="display:${fullWidth ? "block" : "inline-block"};background-color:${bg};border:1px solid ${color};border-radius:${radius}px;color:${fg};font-family:${ctx.font};font-size:15px;font-weight:700;line-height:20px;padding:14px 28px;text-align:center;text-decoration:none;-webkit-text-size-adjust:none;mso-hide:all;">${text}</a>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${fullWidth ? ' width="100%"' : ""} align="${align}" style="margin:0 ${align === "center" ? "auto" : align === "right" ? "0 0 auto" : "auto 0 0"};"><tr><td align="center" style="border-radius:${radius}px;">${vml}<!--[if !mso]><!-->${link}<!--<![endif]--></td></tr></table>`;
}

// ── Blocks ──────────────────────────────────────────────────────────────────────────────────
// Each renderer returns { html, text, pad } (pad = CSS padding of the row) or null to skip.

function renderLogo(p, ctx) {
  const name = escapeHtml(ctx.storeName);
  const align = alignOf(p.align, "center");
  const size = clampInt(p.size, 24, 96, 40);
  const home = escapeHtml(ctx.base + "/");
  const logoSrc = String(ctx.settings?.brand?.logoUrl || "").trim();
  const logo = logoSrc ? imageUrl(logoSrc, ctx.base) : "";
  const darkLogo = "";
  const text = `${ctx.storeName}\n`;
  // No logo set (Marketing settings › Brand, or the site header logo): the store name as a wordmark.
  if (!logo) {
    return {
      pad: `28px ${PAD}px 12px`,
      html: `<div style="text-align:${align};"><a href="${home}" target="_blank" class="eb-ink" style="font-family:${ctx.font};font-size:${Math.round(14 + size / 6)}px;line-height:1.2;font-weight:800;letter-spacing:4px;text-transform:uppercase;color:${BRAND.ink};text-decoration:none;">${name}</a></div>`,
      text,
    };
  }
  if (p.layout === "lockup") {
    const w = Math.max(90, Math.min(240, Math.round(size * 3.5)));
    const src = logo;
    return {
      pad: `28px ${PAD}px 12px`,
      html: `<div style="text-align:${align};"><a href="${home}" target="_blank" style="display:inline-block;"><img src="${escapeHtml(src)}" width="${w}" alt="${name}" style="display:block;width:${w}px;max-width:100%;height:auto;border:0;"></a></div>`,
      text,
    };
  }
  const markImg = (src, cls, hidden) =>
    `<img src="${escapeHtml(src)}" width="${size}" height="${size}" alt="${hidden ? "" : name}" class="${cls}" style="display:block;width:${size}px;height:${size}px;border:0;">`;
  let mark = markImg(logo, "eb-logo-light", false);
  if (darkLogo) {
    mark += `<!--[if !mso]><!--><div class="eb-logo-dark" style="display:none;overflow:hidden;max-height:0;mso-hide:all;">${markImg(darkLogo, "", true)}</div><!--<![endif]-->`;
  }
  const nameCell =
    p.layout === "mark"
      ? ""
      : `<td style="padding:0 0 0 12px;vertical-align:middle;"><a href="${home}" target="_blank" class="eb-ink" style="font-family:${ctx.font};font-size:${Math.round(13 + size / 10)}px;line-height:20px;font-weight:800;letter-spacing:3px;text-transform:uppercase;color:${BRAND.ink};text-decoration:none;">${name}</a></td>`;
  return {
    pad: `28px ${PAD}px 12px`,
    html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}" style="margin:0 ${align === "center" ? "auto" : align === "right" ? "0 0 auto" : "auto 0 0"};"><tr><td style="vertical-align:middle;"><a href="${home}" target="_blank" style="display:block;">${mark}</a></td>${nameCell}</tr></table>`,
    text,
  };
}

const HEADING_SIZES = { 1: [30, 38, 800, -0.6], 2: [23, 30, 800, -0.3], 3: [18, 25, 700, -0.1] };

function renderHeading(p, ctx) {
  const level = [1, 2, 3].includes(Number(p.level)) ? Number(p.level) : 1;
  const align = alignOf(p.align, level === 1 ? "center" : "left");
  const raw = String(p.text || "").trim();
  if (!raw && !String(p.eyebrow || "").trim()) {
    return ctx.preview ? { pad: `16px ${PAD}px 8px`, html: placeholder(ctx, "Empty heading", "Type a headline in the panel on the right."), text: "" } : null;
  }
  const [size, lh, weight, ls] = HEADING_SIZES[level];
  const eyebrow = String(p.eyebrow || "").trim();
  const eb = eyebrow
    ? `<p class="eb-eyebrow" style="margin:0 0 10px;font-family:${ctx.font};font-size:12px;line-height:16px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${ctx.accent};text-align:${align};">${escapeHtml(eyebrow)}</p>`
    : "";
  const h = raw
    ? `<h${level} class="eb-ink eb-h${level}" style="margin:0;font-family:${ctx.font};font-size:${size}px;line-height:${lh}px;font-weight:${weight};letter-spacing:${ls}px;color:${BRAND.ink};text-align:${align};">${escMultiline(raw)}</h${level}>`
    : "";
  const top = level === 1 ? 20 : level === 2 ? 18 : 14;
  return {
    pad: ctx.nested ? `0 0 8px` : `${top}px ${PAD}px 8px`,
    html: eb + h,
    text: `${eyebrow ? upperKeepTags(eyebrow) + "\n" : ""}${level === 1 ? upperKeepTags(raw) : raw}\n`,
  };
}

function textStyle(ctx, size) {
  const [fs, lh, color] = size === "sm" ? [14, 22, BRAND.body] : size === "lg" ? [18, 29, BRAND.body] : [16, 26, BRAND.body];
  return { css: `font-family:${ctx.font};font-size:${fs}px;line-height:${lh}px;color:${color};`, color };
}

function renderText(p, ctx) {
  const align = alignOf(p.align, "left");
  const ts = textStyle(ctx, p.size);
  const { html, text } = sanitizeRichText(p.html, { base: ctx.base, accent: ctx.accent, pStyle: ts.css, align });
  if (!html.replace(/<[^>]*>/g, "").trim()) {
    return ctx.preview ? { pad: ctx.nested ? "0 0 8px" : `8px ${PAD}px`, html: placeholder(ctx, "Empty text", "Write your message in the panel on the right."), text: "" } : null;
  }
  let inner = `<div class="eb-body" style="${ts.css}text-align:${align};">${html}</div>`;
  if (p.panel) {
    inner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-surface" bgcolor="${BRAND.surface}" style="background-color:${BRAND.surface};border-left:3px solid ${ctx.accent};border-radius:${Math.min(ctx.radius, 12)}px;padding:18px 20px;">${inner}</td></tr></table>`;
  }
  return { pad: ctx.nested ? "0 0 10px" : `8px ${PAD}px`, html: inner, text: text + "\n" };
}

function renderButton(p, ctx) {
  const label = String(p.label || "").trim() || "Learn more";
  const color = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(p.color || "")) ? p.color : ctx.accent;
  const align = alignOf(p.align, "center");
  const href = absoluteUrl(p.url, ctx.base) || ctx.base + "/";
  const width = ctx.nested ? ctx.width : INNER;
  if (p.variant === "link") {
    return {
      pad: ctx.nested ? "4px 0 8px" : `8px ${PAD}px 16px`,
      html: `<p style="margin:0;text-align:${align};font-family:${ctx.font};font-size:15px;line-height:22px;font-weight:700;"><a href="${escapeHtml(href)}" target="_blank" style="color:${color};text-decoration:none;">${escapeHtml(label)} &rarr;</a></p>`,
      text: `${label}: ${href}\n`,
    };
  }
  return {
    pad: ctx.nested ? "6px 0 10px" : `14px ${PAD}px 22px`,
    html: buttonHtml(ctx, { label, url: p.url, color, variant: p.variant === "outline" ? "outline" : "solid", align, fullWidth: Boolean(p.fullWidth), width }),
    text: `${label}: ${href}\n`,
  };
}

function renderImage(p, ctx) {
  const src = imageUrl(p.src, ctx.base);
  const full = Boolean(p.fullBleed) && !ctx.nested;
  const avail = ctx.nested ? ctx.width : full ? EMAIL_WIDTH : INNER;
  if (!src) {
    return ctx.preview ? { pad: full ? "0" : ctx.nested ? "0 0 10px" : `12px ${PAD}px`, html: placeholder(ctx, "Image", "Choose an image in the panel on the right."), text: "" } : null;
  }
  const w = p.width === "full" || !Number(p.width) ? avail : Math.max(40, Math.min(avail, Math.round(Number(p.width))));
  const alt = escapeHtml(String(p.alt || "").trim());
  const radius = full ? 0 : Math.min(ctx.radius, 16);
  const img = `<img src="${escapeHtml(src)}" width="${w}" alt="${alt}" class="eb-fluid" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:${radius}px;margin:0 auto;">`;
  const link = absoluteUrl(p.url, ctx.base);
  const inner = link ? `<a href="${escapeHtml(link)}" target="_blank" style="display:block;">${img}</a>` : img;
  return {
    pad: full ? "0" : ctx.nested ? "0 0 10px" : `12px ${PAD}px`,
    html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" width="${w === avail ? "100%" : w}" style="margin:0 auto;"><tr><td align="center">${inner}</td></tr></table>`,
    text: alt ? `[${String(p.alt).trim()}]${link ? ` (${link})` : ""}\n` : "",
    cls: full ? "eb-fullbleed" : "",
  };
}

function renderDivider(p, ctx) {
  if (p.style === "accent") {
    return {
      pad: ctx.nested ? "6px 0 14px" : `14px ${PAD}px`,
      html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;"><tr><td style="width:48px;height:3px;font-size:0;line-height:0;background-color:${ctx.accent};border-radius:3px;">&nbsp;</td></tr></table>`,
      text: "",
    };
  }
  return {
    pad: ctx.nested ? "6px 0 14px" : `14px ${PAD}px`,
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-line" style="border-top:1px solid ${BRAND.line};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table>`,
    text: "----------\n",
  };
}

function renderSpacer(p) {
  const h = clampInt(p.height, 4, 120, 24);
  return { pad: "0", html: `<div style="height:${h}px;line-height:${h}px;font-size:1px;">&nbsp;</div>`, text: "" };
}

function renderCoupon(p, ctx) {
  const code = String(p.code || "").trim().toUpperCase();
  if (!code) return ctx.preview ? { pad: `14px ${PAD}px`, html: placeholder(ctx, "Coupon", "Add the code in the panel on the right."), text: "" } : null;
  const t = String(p.text || "").trim();
  const note = String(p.note || "").trim();
  const radius = Math.min(ctx.radius, 16);
  // Background: "blush" (default) or "cream" (Pairo's warm panel colour).
  const bg = p.tone === "cream" ? BRAND.surface : "#fff6f4";
  return {
    pad: `14px ${PAD}px`,
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-coupon" align="center" bgcolor="${bg}" style="background-color:${bg};border:2px dashed ${ctx.accent};border-radius:${radius}px;padding:24px 20px;">${
      t ? `<p class="eb-body" style="margin:0 0 10px;font-family:${ctx.font};font-size:15px;line-height:22px;color:${BRAND.body};">${escMultiline(t)}</p>` : ""
    }<p class="eb-ink" style="margin:0;font-family:'Courier New',Courier,monospace;font-size:28px;line-height:36px;font-weight:700;letter-spacing:4px;color:${BRAND.ink};">${escapeHtml(code)}</p>${
      note ? `<p class="eb-muted" style="margin:10px 0 0;font-family:${ctx.font};font-size:13px;line-height:19px;color:${BRAND.muted};">${escMultiline(note)}</p>` : ""
    }</td></tr></table>`,
    text: `${t ? t + "\n" : ""}Code: ${code}\n${note ? note + "\n" : ""}`,
  };
}

/** Hybrid columns: inline-block cells that wrap on small screens, Outlook ghost table. */
function hybridRow(cells, { colWidth, totalWidth, cellClass = "eb-stack" }) {
  const parts = [];
  parts.push(`<!--[if mso]><table role="presentation" width="${totalWidth}" cellpadding="0" cellspacing="0" border="0"><tr><td width="${colWidth}" valign="top"><![endif]-->`);
  cells.forEach((cell, i) => {
    if (i > 0) parts.push(`<!--[if mso]></td><td width="${colWidth}" valign="top"><![endif]-->`);
    parts.push(`<div class="${cellClass}" style="display:inline-block;width:100%;max-width:${colWidth}px;vertical-align:top;">${cell}</div>`);
  });
  parts.push(`<!--[if mso]></td></tr></table><![endif]-->`);
  return parts.join("");
}

function renderProducts(p, ctx, block) {
  const entry = ctx.data?.products?.[block.id];
  const items = Array.isArray(entry?.items) ? entry.items : [];
  if (!items.length) {
    const manual = (p.source || "manual") === "manual";
    return ctx.preview
      ? {
          pad: `12px ${PAD}px`,
          html: placeholder(ctx, entry && !manual ? "No published products to show" : "Products", manual ? "Choose products in the panel on the right." : "Publish products in the catalog to fill this block."),
          text: "",
        }
      : null;
  }
  const cols = Number(p.columns) === 3 ? 3 : 2;
  const SIDE = 28; // card padding 12 + 28 = the 40px content edge
  const total = EMAIL_WIDTH - SIDE * 2; // 544
  const colWidth = Math.floor(total / cols);
  const imgW = colWidth - 24;
  const radius = Math.min(ctx.radius, 14);
  const label = String(p.buttonLabel || "").trim();
  const cards = items.map((it) => {
    const href = absoluteUrl(it.url, ctx.base) || ctx.base + "/shop";
    const photo = imageUrl(it.image, ctx.base);
    const name = escapeHtml(it.name);
    const compare = Number(it.compareAtPrice) > Number(it.price) ? ` <span class="eb-muted" style="color:${BRAND.muted};font-weight:400;text-decoration:line-through;">${escapeHtml(formatPrice(it.compareAtPrice, ctx.currency))}</span>` : "";
    const price = p.showPrice !== false && it.priceLabel
      ? `<p class="eb-body" style="margin:0 0 10px;font-family:${ctx.font};font-size:14px;line-height:20px;font-weight:700;color:${BRAND.body};">${escapeHtml(it.priceLabel)}${compare}</p>`
      : "";
    const img = photo
      ? `<a href="${escapeHtml(href)}" target="_blank" style="display:block;"><img src="${escapeHtml(photo)}" width="${imgW}" alt="${name}" class="eb-fluid" style="display:block;width:100%;max-width:${imgW}px;height:auto;border:0;border-radius:${radius}px;background-color:#eef0f2;"></a>`
      : `<a href="${escapeHtml(href)}" target="_blank" style="display:block;"><div style="height:${Math.round(imgW * 0.66)}px;background-color:#eef0f2;border-radius:${radius}px;"></div></a>`;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:12px;text-align:left;">${img}<p class="eb-ink" style="margin:14px 0 4px;font-family:${ctx.font};font-size:16px;line-height:22px;font-weight:700;color:${BRAND.ink};"><a href="${escapeHtml(href)}" target="_blank" class="eb-ink" style="color:${BRAND.ink};text-decoration:none;">${name}</a></p>${price}${
      label ? `<p style="margin:0;font-family:${ctx.font};font-size:14px;line-height:20px;font-weight:700;"><a href="${escapeHtml(href)}" target="_blank" style="color:${ctx.accent};text-decoration:none;">${escapeHtml(label)} &rarr;</a></p>` : ""
    }</td></tr></table>`;
  });
  const rows = [];
  for (let i = 0; i < cards.length; i += cols) {
    rows.push(`<div style="font-size:0;line-height:0;text-align:center;">${hybridRow(cards.slice(i, i + cols), { colWidth, totalWidth: total, cellClass: "eb-stack eb-card-cell" })}</div>`);
  }
  const text = items
    .map((it) => `${it.name}${p.showPrice !== false && it.priceLabel ? ` - ${it.priceLabel}` : ""}\n${absoluteUrl(it.url, ctx.base)}`)
    .join("\n\n");
  return { pad: `4px ${SIDE}px 8px`, html: rows.join(""), text: text + "\n", cls: "eb-px-tight" };
}

function renderBlog(p, ctx, block) {
  const entry = ctx.data?.blog?.[block.id];
  const posts = Array.isArray(entry?.items) ? entry.items : [];
  if (!posts.length) {
    return ctx.preview ? { pad: `12px ${PAD}px`, html: placeholder(ctx, "Journal posts", entry ? "No published posts match this category yet." : "Loading the latest posts…"), text: "" } : null;
  }
  const label = String(p.buttonLabel || "").trim() || "Read the article";
  const showImages = p.showImages !== false;
  const radius = Math.min(ctx.radius, 14);
  const html = posts
    .map((post, i) => {
      const href = absoluteUrl(post.url, ctx.base) || ctx.base + "/blog";
      const img = showImages ? imageUrl(post.image, ctx.base) : "";
      const cat = String(post.category || "").trim();
      const textCol = `${cat ? `<p class="eb-eyebrow" style="margin:0 0 6px;font-family:${ctx.font};font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${ctx.accent};">${escapeHtml(cat)}</p>` : ""}<p style="margin:0 0 6px;font-family:${ctx.font};font-size:17px;line-height:24px;font-weight:700;"><a href="${escapeHtml(href)}" target="_blank" class="eb-ink" style="color:${BRAND.ink};text-decoration:none;">${escapeHtml(post.title)}</a></p>${
        post.excerpt ? `<p class="eb-body" style="margin:0 0 8px;font-family:${ctx.font};font-size:14px;line-height:21px;color:${BRAND.body};">${escapeHtml(post.excerpt)}</p>` : ""
      }<p style="margin:0;font-family:${ctx.font};font-size:14px;line-height:20px;font-weight:700;"><a href="${escapeHtml(href)}" target="_blank" style="color:${ctx.accent};text-decoration:none;">${escapeHtml(label)} &rarr;</a></p>`;
      const sep = i > 0 ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-line" style="border-top:1px solid ${BRAND.line};font-size:0;line-height:0;height:1px;padding:0;">&nbsp;</td></tr><tr><td style="height:18px;font-size:0;line-height:0;">&nbsp;</td></tr></table>` : "";
      if (!img) {
        return `${sep}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:0 0 18px;">${textCol}</td></tr></table>`;
      }
      const imgCell = `<a href="${escapeHtml(href)}" target="_blank" style="display:block;"><img src="${escapeHtml(img)}" width="190" alt="${escapeHtml(post.title)}" class="eb-fluid" style="display:block;width:100%;max-width:190px;height:auto;border:0;border-radius:${radius}px;"></a>`;
      const txtCell = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-blog-text" style="padding:0 0 0 20px;text-align:left;">${textCol}</td></tr></table>`;
      return `${sep}<div style="font-size:0;line-height:0;padding:0 0 18px;">${[
        `<!--[if mso]><table role="presentation" width="${INNER}" cellpadding="0" cellspacing="0" border="0"><tr><td width="190" valign="top"><![endif]-->`,
        `<div class="eb-stack" style="display:inline-block;width:100%;max-width:190px;vertical-align:top;">${imgCell}</div>`,
        `<!--[if mso]></td><td width="${INNER - 190}" valign="top"><![endif]-->`,
        `<div class="eb-stack" style="display:inline-block;width:100%;max-width:${INNER - 190}px;vertical-align:top;">${txtCell}</div>`,
        `<!--[if mso]></td></tr></table><![endif]-->`,
      ].join("")}</div>`;
    })
    .join("");
  const text = posts.map((post) => `${post.title}\n${post.excerpt ? post.excerpt + "\n" : ""}${absoluteUrl(post.url, ctx.base)}`).join("\n\n");
  return { pad: `12px ${PAD}px 4px`, html, text: text + "\n" };
}

const NETWORK_LABELS = { instagram: "Instagram", facebook: "Facebook", x: "X", twitter: "X", linkedin: "LinkedIn", youtube: "YouTube", tiktok: "TikTok", website: "Website", pinterest: "Pinterest", snapchat: "Snapchat", whatsapp: "WhatsApp" };

function socialLinks(p, ctx) {
  const own = (Array.isArray(p.items) ? p.items : []).filter((it) => it && String(it.url || "").trim());
  const list = own.length ? own : Array.isArray(ctx.data?.social) ? ctx.data.social : [];
  return list
    .map((it) => ({ label: NETWORK_LABELS[String(it.network || it.platform || "").toLowerCase()] || "Link", url: absoluteUrl(it.url, ctx.base, { mailto: false }) }))
    .filter((it) => /^https?:\/\//i.test(it.url))
    .slice(0, 8);
}

function renderSocial(p, ctx) {
  const links = socialLinks(p, ctx);
  const align = alignOf(p.align, "center");
  if (!links.length) {
    return ctx.preview ? { pad: `12px ${PAD}px`, html: placeholder(ctx, "Social links", "Add your profile links in the panel on the right."), text: "" } : null;
  }
  const html = links
    .map(
      (l) =>
        `<a href="${escapeHtml(l.url)}" target="_blank" class="eb-chip" style="display:inline-block;margin:4px;padding:8px 14px;border:1px solid ${BRAND.line};border-radius:999px;font-family:${ctx.font};font-size:13px;line-height:18px;font-weight:700;color:${BRAND.ink};text-decoration:none;">${escapeHtml(l.label)}</a>`
    )
    .join("");
  return { pad: `12px ${PAD}px`, html: `<div style="text-align:${align};">${html}</div>`, text: links.map((l) => `${l.label}: ${l.url}`).join("\n") + "\n" };
}

function renderColumns(p, ctx, block) {
  const SIDE = 28;
  const total = EMAIL_WIDTH - SIDE * 2; // 544
  const colWidth = total / 2; // 272
  const inner = colWidth - 24; // 248
  const panel = p.panel !== false;
  const texts = [];
  const cells = ["left", "right"].map((side) => {
    const kids = Array.isArray(p[side]) ? p[side] : [];
    const rows = kids
      .map((kid) => {
        const r = renderBlockInner(kid, { ...ctx, nested: true, width: panel ? inner - 40 : inner });
        if (!r) return "";
        if (r.text) texts.push(r.text);
        return `<tr${previewAttr(ctx, kid.id, block.id)}><td style="padding:${r.pad};">${r.html}</td></tr>`;
      })
      .join("");
    const body = rows || (ctx.preview ? `<tr><td>${placeholder(ctx, "Empty column", "Add content in the panel.")}</td></tr>` : "");
    const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${body}</table>`;
    const wrapped = panel
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-surface" bgcolor="${BRAND.surface}" style="background-color:${BRAND.surface};border-radius:${Math.min(ctx.radius, 14)}px;padding:20px 20px 12px;">${table}</td></tr></table>`
      : table;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="eb-col-pad" style="padding:8px 12px;text-align:left;">${wrapped}</td></tr></table>`;
  });
  return {
    pad: `6px ${SIDE}px`,
    html: `<div style="font-size:0;line-height:0;text-align:center;">${hybridRow(cells, { colWidth, totalWidth: total })}</div>`,
    text: texts.join("\n"),
    cls: "eb-px-tight",
  };
}

function renderBlockInner(block, ctx) {
  const p = block.props || {};
  switch (block.type) {
    case "logo":
      return renderLogo(p, ctx);
    case "heading":
      return renderHeading(p, ctx);
    case "text":
      return renderText(p, ctx);
    case "button":
      return renderButton(p, ctx);
    case "image":
      return renderImage(p, ctx);
    case "divider":
      return renderDivider(p, ctx);
    case "spacer":
      return renderSpacer(p, ctx);
    case "coupon":
      return ctx.nested ? null : renderCoupon(p, ctx);
    case "products":
      return ctx.nested ? null : renderProducts(p, ctx, block);
    case "blog":
      return ctx.nested ? null : renderBlog(p, ctx, block);
    case "social":
      return ctx.nested ? null : renderSocial(p, ctx);
    case "columns":
      return ctx.nested ? null : renderColumns(p, ctx, block);
    default:
      return null;
  }
}

// ── Footer (mandatory) ──────────────────────────────────────────────────────────────────────

function renderFooter(ctx, footerId) {
  const s = ctx.settings || {};
  const store = escapeHtml(ctx.storeName);
  const address = String(s.physicalAddress || "").trim();
  const footerText =
    String(s.footerText || "").trim() ||
    `You are receiving this email from ${ctx.storeName}.`;
  const linkStyle = `color:${BRAND.body};text-decoration:underline;`;
  const unsub = "{{unsubscribe_url}}";
  const prefs = "{{preferences_url}}";
  const addressHtml = address
    ? `<p class="eb-muted" style="margin:0 0 12px;font-family:${ctx.font};font-size:12px;line-height:18px;color:${BRAND.muted};">${escMultiline(address)}</p>`
    : ctx.preview
      ? `<p style="margin:0 0 12px;font-family:${ctx.font};font-size:12px;line-height:18px;color:#b42318;font-weight:700;">Add your postal address in Marketing &rarr; Settings. It is required by law and sending is blocked without it.</p>`
      : "";
  const html = `<tr${previewAttr(ctx, footerId)}><td class="eb-px" align="center" style="padding:28px ${PAD}px 8px;text-align:center;">
<p class="eb-ink" style="margin:0 0 10px;font-family:${ctx.font};font-size:12px;line-height:18px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;color:${BRAND.ink};">${store}</p>
<p class="eb-muted" style="margin:0 0 12px;font-family:${ctx.font};font-size:12px;line-height:18px;color:${BRAND.muted};">${escMultiline(footerText)}</p>
${addressHtml}<p class="eb-muted" style="margin:0 0 6px;font-family:${ctx.font};font-size:12px;line-height:18px;color:${BRAND.muted};"><a href="${unsub}" target="_blank" class="eb-muted" style="${linkStyle}">Unsubscribe</a> &nbsp;&middot;&nbsp; <a href="${prefs}" target="_blank" class="eb-muted" style="${linkStyle}">Email preferences</a> &nbsp;&middot;&nbsp; <a href="${escapeHtml(ctx.base + "/")}" target="_blank" class="eb-muted" style="${linkStyle}">Visit the store</a></p>
<p class="eb-muted" style="margin:0;font-family:${ctx.font};font-size:11px;line-height:17px;color:#9aa1ab;">&copy; ${ctx.year} ${store}</p>
</td></tr>`;
  const text = [
    "--",
    ctx.storeName,
    footerText,
    address,
    `Unsubscribe: ${unsub}`,
    `Email preferences: ${prefs}`,
    `(c) ${ctx.year} ${ctx.storeName}`,
  ]
    .filter(Boolean)
    .join("\n");
  return { html, text };
}

// ── Document shell ──────────────────────────────────────────────────────────────────────────

function headStyles(ctx) {
  return `<style>
:root{color-scheme:light dark;supported-color-schemes:light dark;}
body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table,td{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font-size:inherit!important;font-family:inherit!important;font-weight:inherit!important;line-height:inherit!important;}
u+#eb-body a{color:inherit;text-decoration:none;font-size:inherit;font-family:inherit;font-weight:inherit;line-height:inherit;}
#MessageViewBody a{color:inherit;text-decoration:none;font-size:inherit;font-family:inherit;font-weight:inherit;line-height:inherit;}
@media only screen and (max-width:620px){
.eb-container{width:100%!important;max-width:100%!important;}
.eb-outer{padding:12px 8px!important;}
.eb-px{padding-left:20px!important;padding-right:20px!important;}
.eb-px-tight{padding-left:8px!important;padding-right:8px!important;}
.eb-stack{display:block!important;width:100%!important;max-width:100%!important;}
.eb-blog-text{padding:14px 0 0 0!important;}
.eb-fluid{width:100%!important;max-width:100%!important;height:auto!important;}
.eb-h1{font-size:26px!important;line-height:33px!important;}
.eb-h2{font-size:21px!important;line-height:28px!important;}
.eb-btn{display:block!important;}
}
@media (prefers-color-scheme:dark){
.eb-bg,.eb-page{background-color:#17110d!important;}
.eb-card{background-color:#131a24!important;}
.eb-ink{color:#f3f5f7!important;}
.eb-body,.eb-body p,.eb-body li{color:#c9ced6!important;}
.eb-muted{color:#9aa3ae!important;}
.eb-surface{background-color:#1b2431!important;}
.eb-coupon{background-color:#1f1716!important;}
.eb-line{border-color:#2a3442!important;}
.eb-chip{border-color:#2a3442!important;color:#f3f5f7!important;}
.eb-logo-light{display:none!important;}
.eb-logo-dark{display:block!important;max-height:none!important;overflow:visible!important;}
}
[data-ogsc] .eb-ink{color:#f3f5f7!important;}
[data-ogsc] .eb-body,[data-ogsc] .eb-body p{color:#c9ced6!important;}
[data-ogsc] .eb-muted{color:#9aa3ae!important;}
[data-ogsb] .eb-bg{background-color:#17110d!important;}
[data-ogsb] .eb-card{background-color:#131a24!important;}
[data-ogsb] .eb-surface{background-color:#1b2431!important;}
${ctx.preview ? `[data-eb-id]{cursor:pointer;}` : ""}
</style>`;
}

function preheaderHtml(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  // Filler keeps the body text from leaking into the inbox preview after the preheader.
  const filler = "&#847;&zwnj;&nbsp;".repeat(60);
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(t)}${filler}</div>`;
}

/** Replaces merge tags with sample values (builder preview only). */
export function applySampleMerge(html, { base, storeName, attr = true, extra } = {}) {
  const b = cleanBaseUrl(base);
  const values = {
    ...SAMPLE_CONTACT,
    store_name: storeName || "PAIRO Lifestyle",
    full_name: `${SAMPLE_CONTACT.first_name} ${SAMPLE_CONTACT.last_name}`,
    shop_url: b + "/shop",
    year: String(new Date().getFullYear()),
    physical_address: "",
    unsubscribe_url: b + "/email-preferences?preview=1",
    preferences_url: b + "/email-preferences?preview=1",
  };
  return String(html).replace(/\{\{\s*([a-z_]+)\s*(?:\|([^{}]*))?\}\}/gi, (m, key, fallback) => {
    const k = key.toLowerCase();
    // Extra sample values from the screen using the builder (e.g. cart reminders: {{cart_items}}),
    // inserted as given (they are the screen's own trusted HTML / text).
    if (extra && Object.prototype.hasOwnProperty.call(extra, k)) return attr ? String(extra[k]) : String(extra[k]).replace(/<[^>]*>/g, " ");
    const v = Object.prototype.hasOwnProperty.call(values, k) ? values[k] : fallback ?? "";
    return attr ? escapeHtml(v) : v;
  });
}

/**
 * Builds the email.
 * @param {object} o
 * @param {Array} o.blocks        builder blocks
 * @param {object} o.design       { accent, background, contentBackground, font, radius }
 * @param {string} o.subject
 * @param {string} o.preheader
 * @param {object} o.settings     MarketingSettings (fromName, physicalAddress, footerText, brand)
 * @param {object} o.data         resolved data: { products: { [blockId]: { sig, items } }, blog: {...}, social: [] }
 * @param {boolean} o.preview     builder preview: block markers, placeholders, sample merge values
 * @param {string} o.mergePreview "sample" (default in preview) or "raw"
 * @param {string} o.baseUrl      absolute site URL for links and images
 * @param {string} o.currency     store currency for prices (default USD)
 * @returns {{ html: string, text: string }}
 */
export function buildEmail(o = {}) {
  const settings = o.settings && typeof o.settings === "object" ? o.settings : {};
  const design = normalizeDesign(o.design, settings.brand);
  const base = cleanBaseUrl(o.baseUrl);
  const preview = Boolean(o.preview);
  const ctx = {
    preview,
    settings,
    data: o.data || {},
    base,
    accent: design.accent,
    radius: design.radius,
    font: fontStack(design.font),
    storeName: String(settings.fromName || "").trim() || "PAIRO Lifestyle",
    currency: o.currency || "USD",
    year: new Date().getFullYear(),
    nested: false,
    width: INNER,
  };
  const blocks = normalizeBlocks(o.blocks);
  const footerBlock = blocks[blocks.length - 1];
  const rows = [];
  const texts = [];
  for (const block of blocks) {
    if (block.type === "footer") continue;
    let r = null;
    try {
      r = renderBlockInner(block, ctx);
    } catch {
      r = preview ? { pad: `12px ${PAD}px`, html: placeholder(ctx, "This block could not be shown", "Check its settings."), text: "" } : null;
    }
    if (!r) continue;
    const cls = r.cls === "eb-fullbleed" ? "" : r.cls || "eb-px";
    rows.push(`<tr${previewAttr(ctx, block.id)}><td${cls ? ` class="${cls}"` : ""} style="padding:${r.pad};">${r.html}</td></tr>`);
    if (r.text) texts.push(r.text.trim());
  }
  if (!rows.length && preview) {
    rows.push(`<tr><td style="padding:40px ${PAD}px;">${placeholder(ctx, "Your email is empty", "Drag a block here from the library, or click one to add it.")}</td></tr>`);
  }
  const footer = renderFooter(ctx, footerBlock?.id || "footer");
  const subject = String(o.subject || "").trim();
  const bg = design.background;
  const card = design.contentBackground;
  const radius = design.radius;

  let html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject || ctx.storeName)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>table,td,div,p,a,h1,h2,h3{font-family:Arial,sans-serif!important;}</style><![endif]-->
${design.font === "jakarta" ? `<!--[if !mso]><!--><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;700;800&amp;display=swap" rel="stylesheet"><!--<![endif]-->\n` : ""}${headStyles(ctx)}
</head>
<body id="eb-body" class="eb-page" style="margin:0;padding:0;background-color:${bg};word-spacing:normal;">
${preheaderHtml(o.preheader)}
<div role="article" aria-roledescription="email" aria-label="${escapeHtml(subject || ctx.storeName)}" lang="en" style="background-color:${bg};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="eb-bg" bgcolor="${bg}" style="background-color:${bg};">
<tr><td align="center" class="eb-outer" style="padding:28px 12px;">
<!--[if mso]><table role="presentation" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" class="eb-container" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="width:100%;max-width:${EMAIL_WIDTH}px;margin:0 auto;">
<tr><td class="eb-card" bgcolor="${card}" style="background-color:${card};border-radius:${radius}px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows.join("\n")}
<tr><td style="height:24px;font-size:0;line-height:0;">&nbsp;</td></tr>
</table>
</td></tr>
${footer.html}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</div>
</body>
</html>`;

  let text = [subject ? upperKeepTags(subject) : "", ...texts, footer.text].filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";

  if (preview && o.mergePreview !== "raw") {
    html = applySampleMerge(html, { base, storeName: ctx.storeName, extra: o.sampleMerge });
    text = applySampleMerge(text, { base, storeName: ctx.storeName, attr: false, extra: o.sampleMerge });
  }
  return { html, text };
}

/** Which database lookups the blocks need: [{ blockId, type, sig, props }]. */
export function dataRequests(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((b) => b && (b.type === "products" || b.type === "blog"))
    .map((b) => ({ blockId: b.id, type: b.type, sig: dataSignature(b), props: b.props || {} }));
}
