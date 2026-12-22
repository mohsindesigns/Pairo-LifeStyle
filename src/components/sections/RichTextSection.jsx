"use client";

// Policy and other text pages: a serif title, then the text in a 68ch reading column (pl-prose). Long pages
// (4+ headings) get a quiet "On this page" list: a sticky column on desktop, a fold-out on phones.
import { useMemo } from "react";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { displayCase } from "./_shared";

function makeLinksDofollow(html) {
  if (!html) return "";
  return html.replace(/<a\s+([^>]*href=["']([^"']*)["'][^>]*)>/gi, (match, body) => {
    if (/rel=["']([^"']*)["']/i.test(body)) {
      return match.replace(/rel=["']([^"']*)["']/gi, (relMatch, relValue) => {
        const cleanRel = relValue
          .replace(/\bnofollow\b/gi, '')
          .replace(/\bnoindex\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
        return cleanRel ? `rel="${cleanRel}"` : '';
      });
    }
    return match;
  });
}

const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");

const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "section";

// Give every <h2> an id (for the contents list) and collect the headings worth listing.
function withHeadingIds(html) {
  const toc = [];
  const used = new Set();
  const out = html.replace(/<h2(\s[^>]*)?>([\s\S]*?)<\/h2>/gi, (m, attrs = "", inner) => {
    const text = decode(inner.replace(/<[^>]+>/g, "")).trim();
    if (!text || /\sid=/i.test(attrs)) return m;
    let id = slugify(text);
    while (used.has(id)) id += "-x";
    used.add(id);
    if (!/^last updated/i.test(text)) toc.push({ id, text });
    return `<h2${attrs} id="${id}">${inner}</h2>`;
  });
  return { html: out, toc };
}

const PROSE_EXTRAS = `
  .pl-rt h1 { font-family: var(--font-display); font-weight: 400; color: var(--color-ink); font-size: 2.2rem; line-height: 1.1; margin: 1.4em 0 0.5em; }
  .pl-rt h2 { scroll-margin-top: 110px; }
  .pl-rt h4, .pl-rt h5, .pl-rt h6 { font-family: var(--font-ui); font-weight: 600; color: var(--color-ink); font-size: 15px; margin: 1.4em 0 0.4em; }
  .pl-rt > *:first-child { margin-top: 0; }
  .pl-rt ol > li[data-list="bullet"] { list-style-type: disc; }
  .pl-rt li[data-list="ordered"] { list-style-type: decimal; }
  .pl-rt blockquote { border-left: 2px solid var(--color-brass); padding: 4px 0 4px 20px; margin: 1.6em 0; font-family: var(--font-display); font-size: 1.35rem; line-height: 1.35; color: var(--color-ink); }
  .pl-rt hr { border: 0; border-top: 1px solid var(--color-line); margin: 2.2em 0; }
  .pl-rt em { font-style: italic; }
  .pl-rt table { width: 100%; border-collapse: collapse; margin: 1.4em 0; font-size: 14px; display: block; overflow-x: auto; }
  .pl-rt th, .pl-rt td { border-bottom: 1px solid var(--color-line); padding: 10px 12px 10px 0; text-align: left; vertical-align: top; }
  .pl-rt th { color: var(--color-ink); font-weight: 600; }
  .pl-rt img { max-width: 100%; height: auto; margin: 1.6em auto; display: block; }
  .pl-rt img[data-align="left"] { margin: 1.6em auto 1.6em 0; }
  .pl-rt img[data-align="right"] { margin: 1.6em 0 1.6em auto; }
  .pl-rt img[data-align="float-left"] { float: left; margin: 0.4em 1.5em 1em 0; display: inline-block; max-width: 50%; }
  .pl-rt img[data-align="float-right"] { float: right; margin: 0.4em 0 1em 1.5em; display: inline-block; max-width: 50%; }
  .pl-rt::after { content: ""; display: table; clear: both; }
`;

export default function RichTextSection({ title = "", content = "", headingLevel = "h1" }) {
  const { html, toc } = useMemo(
    () => withHeadingIds(makeLinksDofollow(sanitizeRichHtml(content || ""))),
    [content]
  );
  if (!content && !title) return null;

  const HeadingTag = headingLevel;
  const isTop = headingLevel === "h1";
  const showToc = toc.length >= 4;

  const tocList = (
    <ol className="space-y-2.5 font-[family-name:var(--font-ui)] text-[13px] leading-snug">
      {toc.map((h) => (
        <li key={h.id}>
          <a href={`#${h.id}`} className="text-stone transition-colors hover:text-ink">{h.text}</a>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <style>{PROSE_EXTRAS}</style>
      <section className={`bg-paper ${isTop ? "pt-14 pb-20 md:pt-20 md:pb-28" : "py-16 md:py-24"}`}>
        <div className="pl-container">
          {title && (
            <header className={`border-b border-line ${isTop ? "pb-10 md:pb-14" : "pb-8"} mb-10 md:mb-14`}>
              <HeadingTag className={`${isTop ? "pl-display-l" : "pl-display-m"} max-w-[20ch] text-ink`}>{displayCase(title)}</HeadingTag>
            </header>
          )}

          <div className={showToc ? "grid gap-10 lg:grid-cols-12 lg:gap-14" : ""}>
            {showToc && (
              <>
                <details className="border-y border-line py-4 lg:hidden">
                  <summary className="cursor-pointer font-[family-name:var(--font-ui)] text-[13px] font-medium text-ink">On this page</summary>
                  <div className="pt-4">{tocList}</div>
                </details>
                <nav aria-label="On this page" className="hidden lg:col-span-3 lg:block">
                  <div className="sticky top-28">
                    <p className="pl-eyebrow mb-5">On this page</p>
                    {tocList}
                  </div>
                </nav>
              </>
            )}
            {content && (
              <div
                className={`pl-prose pl-rt text-[16px] ${showToc ? "lg:col-span-9" : ""}`}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            )}
          </div>
        </div>
      </section>
    </>
  );
}
