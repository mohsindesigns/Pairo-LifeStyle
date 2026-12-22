"use client";

// Custom Jacket: how it works. A numbered index of the steps, then each step as an editorial row (number, title,
// text beside its photo, alternating sides). Steps come from the section config, else /api/custom-jacket/process.
import React, { useEffect, useState } from "react";
import { displayCase } from "./_shared";

function ProcessStep({ item, index }) {
  const flip = index % 2 === 1;
  const headingText = item.heading || item.title || "Process step";
  const n = String(item.stepNumber || index + 1).padStart(2, "0");

  return (
    <article id={`step-${index + 1}`} className="grid items-start gap-8 border-t border-line pt-10 md:grid-cols-12 md:gap-12 md:pt-14 scroll-mt-28">
      <div className={`md:col-span-6 ${flip ? "md:order-2" : ""}`}>
        <div className="relative aspect-[4/3] overflow-hidden bg-bone">
          {item.image ? (
            <img src={item.image} alt={displayCase(headingText)} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center font-[family-name:var(--font-display)] text-[120px] text-sand">{n}</span>
          )}
        </div>
      </div>
      <div className={`md:col-span-6 ${flip ? "md:order-1 md:pr-6" : "md:pl-6"}`}>
        <p className="font-[family-name:var(--font-display)] text-[56px] leading-none text-brass md:text-[72px]">{n}</p>
        <h3 className="pl-display-s mt-5 text-ink">{displayCase(headingText)}</h3>
        {item.description && (
          <p className="mt-5 max-w-[60ch] font-[family-name:var(--font-ui)] text-[15px] leading-[1.75] text-ink-soft md:text-[16px]">{item.description}</p>
        )}
      </div>
    </article>
  );
}

// Stable reference: a fresh [] default on every render would re-trigger the effect below forever.
const NO_STEPS = [];

export default function CustomJacketProcess({
  sectionTitle = "How it works",
  sectionLabel = "The process",
  sectionDescription = "From your first idea to the finished jacket, in four steps.",
  headingLevel = "h2",
  customSteps = NO_STEPS
}) {
  // The steps configured in the dashboard render straight away; without them, the list comes from the API.
  const hasCustom = Array.isArray(customSteps) && customSteps.length > 0;
  const [fetched, setFetched] = useState([]);
  const [fetching, setFetching] = useState(!hasCustom);
  const Heading = headingLevel;

  useEffect(() => {
    if (hasCustom) return undefined;
    let alive = true;
    fetch("/api/custom-jacket/process")
      .then((r) => r.json())
      .then((data) => {
        if (alive && Array.isArray(data)) setFetched(data);
      })
      .catch(() => {})
      .finally(() => alive && setFetching(false));
    return () => { alive = false; };
  }, [hasCustom]);

  const items = hasCustom ? customSteps : fetched;
  const loading = !hasCustom && fetching;

  const defaultSteps = [
    {
      stepNumber: 1,
      image: "https://images.unsplash.com/photo-1586023492125-27b2c045efd7?q=80&w=1000&auto=format&fit=crop",
      heading: "Share your vision",
      description: "Fill out our inquiry form. Tell us about your dream jacket: the style, leather, colour and any detail that matters to you. The more you share, the closer we get."
    },
    {
      stepNumber: 2,
      image: "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?q=80&w=1000&auto=format&fit=crop",
      heading: "Consultation",
      description: "Our craftsmen review your brief and get in touch to talk it through, recommending the leather, hardware and construction to match."
    },
    {
      stepNumber: 3,
      image: "https://images.unsplash.com/photo-1591047139829-d91aecb6caea?q=80&w=1000&auto=format&fit=crop",
      heading: "Made by hand",
      description: "We cut your pattern, choose the hides and build your jacket using traditional techniques. Quality is never compromised."
    },
    {
      stepNumber: 4,
      image: "https://images.unsplash.com/photo-1520975954732-35dd2229969e?q=80&w=1000&auto=format&fit=crop",
      heading: "Delivered to you",
      description: "Your jacket arrives ready to wear, with a care guide and our continued support."
    }
  ];

  const displayItems = items.length > 0 ? items : defaultSteps;

  return (
    <section className="pl-section bg-paper">
      <div className="pl-container">
        <div className="grid gap-10 md:grid-cols-12 md:gap-12">
          <div className="md:col-span-6">
            {sectionLabel && <p className="pl-eyebrow mb-4">{displayCase(sectionLabel)}</p>}
            <Heading className="pl-display-l text-ink">{displayCase(sectionTitle)}</Heading>
          </div>
          <div className="md:col-span-6 md:pt-10">
            {sectionDescription && (
              <p className="font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft md:text-[17px]">{sectionDescription}</p>
            )}
          </div>
        </div>

        {/* The sequence at a glance */}
        {!loading && (
          <ol className="mt-14 grid grid-cols-2 border-t border-ink md:mt-20 md:grid-cols-4">
            {displayItems.map((item, index) => (
              <li key={item._id || index} className="border-b border-line md:border-b-0 md:[&:not(:last-child)]:border-r odd:border-r md:odd:border-r-0">
                <a href={`#step-${index + 1}`} className="block h-full p-4 transition-colors hover:bg-bone md:p-6">
                  <span className="font-[family-name:var(--font-ui)] text-[12px] font-medium tabular-nums text-brass">
                    {String(item.stepNumber || index + 1).padStart(2, "0")}
                  </span>
                  <span className="mt-2 block font-[family-name:var(--font-ui)] text-[14px] leading-snug text-ink">
                    {displayCase(item.heading || item.title || "Step")}
                  </span>
                </a>
              </li>
            ))}
          </ol>
        )}

        {loading ? (
          <div className="mt-20 space-y-16">
            {[0, 1].map((i) => (
              <div key={i} className="grid animate-pulse gap-8 md:grid-cols-2">
                <div className="aspect-[4/3] bg-bone" />
                <div className="space-y-4 py-8">
                  <div className="h-12 w-16 bg-bone" />
                  <div className="h-8 w-64 bg-bone" />
                  <div className="h-24 bg-bone" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-16 space-y-16 md:mt-24 md:space-y-24">
            {displayItems.map((item, index) => (
              <ProcessStep key={item._id || index} item={item} index={index} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
