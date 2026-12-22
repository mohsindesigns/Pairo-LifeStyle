"use client";

// Size chart: one chart at a time, chosen from a row of tabs (Men's jacket, Women's jacket…), shown large; tap to
// see it full screen. Charts come from the section config, else /api/size-chart/items.
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Maximize2, X } from "lucide-react";
import { SectionIntro } from "./_shared";

// Stable reference: a fresh [] default on every render would re-run the loading effect.
const NO_CHARTS = [];

export default function SizeChartDisplay({
  sectionTitle = "Size charts",
  sectionLabel = "Measurements",
  sectionDescription = "Use these size charts to find your fit.",
  headingLevel = "h2",
  customCharts = NO_CHARTS
}) {
  // The charts configured in the dashboard render straight away; without them, the list comes from the API.
  const hasCustom = Array.isArray(customCharts) && customCharts.length > 0;
  const [fetched, setFetched] = useState([]);
  const [fetching, setFetching] = useState(!hasCustom);
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (hasCustom) return undefined;
    let alive = true;
    fetch("/api/size-chart/items")
      .then(r => r.json())
      .then(data => {
        if (alive && Array.isArray(data)) setFetched(data);
      })
      .catch(() => {})
      .finally(() => alive && setFetching(false));
    return () => { alive = false; };
  }, [hasCustom]);

  useEffect(() => {
    if (!zoomed) return undefined;
    const onKey = (e) => e.key === "Escape" && setZoomed(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [zoomed]);

  const items = (hasCustom ? customCharts : fetched).filter((c) => c?.image);
  const loading = !hasCustom && fetching;
  const current = items[Math.min(active, items.length - 1)];
  const chartName = (c, i) => c?.title || `Chart ${i + 1}`;

  return (
    <section className="pl-section bg-paper">
      <div className="pl-container">
        <SectionIntro
          label={sectionLabel}
          title={sectionTitle}
          description={sectionDescription}
          headingLevel={headingLevel}
          className="mb-10 md:mb-14"
        />

        {loading ? (
          <div className="animate-pulse">
            <div className="mb-8 h-11 border-b border-line" />
            <div className="aspect-[16/9] bg-bone" />
          </div>
        ) : items.length === 0 ? (
          <div className="border-t border-line py-20 text-center">
            <p className="font-[family-name:var(--font-ui)] text-[15px] text-stone">Size charts coming soon.</p>
          </div>
        ) : (
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
            <div className="lg:col-span-8">
              {items.length > 1 && (
                <div role="tablist" aria-label="Size charts" className="-mx-5 mb-8 flex overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-line px-5 md:mx-0 md:px-0">
                  {items.map((c, i) => {
                    const on = i === active;
                    return (
                      <button
                        key={c._id || i}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setActive(i)}
                        className={`-mb-px shrink-0 border-b-2 px-4 py-3 font-[family-name:var(--font-ui)] text-[13px] transition-colors first:pl-0 ${on ? "border-ink text-ink" : "border-transparent text-stone hover:text-ink"}`}
                      >
                        {chartName(c, i).replace(/\s*size chart$/i, "")}
                      </button>
                    );
                  })}
                </div>
              )}

              {current && (
                <figure role="tabpanel">
                  <button
                    type="button"
                    onClick={() => setZoomed(true)}
                    className="group relative block w-full border border-line bg-white text-left"
                    aria-label={`Open ${chartName(current, active)} full screen`}
                  >
                    <img src={current.image} alt={chartName(current, active)} className="h-auto w-full" />
                    <span className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center bg-paper/90 text-ink opacity-80 transition-opacity group-hover:opacity-100">
                      <Maximize2 className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                  </button>
                  <figcaption className="mt-3 flex items-baseline justify-between gap-4 font-[family-name:var(--font-ui)] text-[13px] text-stone">
                    <span className="text-ink">{chartName(current, active)}</span>
                    {current.description && <span>{current.description}</span>}
                  </figcaption>
                </figure>
              )}
            </div>

            <aside className="lg:col-span-4">
              <div className="border-t border-ink pt-6 lg:sticky lg:top-28">
                <h2 className="font-[family-name:var(--font-display)] text-[26px] leading-tight text-ink">How to measure</h2>
                <dl className="mt-6 divide-y divide-line border-y border-line font-[family-name:var(--font-ui)] text-[14px]">
                  {[
                    ["Chest", "Around the fullest part of the chest, under the arms, tape level."],
                    ["Waist", "Around your natural waistline, where you would wear a belt."],
                    ["Sleeve", "From the shoulder seam to the wrist bone, arm relaxed."],
                    ["Length", "From the base of the collar down to where the jacket should end."],
                  ].map(([k, v]) => (
                    <div key={k} className="py-4">
                      <dt className="font-medium text-ink">{k}</dt>
                      <dd className="mt-1 leading-relaxed text-ink-soft">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-6 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-ink-soft">
                  Between two sizes? Take the larger for a jacket worn over layers. Or have one made to your measurements.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link href="/custom-jacket" className="pl-btn pl-btn-primary">Made to measure</Link>
                  <Link href="/contact" className="pl-btn pl-btn-secondary">Ask us</Link>
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>

      {zoomed && current && (
        <div
          className="fixed inset-0 z-[100] overflow-auto bg-ink/90 p-4 md:p-10"
          role="dialog"
          aria-modal="true"
          aria-label={chartName(current, active)}
          onClick={() => setZoomed(false)}
        >
          <button
            type="button"
            onClick={() => setZoomed(false)}
            aria-label="Close"
            className="fixed right-4 top-4 z-10 flex h-10 w-10 items-center justify-center bg-paper text-ink hover:bg-bone"
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
          <img src={current.image} alt={chartName(current, active)} className="mx-auto h-auto w-full max-w-[1400px] bg-white" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </section>
  );
}
