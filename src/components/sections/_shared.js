"use client";

// Shared pieces of the revamped content pages (About, Contact, Custom Jacket, Gallery, Size chart, Blog):
// the full-bleed PageHero and displayCase(). docs/revamp/design-system.md.
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

// Words that stay in capitals when a shouting title is turned into sentence case.
const KEEP_UPPER = new Set(["TV", "USA", "US", "UK", "UAE", "EU", "FAQ", "FAQS", "DHL", "VAT", "B3", "A2", "MA-1", "XS", "XL", "XXL", "3XL", "4XL", "DIY", "ID"]);

/**
 * Titles typed in capitals ("WHERE COMFORT MEETS CRAFT") read as shouting in a serif display face: turn an all-caps
 * string into sentence case ("Where comfort meets craft"), keeping acronyms and the brand name. Text with any
 * lower-case letter is left exactly as typed.
 */
export function displayCase(text) {
  if (typeof text !== "string") return text;
  const t = text.trim();
  if (!/[A-Z]/.test(t) || /[a-z]/.test(t) || t.length < 4) return text;
  const lower = t.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, p, c) => p + c.toUpperCase());
  return lower
    .split(/(\s+)/)
    .map((w) => {
      const bare = w.replace(/[^\w-]/g, "").toUpperCase();
      if (KEEP_UPPER.has(bare)) return w.toUpperCase();
      if (bare === "PAIRO") return w.replace(/pairo/i, "Pairo");
      return w;
    })
    .join("");
}

function HeroImage({ image, mobileImage, alt, priority }) {
  if (!image && !mobileImage) return null;
  return (
    <>
      {mobileImage ? (
        <>
          <img src={mobileImage} alt={alt} className="md:hidden absolute inset-0 h-full w-full object-cover" fetchPriority={priority ? "high" : undefined} />
          <img src={image || mobileImage} alt={alt} className="hidden md:block absolute inset-0 h-full w-full object-cover" fetchPriority={priority ? "high" : undefined} />
        </>
      ) : (
        <img src={image} alt={alt} className="absolute inset-0 h-full w-full object-cover" fetchPriority={priority ? "high" : undefined} />
      )}
    </>
  );
}

/**
 * The full-bleed hero of the content pages. slides: [{ title, subtitle, label, image, mobileImage, buttonText, link }]
 * (one or more; several crossfade every 7 s). height: "tall" (About, Custom Jacket) | "medium" | "short".
 * Without an image it becomes a quiet bone-coloured title band.
 */
export function PageHero({ slides = [], headingLevel = "h1", height = "tall", breadcrumb, secondary, onLinkClick }) {
  const list = slides.filter(Boolean);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (list.length <= 1) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % list.length), 7000);
    return () => clearInterval(t);
  }, [list.length]);

  const current = list[index] || {};
  const Heading = headingLevel;
  const hasImage = list.some((s) => s.image || s.mobileImage);
  const heights = { tall: "min-h-[78svh] md:min-h-[86vh]", medium: "min-h-[60svh] md:min-h-[68vh]", short: "min-h-[44svh] md:min-h-[52vh]" };

  const crumbs = breadcrumb ? (
    <nav aria-label="Breadcrumb" className={`flex items-center gap-1.5 font-[family-name:var(--font-ui)] text-[12px] ${hasImage ? "text-paper/75" : "text-stone"}`}>
      <Link href="/" className={hasImage ? "hover:text-paper" : "hover:text-ink"}>Home</Link>
      <ChevronRight className="h-3 w-3" aria-hidden="true" />
      <span className={hasImage ? "text-paper" : "text-ink"}>{breadcrumb}</span>
    </nav>
  ) : null;

  const button = (slide) =>
    slide.buttonText && slide.link ? (
      <Link
        href={slide.link}
        onClick={onLinkClick ? (e) => onLinkClick(e, slide.link) : undefined}
        className={`pl-btn ${hasImage ? "pl-btn-light" : "pl-btn-primary"}`}
      >
        {displayCase(slide.buttonText)}
      </Link>
    ) : null;

  if (!hasImage) {
    return (
      <section className="bg-bone">
        <div className="pl-container pt-16 pb-16 md:pt-24 md:pb-24">
          {crumbs && <div className="mb-8">{crumbs}</div>}
          {current.label && <p className="pl-eyebrow mb-5">{current.label}</p>}
          <Heading className="pl-display-l text-ink max-w-[18ch]">{displayCase(current.title)}</Heading>
          {current.subtitle && <p className="pl-body mt-6 max-w-[56ch] text-[16px] md:text-[17px]">{current.subtitle}</p>}
          {(button(current) || secondary) && (
            <div className="mt-10 flex flex-wrap gap-3">
              {button(current)}
              {secondary}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className={`relative isolate flex ${heights[height] || heights.tall} items-end overflow-hidden bg-ink text-paper`}>
      {list.map((slide, i) => (
        <div
          key={i}
          aria-hidden={i !== index}
          className="absolute inset-0 transition-opacity duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ opacity: i === index ? 1 : 0 }}
        >
          <HeroImage image={slide.image} mobileImage={slide.mobileImage} alt={slide.title || ""} priority={i === 0} />
        </div>
      ))}
      {/* Scrim for legibility: dark at the bottom-left where the words sit */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/25 to-ink/10" aria-hidden="true" />
      <div className="absolute inset-0 bg-gradient-to-r from-ink/45 to-transparent" aria-hidden="true" />

      <div className="pl-container relative z-10 pb-14 md:pb-20 pt-40">
        {crumbs && <div className="mb-8">{crumbs}</div>}
        {current.label && <p className="pl-eyebrow mb-5 !text-paper/75">{current.label}</p>}
        <Heading className="pl-display-xl max-w-[16ch] text-paper">{displayCase(current.title)}</Heading>
        {current.subtitle && (
          <p className="mt-6 max-w-[52ch] font-[family-name:var(--font-ui)] text-[15px] md:text-[17px] leading-relaxed text-paper/85">{current.subtitle}</p>
        )}
        {(button(current) || secondary) && (
          <div className="mt-10 flex flex-wrap gap-3">
            {button(current)}
            {secondary}
          </div>
        )}
        {list.length > 1 && (
          <div className="mt-12 flex gap-2" role="tablist" aria-label="Slides">
            {list.map((_, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Slide ${i + 1}`}
                onClick={() => setIndex(i)}
                className="group h-6 py-2.5"
              >
                <span className={`block h-px w-10 transition-colors ${i === index ? "bg-paper" : "bg-paper/35 group-hover:bg-paper/60"}`} />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** Eyebrow + serif title + optional intro, the opening of a content section. */
export function SectionIntro({ label, title, description, headingLevel = "h2", align = "left", tone = "light", className = "" }) {
  const Heading = headingLevel;
  const center = align === "center";
  const dark = tone === "dark";
  return (
    <div className={`${center ? "mx-auto text-center max-w-2xl" : "max-w-3xl"} ${className}`}>
      {label && <p className={`pl-eyebrow mb-4 ${dark ? "!text-paper/65" : ""}`}>{label}</p>}
      {title && <Heading className={`pl-display-m ${dark ? "text-paper" : "text-ink"}`}>{displayCase(title)}</Heading>}
      {description && (
        <p className={`mt-5 font-[family-name:var(--font-ui)] text-[15px] md:text-[16px] leading-relaxed ${dark ? "text-paper/80" : "text-ink-soft"} ${center ? "mx-auto" : ""} max-w-[60ch]`}>
          {description}
        </p>
      )}
    </div>
  );
}
