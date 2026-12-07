import { Parser } from "htmlparser2";

// Rich text written in the dashboard (blog posts, product descriptions, category text, CMS
// sections) is shown as HTML on the shop, which shares its origin with the admin. Without
// cleaning, anyone who can edit a blog post could add <img onerror=…> that runs as whichever
// Super Admin later views the page. This parses the HTML with a real parser and rebuilds it from
// an allowlist: known tags, known attributes, safe link/image addresses. Everything else (scripts,
// event handlers, javascript: links, <svg>, <iframe>, forms…) is dropped.

const ALLOWED_TAGS = new Set([
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "strike",
  "del", "ins", "sub", "sup", "small", "mark", "span", "div", "section", "article", "aside", "header",
  "footer", "blockquote", "pre", "code", "ul", "ol", "li", "dl", "dt", "dd", "a", "img", "figure",
  "figcaption", "picture", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "col",
  "colgroup", "abbr", "cite", "q", "time", "address", "details", "summary", "kbd", "var", "samp",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "col"]);
// Dropped together with everything inside them.
const DROP_WITH_CONTENT = new Set([
  "script", "style", "iframe", "object", "embed", "applet", "template", "noscript", "textarea",
  "title", "svg", "math", "select", "option", "frameset", "frame", "noembed", "noframes", "xmp", "plaintext",
]);

const GLOBAL_ATTRS = new Set(["class", "id", "title", "dir", "lang", "align", "style"]);
const TAG_ATTRS = {
  a: new Set(["href", "target", "rel", "name"]),
  img: new Set(["src", "alt", "width", "height", "loading"]),
  td: new Set(["colspan", "rowspan", "scope", "width"]),
  th: new Set(["colspan", "rowspan", "scope", "width"]),
  col: new Set(["span", "width"]),
  colgroup: new Set(["span"]),
  ol: new Set(["start", "type", "reversed"]),
  li: new Set(["value"]),
  time: new Set(["datetime"]),
  blockquote: new Set(["cite"]),
  q: new Set(["cite"]),
  table: new Set(["width", "border", "cellpadding", "cellspacing"]),
  details: new Set(["open"]),
};
const URL_ATTRS = new Set(["href", "src", "cite"]);

const escapeText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeText(s).replace(/"/g, "&quot;");

/** http(s), mailto, tel, or a relative address; never javascript:, data:, vbscript:… */
export function isSafeUrl(value) {
  // Browsers ignore control characters and whitespace inside a scheme ("java\tscript:").
  const v = String(value || "").replace(/[\u0000- \u007f-\u009f]/g, "").toLowerCase();
  if (!v) return false;
  const scheme = v.match(/^([a-z][a-z0-9+.-]*):/);
  if (!scheme) return true; // relative, #anchor, //host
  return ["http", "https", "mailto", "tel"].includes(scheme[1]);
}

function cleanStyle(value) {
  const v = String(value || "");
  // url() can load anything, expression()/behavior are old IE script hooks.
  if (/url\s*\(|expression|javascript|behavior|@import|\\/i.test(v)) return "";
  return v;
}

/** The HTML with only allowed tags and attributes kept. */
export function sanitizeRichHtml(html) {
  if (typeof html !== "string" || !html) return "";
  let out = "";
  let dropDepth = 0;
  const open = [];
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (dropDepth || DROP_WITH_CONTENT.has(name)) {
          if (!VOID_TAGS.has(name)) dropDepth += 1;
          return;
        }
        if (!ALLOWED_TAGS.has(name)) return; // the tag goes, its text stays
        let attrs = "";
        const allowed = TAG_ATTRS[name];
        for (const [rawKey, rawVal] of Object.entries(attribs)) {
          const key = rawKey.toLowerCase();
          if (!(GLOBAL_ATTRS.has(key) || allowed?.has(key))) continue;
          let val = rawVal ?? "";
          if (URL_ATTRS.has(key) && !isSafeUrl(val)) continue;
          if (key === "style") { val = cleanStyle(val); if (!val) continue; }
          if (key === "target" && val !== "_blank" && val !== "_self") continue;
          attrs += ` ${key}="${escapeAttr(val)}"`;
        }
        if (name === "a" && attribs.target === "_blank" && !/noopener/i.test(attribs.rel || "")) {
          attrs = attrs.replace(/ rel="[^"]*"/, "") + ` rel="${escapeAttr(`${attribs.rel || ""} noopener noreferrer`.trim())}"`;
        }
        out += `<${name}${attrs}>`;
        if (!VOID_TAGS.has(name)) open.push(name);
      },
      ontext(text) {
        if (!dropDepth) out += escapeText(text);
      },
      onclosetag(name, isImplied) {
        if (dropDepth) {
          if (!VOID_TAGS.has(name) && (DROP_WITH_CONTENT.has(name) || dropDepth > 0)) dropDepth -= 1;
          return;
        }
        if (!ALLOWED_TAGS.has(name) || VOID_TAGS.has(name)) return;
        const at = open.lastIndexOf(name);
        if (at === -1) return;
        // Close anything left open inside it, so the output is always well nested.
        while (open.length > at) out += `</${open.pop()}>`;
        void isImplied;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true }
  );
  parser.write(html);
  parser.end();
  while (open.length) out += `</${open.pop()}>`;
  return out;
}
