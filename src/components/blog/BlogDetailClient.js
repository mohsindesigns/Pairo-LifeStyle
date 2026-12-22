"use client";

// Blog post: serif title and standfirst, the big photo, the text in a 68ch reading column (pl-prose) with a quiet
// "On this page" list beside it, FAQs, the products of the story (ProductCard), then three more stories.
import Link from "next/link";
import { useState, useMemo } from "react";
import { ArrowLeft, ArrowRight, Share2, Plus, Minus } from "lucide-react";
import { motion, useScroll, useSpring, AnimatePresence } from "framer-motion";
import { extractTocSections } from "@/lib/blogToc";
import { sanitizeRichHtml } from "@/lib/richHtml";
import ProductCard from "@/components/home/ProductCard";

function makeInternalLinksDofollow(html) {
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

const showCategory = (c) => c && c.trim() !== "" && c.toLowerCase() !== "uncategorized";

const StoryCard = ({ post }) => (
  <Link href={`/blog/${post.slug}`} className="group block">
    <article>
      <div className="relative aspect-[3/2] overflow-hidden bg-bone">
        {post.image && <img src={post.image} alt={post.title} loading="lazy" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />}
      </div>
      <p className="mt-5 flex flex-wrap items-center gap-x-3 font-[family-name:var(--font-ui)] text-[12px] text-stone">
        {showCategory(post.category) && <span className="text-[11px] uppercase tracking-[0.14em]">{post.category}</span>}
        {showCategory(post.category) && <span aria-hidden="true">·</span>}
        <span>{post.date}</span>
      </p>
      <h3 className="mt-3 font-[family-name:var(--font-display)] text-[24px] leading-[1.15] text-ink transition-colors group-hover:text-ink-soft">
        {post.title}
      </h3>
    </article>
  </Link>
);

const CONTENT_STYLES = `
  .blog-content h2 { scroll-margin-top: 110px; }
  .blog-content h3 { scroll-margin-top: 110px; }
  .blog-content h4, .blog-content h5, .blog-content h6 { font-family: var(--font-ui); font-weight: 600; color: var(--color-ink); font-size: 16px; margin: 1.5em 0 0.4em; }
  .blog-content > *:first-child { margin-top: 0; }
  .blog-content ol > li[data-list="bullet"] { list-style-type: disc; }
  .blog-content blockquote { border-left: 2px solid var(--color-brass); padding: 4px 0 4px 22px; margin: 1.8em 0; font-family: var(--font-display); font-size: 1.5rem; line-height: 1.35; color: var(--color-ink); }
  .blog-content hr { border: 0; border-top: 1px solid var(--color-line); margin: 2.4em 0; }
  .blog-content em { font-style: italic; }
  .blog-content table { width: 100%; border-collapse: collapse; margin: 1.4em 0; font-size: 14px; display: block; overflow-x: auto; }
  .blog-content th, .blog-content td { border-bottom: 1px solid var(--color-line); padding: 10px 12px 10px 0; text-align: left; vertical-align: top; }
  .blog-content th { color: var(--color-ink); font-weight: 600; }
  .blog-content img { max-width: 100%; height: auto; margin: 2em auto; display: block; }
  .blog-content img[data-align="left"] { margin: 2em auto 2em 0; }
  .blog-content img[data-align="right"] { margin: 2em 0 2em auto; }
  .blog-content img[data-align="float-left"] { float: left; margin: 0.4em 1.5em 1em 0; display: inline-block; max-width: 50%; }
  .blog-content img[data-align="float-right"] { float: right; margin: 0.4em 0 1em 1.5em; display: inline-block; max-width: 50%; }
  .blog-content::after { content: ""; display: table; clear: both; }
`;

export default function BlogDetailClient({ post, posts = [], shopProducts = [], postDate }) {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 100, damping: 30, restDelta: 0.001 });

  const [openFaqIdx, setOpenFaqIdx] = useState(null);
  const [shared, setShared] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);

  const handleWebShare = async () => {
    const shareData = {
      title: post.title,
      text: post.excerpt || post.title,
      url: window.location.href
    };
    if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error(err);
        } else {
          return;
        }
      }
    }
    setShowShareMenu(!showShareMenu);
  };

  // The table of contents is computed during render (not in an effect), so the server HTML already contains it.
  const tocSections = useMemo(() => extractTocSections(post.content || ""), [post.content]);
  const showToc = post.showSidebarIndex !== false && tocSections.length > 0;

  // Body HTML: h1 → h2 (the page has one h1, the title), links dofollow, and the n-th <h2> gets the n-th contents id.
  const contentHtml = useMemo(() => {
    if (!post.content) return "";
    let html = sanitizeRichHtml(post.content || "")
      .replace(/<h1([^>]*)>/gi, "<h2$1>")
      .replace(/<\/h1>/gi, "</h2>");
    html = makeInternalLinksDofollow(html);
    let i = 0;
    return html.replace(/<h2(\s[^>]*)?>/gi, (m, attrs = "") => {
      const entry = tocSections[i++];
      if (!entry || /\sid=/i.test(attrs)) return m;
      return `<h2${attrs} id="${entry.id}">`;
    });
  }, [post.content, tocSections]);

  const scrollToSection = (id, title) => {
    let element = document.getElementById(id);
    if (!element && title) {
      const contentEl = document.querySelector(".blog-content");
      if (contentEl) {
        const headings = Array.from(contentEl.querySelectorAll("h2"));
        element = headings.find(h => h.textContent.trim() === title);
      }
    }
    if (!element) return;
    const navbarHeight = 100;
    const offsetPosition = element.getBoundingClientRect().top - document.body.getBoundingClientRect().top - navbarHeight;
    window.scrollTo({ top: offsetPosition, behavior: "smooth" });
  };

  const tocList = (
    <ol className="space-y-3 font-[family-name:var(--font-ui)] text-[13px] leading-snug">
      {tocSections.map((section) => (
        <li key={section.id}>
          <button type="button" onClick={() => scrollToSection(section.id, section.title)} className="text-left text-stone transition-colors hover:text-ink">
            {section.title}
          </button>
        </li>
      ))}
    </ol>
  );

  const shareLinkCls = "block w-full px-4 py-2.5 text-left font-[family-name:var(--font-ui)] text-[13px] text-ink transition-colors hover:bg-bone";
  const related = posts.slice(0, 3);

  return (
    <main className="min-h-screen bg-paper">
      <style dangerouslySetInnerHTML={{ __html: CONTENT_STYLES }} />
      <motion.div className="fixed left-0 right-0 top-0 z-[100] h-[2px] origin-left bg-ink" style={{ scaleX }} />

      {/* ── Header ──────────────────────────────────────── */}
      <header className="pl-container pt-8 md:pt-10">
        <div className="flex items-center justify-between gap-4">
          <Link href="/blog" className="inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] text-stone transition-colors hover:text-ink">
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} /> Journal
          </Link>
          <div className="relative">
            <button
              type="button"
              onClick={handleWebShare}
              className="inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] text-stone transition-colors hover:text-ink"
              aria-expanded={showShareMenu}
            >
              <Share2 className="h-4 w-4" strokeWidth={1.5} /> Share
            </button>
            <AnimatePresence>
              {showShareMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowShareMenu(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.2 }}
                    className="absolute right-0 z-50 mt-3 w-52 border border-line bg-paper py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(window.location.href);
                        setShared(true);
                        setShowShareMenu(false);
                        setTimeout(() => setShared(false), 2000);
                      }}
                      className={shareLinkCls}
                    >
                      {shared ? "Link copied" : "Copy link"}
                    </button>
                    <a
                      href={`https://api.whatsapp.com/send?text=${encodeURIComponent(post.title + " - " + window.location.href)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={shareLinkCls}
                      onClick={() => setShowShareMenu(false)}
                    >
                      WhatsApp
                    </a>
                    <a
                      href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(post.title)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={shareLinkCls}
                      onClick={() => setShowShareMenu(false)}
                    >
                      X / Twitter
                    </a>
                    <a
                      href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={shareLinkCls}
                      onClick={() => setShowShareMenu(false)}
                    >
                      Facebook
                    </a>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="mx-auto mt-12 max-w-[900px] text-center md:mt-16">
          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-[family-name:var(--font-ui)] text-[12px] text-stone">
            {showCategory(post.category) && <span className="text-[11px] uppercase tracking-[0.14em] text-brass">{post.category}</span>}
            {showCategory(post.category) && <span aria-hidden="true">·</span>}
            <span>{postDate}</span>
            <span aria-hidden="true">·</span>
            <span>{post.author || "Pairo Studio"}</span>
          </p>
          <h1 className="pl-display-xl mt-6 text-ink">{post.title}</h1>
          {post.excerpt && (
            <p className="mx-auto mt-7 max-w-[60ch] font-[family-name:var(--font-ui)] text-[17px] leading-relaxed text-ink-soft md:text-[18px]">
              {post.excerpt}
            </p>
          )}
        </div>
      </header>

      {post.image && (
        <figure className="pl-container mt-12 md:mt-16">
          <img
            src={post.image}
            alt={post.imageAlts?.[post.image] || post.title || "Blog image"}
            className="block max-h-[82vh] w-full bg-bone object-cover"
            fetchPriority="high"
          />
        </figure>
      )}

      {/* ── Body ────────────────────────────────────────── */}
      <div className="pl-container py-16 md:py-24">
        <div className={showToc ? "grid gap-10 lg:grid-cols-12 lg:gap-14" : "flex justify-center"}>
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

          <div id="blog-main-content" className={showToc ? "lg:col-span-9" : "w-full max-w-[68ch]"}>
            {contentHtml && (
              <section id="general" className="scroll-mt-32">
                <div className="pl-prose blog-content text-[16px] md:text-[17px]" dangerouslySetInnerHTML={{ __html: contentHtml }} />
              </section>
            )}

            {post.faqs && post.faqs.length > 0 && (
              <section id="faq" className="mt-16 max-w-[68ch] border-t border-ink pt-10">
                <h2 className="pl-display-s text-ink">Questions and answers</h2>
                <div className="mt-8 border-t border-line">
                  {post.faqs.map((faq, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={idx} className="border-b border-line">
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          aria-expanded={isOpen}
                          className="flex w-full items-center justify-between gap-6 py-5 text-left"
                        >
                          <h3 className="font-[family-name:var(--font-ui)] text-[16px] font-medium leading-snug text-ink">{faq.question}</h3>
                          {isOpen ? <Minus className="h-4 w-4 shrink-0 text-ink" strokeWidth={1.5} /> : <Plus className="h-4 w-4 shrink-0 text-ink" strokeWidth={1.5} />}
                        </button>
                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              <p className="pb-6 pr-10 font-[family-name:var(--font-ui)] text-[15px] leading-relaxed text-ink-soft">{faq.answer}</p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* ── Shop the story ──────────────────────────────── */}
      {shopProducts.length > 0 && (
        <section className="pl-section border-t border-line bg-paper" aria-labelledby="shop-story-title">
          <div className="pl-container">
            <div className="mb-10 flex items-end justify-between gap-6 md:mb-14">
              <div>
                <p className="pl-eyebrow mb-4">Shop the story</p>
                <h2 id="shop-story-title" className="pl-display-m text-ink">Pieces from this story</h2>
              </div>
              <Link href="/shop" className="pl-link hidden font-[family-name:var(--font-ui)] text-[13px] font-medium text-ink sm:inline-flex">
                Shop all
              </Link>
            </div>
            <div className="-mx-5 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
              <ul className="grid snap-x snap-mandatory auto-cols-[46%] grid-flow-col gap-x-3 gap-y-10 md:auto-cols-auto md:grid-flow-row md:grid-cols-4 md:gap-x-6">
                {shopProducts.map((p) => (
                  <li key={p._id} className="min-w-0 snap-start">
                    <ProductCard product={p} listName="Blog post" />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* ── More stories ────────────────────────────────── */}
      {related.length > 0 && (
        <section className="pl-section border-t border-line bg-bone">
          <div className="pl-container">
            <div className="mb-10 flex items-end justify-between gap-6 md:mb-14">
              <div>
                <p className="pl-eyebrow mb-4">The journal</p>
                <h2 className="pl-display-m text-ink">More stories</h2>
              </div>
              <Link href="/blog" className="pl-link inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] font-medium text-ink">
                All stories <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((rPost) => (
                <StoryCard key={rPost.id} post={rPost} />
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
