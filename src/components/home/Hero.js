"use client";

// Homepage hero (hero_slider): full-bleed campaign image, one serif line bottom-left, one button. With more than one
// slide the images cross-fade every 7 s; quiet numbered lines bottom-right switch slides (docs/revamp/design-system.md).
import React, { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";
import { siteHref, imageSrc } from "./homeUtils";

const SLIDE_MS = 7000;

export default function Hero({
  slides: propSlides,
  brand: propBrand,
  labels: propLabels,
  badge: propBadge,
  headingLevel = "h1",
}) {
  const siteData = useSiteData();
  const slides = (propSlides || siteData?.hero?.slides || []).filter((s) => s && (s.image || s.mobileImage));
  const fallbackBadge = propBadge || siteData?.hero?.badge || propBrand?.tagline || "";
  const labels = propLabels || siteData?.hero?.labels || {};

  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  const go = useCallback((i) => setCurrent(((i % count) + count) % count), [count]);

  useEffect(() => {
    if (count <= 1 || paused) return;
    const t = setTimeout(() => go(current + 1), SLIDE_MS);
    return () => clearTimeout(t);
  }, [count, current, paused, go]);

  if (count === 0) return <div className="h-[88svh] min-h-[560px] bg-ink" aria-hidden="true" />;

  const slide = slides[current] || slides[0];
  const eyebrow = slide.badge || fallbackBadge;
  const buttonLabel = slide.buttonText || labels.viewCollection || "Shop now";
  const Heading = headingLevel;

  return (
    <section
      className="relative h-[88svh] min-h-[560px] max-h-[980px] w-full overflow-hidden bg-ink text-paper"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription={count > 1 ? "carousel" : undefined}
    >
      {slides.map((s, i) => {
        const desktop = imageSrc(s.image || s.mobileImage);
        const mobile = imageSrc(s.mobileImage || s.image);
        const active = i === current;
        return (
          <div
            key={i}
            className="absolute inset-0 transition-opacity duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ opacity: active ? 1 : 0 }}
            aria-hidden={!active}
          >
            {mobile !== desktop ? (
              <>
                <Image src={mobile} alt={s.title || "Pairo campaign"} fill priority={i === 0} sizes="100vw" className="object-cover object-center md:hidden" />
                <Image src={desktop} alt={s.title || "Pairo campaign"} fill priority={i === 0} sizes="100vw" className="hidden md:block object-cover object-center" />
              </>
            ) : (
              <Image src={desktop} alt={s.title || "Pairo campaign"} fill priority={i === 0} sizes="100vw" className={`object-cover object-center ${active ? "scale-100" : "scale-[1.04]"} transition-transform duration-[7000ms] ease-out`} />
            )}
          </div>
        );
      })}

      {/* Scrim: legible type over any photo */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/25 to-ink/10" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink/45 via-transparent to-transparent" />

      <div className="relative z-10 flex h-full items-end">
        <div className="pl-container pb-14 md:pb-20">
          <div className="max-w-[820px]" key={current}>
            {eyebrow && <p className="pl-eyebrow text-paper/75 mb-5">{eyebrow}</p>}
            <Heading className="pl-display-xl text-paper max-w-[15ch] text-[clamp(2.75rem,min(7.2vw,10svh),7rem)]">{slide.title}</Heading>
            {slide.subtitle && (
              <p className="mt-6 max-w-[46ch] font-[family-name:var(--font-ui)] text-[15px] md:text-[17px] leading-relaxed text-paper/80">
                {slide.subtitle}
              </p>
            )}
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Link href={siteHref(slide.link)} className="pl-btn pl-btn-light">
                {buttonLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {count > 1 && (
        <div className="absolute bottom-14 right-5 md:bottom-20 md:right-10 z-20 flex items-center gap-4">
          <span className="font-[family-name:var(--font-ui)] text-[12px] tabular-nums tracking-[0.14em] text-paper/70" aria-live="polite">
            {String(current + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
          <div className="flex gap-1.5">
            {slides.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => go(i)}
                aria-label={`Show slide ${i + 1}${s.title ? `: ${s.title}` : ""}`}
                aria-current={i === current}
                className="group flex h-8 items-center"
              >
                <span className={`block h-px transition-all duration-500 ${i === current ? "w-10 bg-paper" : "w-5 bg-paper/40 group-hover:bg-paper/70"}`} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
