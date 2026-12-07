import { Parser } from "htmlparser2";
import { isSafeUrl } from "@/lib/richHtml";

// HTML mode of a sign-up form. Client-safe (the admin preview uses the same code as the shop).
//
// 1. sanitizeFormHtml: the admin's HTML is cleaned with a real parser and an allowlist, on save
//    (API) and again on render (shop and admin preview). No scripts, iframes, objects, forms,
//    inputs or buttons of its own, no on* attributes, no javascript:/data: links; <style> is kept
//    with dangerous CSS removed; <template data-state="success"> is kept for the thank-you state.
// 2. renderFormHtml: the {{ tags }} are swapped for real inputs that the app wires up (the
//    admin's HTML never submits anything itself). Tags only work in text, never in attributes.

const ALLOWED_TAGS = new Set([
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "strike",
  "del", "ins", "sub", "sup", "small", "mark", "span", "div", "section", "article", "aside", "header",
  "footer", "blockquote", "ul", "ol", "li", "a", "img", "figure", "figcaption", "picture", "label",
  "table", "thead", "tbody", "tr", "th", "td", "style", "template", "center",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "base", "col", "source", "embed", "param", "area", "wbr", "track"]);
// Dropped together with everything inside them.
const DROP_WITH_CONTENT = new Set([
  "script", "iframe", "object", "embed", "applet", "noscript", "textarea", "title", "svg", "math",
  "select", "option", "frameset", "frame", "noembed", "noframes", "xmp", "plaintext", "button",
  "head", "audio", "video", "canvas", "dialog",
]);
const GLOBAL_ATTRS = new Set(["class", "id", "title", "dir", "lang", "align", "style", "role", "aria-label", "aria-hidden"]);
const TAG_ATTRS = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "width", "height", "loading"]),
  td: new Set(["colspan", "rowspan", "width"]),
  th: new Set(["colspan", "rowspan", "width"]),
  table: new Set(["width", "cellpadding", "cellspacing"]),
  template: new Set(["data-state"]),
};
const URL_ATTRS = new Set(["href", "src"]);

