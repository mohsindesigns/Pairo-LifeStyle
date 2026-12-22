"use client";

// About page opening: a full-bleed campaign image with the brand line, then a quiet row of the materials
// (the old marquee items) as craft facts. Props unchanged (admin section schema).
import { PageHero, displayCase } from "./_shared";

export default function AboutHero({
  slides,
  title = "Where comfort meets craft",
  subtitle = "We bridge the gap between artisanal heritage and contemporary lifestyle, creating pieces that resonate with the spirit of the modern individual.",
  label = "Our story",
  image = "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&q=80",
  mobileImage = "",
  buttonText = "Explore the collection",
  link = "/shop",
  marqueeEnabled = "true",
  marqueeItems,
  headingLevel = "h1",
}) {
  const list = slides && slides.length > 0 ? slides : [{ title, subtitle, label, image, mobileImage, buttonText, link }];
  const facts = (marqueeItems || []).map((m) => m?.text).filter(Boolean);

  return (
    <>
      <PageHero slides={list} headingLevel={headingLevel} height="tall" />
      {marqueeEnabled === "true" && facts.length > 0 && (
        <div className="border-b border-line bg-paper">
          <ul className="pl-container flex flex-wrap items-center justify-center gap-x-10 gap-y-3 py-6 md:py-7">
            {facts.map((f, i) => (
              <li key={i} className="flex items-center gap-10 font-[family-name:var(--font-ui)] text-[11px] font-medium uppercase tracking-[0.18em] text-ink-soft">
                {i > 0 && <span className="hidden md:block h-1 w-1 rounded-full bg-sand" aria-hidden="true" />}
                {displayCase(f)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
