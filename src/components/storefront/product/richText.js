// Product description HTML from the admin editor, made to read in the storefront's own type: sanitized, links
// followed, and the editor's inline styles / old link classes dropped so pl-prose decides the look.
import { sanitizeRichHtml } from "@/lib/sanitize";

export function makeLinksDofollow(html) {
  if (!html) return "";
  return html.replace(/<a\s+([^>]*href=["']([^"']*)["'][^>]*)>/gi, (match, body) => {
    if (/rel=["']([^"']*)["']/i.test(body)) {
      return match.replace(/rel=["']([^"']*)["']/gi, (relMatch, relValue) => {
        const cleanRel = relValue
          .replace(/\bnofollow\b/gi, "")
          .replace(/\bnoindex\b/gi, "")
          .replace(/\s+/g, " ")
          .trim();
        return cleanRel ? `rel="${cleanRel}"` : "";
      });
    }
    return match;
  });
}

export function productRichHtml(html) {
  if (!html) return "";
  return makeLinksDofollow(sanitizeRichHtml(html))
    .replace(/\s(?:style|class)=("[^"]*"|'[^']*')/gi, "")
    // Empty paragraphs / headings left by the editor (e.g. a heading with no text under it).
    .replace(/<(p|h[1-6])>(?:\s|&nbsp;|<br\s*\/?>|<span>\s*<\/span>|<strong>\s*<\/strong>)*<\/\1>/gi, "")
    // A heading with nothing after it (e.g. a "Why you'll love it" whose list was never filled in).
    .replace(/<(h[1-6])>(?:(?!<\/?h[1-6]).)*<\/\1>\s*$/is, "");
}

/** True when the HTML has visible text. */
export function hasText(html) {
  return !!(html && html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim());
}

/** "Tv Series Outfits" → "TV Series Outfits" (category names typed in the admin). */
export function prettyCategoryName(name = "") {
  return String(name).replace(/\bTv\b/g, "TV");
}