const escapeText = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeText(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// Braces in attributes are encoded, so a {{ tag }} can never be expanded inside an attribute value.
const escapeAttrValue = (s) => escapeAttr(s).replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");

/**
 * CSS from a <style> block or a style="" attribute with script hooks removed: no expression(),
 * behavior, -moz-binding, javascript:/vbscript:, @import, backslash escapes (used to spell those in
 * disguise), "<" (so a block can never close its own <style>) and no "{{" (tags are text only).
 */
export function cleanCss(css) {
  let v = String(css ?? "");
  v = v.replace(/\\/g, "");
  v = v.replace(/</g, "");
  v = v.replace(/@import[^;]*;?/gi, "");
  v = v.replace(/expression\s*\(/gi, "(");
  v = v.replace(/(java|vb)script\s*:/gi, "");
  v = v.replace(/behavior\s*:/gi, "x-behavior:");
  v = v.replace(/-moz-binding/gi, "x-binding");
  v = v.replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }");
  // url(...) may only load http(s), protocol-relative, site-relative or data:image addresses.
  v = v.replace(/url\s*\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (m, q, u) => {
    const target = String(u).trim();
    if (/^data:image\//i.test(target) || isSafeUrl(target)) return `url("${target.replace(/"/g, "")}")`;
    return "none";
  });
  return v;
}

/** The admin's HTML with only safe markup kept. Safe to call on already-clean HTML (idempotent). */
export function sanitizeFormHtml(html) {
  if (typeof html !== "string" || !html) return "";
  let out = "";
  let dropDepth = 0;
  let inStyle = false;
  const open = [];
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (dropDepth || DROP_WITH_CONTENT.has(name)) {
          if (!VOID_TAGS.has(name)) dropDepth += 1;
          return;
        }
        if (!ALLOWED_TAGS.has(name)) return; // the tag goes, its text stays
        if (name === "style") {
          out += "<style>";
          inStyle = true;
          open.push(name);
          return;
        }
        let attrs = "";
        const allowed = TAG_ATTRS[name];
        for (const [rawKey, rawVal] of Object.entries(attribs)) {
          const key = rawKey.toLowerCase();
          if (!(GLOBAL_ATTRS.has(key) || allowed?.has(key))) continue;
          let val = rawVal ?? "";
          if (URL_ATTRS.has(key) && !isSafeUrl(val)) continue;
          if (key === "style") {
            val = cleanCss(val);
            if (!val.trim()) continue;
          }
          if (key === "target" && val !== "_blank" && val !== "_self") continue;
          if (key === "data-state" && val !== "success") continue;
          attrs += ` ${key}="${escapeAttrValue(val)}"`;
        }
        if (name === "a" && attribs.target === "_blank" && !/noopener/i.test(attribs.rel || "")) {
          attrs = attrs.replace(/ rel="[^"]*"/, "") + ` rel="${escapeAttr(`${attribs.rel || ""} noopener noreferrer`.trim())}"`;
        }
        out += `<${name}${attrs}>`;
        if (!VOID_TAGS.has(name)) open.push(name);
      },
      ontext(text) {
        if (dropDepth) return;
        out += inStyle ? cleanCss(text) : escapeText(text);
      },
      onclosetag(name) {
        if (dropDepth) {
          if (!VOID_TAGS.has(name)) dropDepth -= 1;
          return;
        }
        if (!ALLOWED_TAGS.has(name) || VOID_TAGS.has(name)) return;
        const at = open.lastIndexOf(name);
        if (at === -1) return;
        while (open.length > at) {
          const tag = open.pop();
          if (tag === "style") inStyle = false;
          out += `</${tag}>`;
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true }
  );
  parser.write(html);
  parser.end();
  while (open.length) out += `</${open.pop()}>`;
  return out;
}

const tagRe = (name) => new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, "g");
const has = (html, name) => tagRe(name).test(String(html || ""));
const indexOfTag = (html, name) => {
  const m = String(html || "").match(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`));
  return m ? m.index : -1;
};

/** The checks panel of the HTML editor. */
export function checkFormHtml(html) {
  const raw = String(html || "");
  const start = indexOfTag(raw, "form_start");
  const end = indexOfTag(raw, "form_end");
  const email = indexOfTag(raw, "email_input");
  const submit = indexOfTag(raw, "submit_button");
  const inside = (i) => i > -1 && start > -1 && i > start && (end === -1 || i < end);
  return {
    hasFormStart: start > -1,
    hasFormEnd: end > -1,
    hasEmail: email > -1,
    hasSubmit: submit > -1,
    emailInsideForm: inside(email),
    submitInsideForm: inside(submit),
    hasConsent: has(raw, "consent_text"),
    hasSuccess: /<template[^>]*data-state\s*=\s*["']?success/i.test(raw),
    ok: start > -1 && end > -1 && inside(email) && inside(submit),
  };
}

/** Splits clean HTML into the form markup and the <template data-state="success"> markup. */
export function splitStates(cleanHtml) {
  const html = String(cleanHtml || "");
  const m = html.match(/<template data-state="success">([\s\S]*?)<\/template>/);
  const form = html.replace(/<template\b[^>]*>[\s\S]*?<\/template>/g, "");
  return { form, success: m ? m[1] : "" };
}

const HONEYPOT =
  '<input type="text" name="hp_field" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0" />';

/**
 * Clean HTML with the {{ tags }} expanded into the real inputs. ctx: { buttonLabel,
 * emailPlaceholder, consentText, closable, firstName, couponCode, sending }.
 * Every value is escaped; the markup around the tags is the admin's (already sanitised).
 */
export function expandTags(cleanHtml, ctx = {}) {
  const e = escapeAttr;
  const firstName = String(ctx.firstName || "").trim();
  let html = String(cleanHtml || "");
  if (!firstName) html = html.replace(/,?\s*\{\{\s*first_name\s*\}\}/g, "");
  const map = {
    form_start: `<form data-pf-form novalidate>${HONEYPOT}`,
    form_end: '<p data-pf-error role="alert" hidden></p></form>',
    email_input: `<input type="email" name="email" required autocomplete="email" inputmode="email" placeholder="${e(ctx.emailPlaceholder || "Your email address")}" aria-label="Email address" />`,
    first_name_input: '<input type="text" name="firstName" autocomplete="given-name" placeholder="First name" aria-label="First name" maxlength="100" />',
    phone_input: '<input type="tel" name="phone" autocomplete="tel" inputmode="tel" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp number" maxlength="50" />',
    submit_button: `<button type="submit" data-pf-submit${ctx.sending ? " disabled" : ""}>${escapeText(ctx.sending ? "Sending…" : ctx.buttonLabel || "Subscribe")}</button>`,
    consent_text: `<span data-pf-consent>${escapeText(ctx.consentText || "")}</span>`,
    close_button: ctx.closable ? '<button type="button" data-pf-close aria-label="Close">&times;</button>' : "",
    coupon_code: `<span data-pf-code>${escapeText(ctx.couponCode || "")}</span>`,
    first_name: escapeText(firstName),
  };
  for (const [name, value] of Object.entries(map)) html = html.replace(tagRe(name), value);
  return html;
}

/** Both states ready to show: { form, success } (success "" when the template has none). */
export function renderFormHtml(rawOrCleanHtml, ctx = {}) {
  const clean = sanitizeFormHtml(rawOrCleanHtml);
  const { form, success } = splitStates(clean);
  return { form: expandTags(form, ctx), success: success ? expandTags(success, ctx) : "" };
}
