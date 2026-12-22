"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Shuffle } from "lucide-react";
import ProductCard from "./ProductCard";
import { calmCase } from "./homeUtils";

const COLUMN_CLASS = {
  "2": "grid-cols-2",
  "3": "grid-cols-2 md:grid-cols-3",
  "4": "grid-cols-2 md:grid-cols-4",
};

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const formatPrice = (value) => `$${Number(value).toLocaleString("en-US")}`;

function formatRange(range) {
  return range.maxPrice !== null && range.maxPrice !== undefined
    ? `${formatPrice(range.minPrice)} – ${formatPrice(range.maxPrice)}`
    : `${formatPrice(range.minPrice)} and up`;
}

function RangeBlock({ range, index, layout, columns, exploreLabel, showCount, allowReshuffle, dark }) {
  const [items, setItems] = useState(range.products || []);
  const canReshuffle = allowReshuffle && range.randomize;

  // Shuffle after mount (never during render, so server and browser agree on the first paint).
  useEffect(() => {
    const t = setTimeout(() => setItems(range.randomize ? shuffle(range.products || []) : range.products || []), 0);
    return () => clearTimeout(t);
  }, [range.products, range.randomize]);

  const exploreHref = range.categorySlug
    ? `/shop?category=${encodeURIComponent(range.categorySlug)}&priceMin=${range.minPrice || 0}${range.maxPrice !== null && range.maxPrice !== undefined ? `&priceMax=${range.maxPrice}` : ""}`
    : `/shop?priceMin=${range.minPrice || 0}${range.maxPrice !== null && range.maxPrice !== undefined ? `&priceMax=${range.maxPrice}` : ""}`;
  const countText = `${range.total} ${range.total === 1 ? "piece" : "pieces"}`;

  return (
    <article
      id={`price-range-${index}`}
      className={`scroll-mt-24 border-t pt-8 md:pt-10 ${dark ? "border-white/15" : "border-line"}`}
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5 pb-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            {range.badge && (
              <span className={`pl-eyebrow ${dark ? "text-paper/70" : ""}`}>{range.badge}</span>
            )}
            <span className="font-[family-name:var(--font-ui)] text-[13px] tabular-nums opacity-70">{formatRange(range)}</span>
          </div>
          {range.label && <h3 className="pl-display-s">{range.label}</h3>}
          {showCount === "yes" && <p className="text-xs opacity-60">{countText}</p>}
        </div>

        <div className="flex items-center gap-3">
          {canReshuffle && (
            <button
              type="button"
              onClick={() => setItems(shuffle(range.products || []))}
              aria-label="Shuffle products"
              className={`flex h-11 w-11 items-center justify-center border transition-colors ${dark ? "border-white/25 hover:border-paper" : "border-line hover:border-ink"}`}
            >
              <Shuffle className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
          <Link
            href={exploreHref}
            className={`pl-btn ${dark ? "pl-btn-light" : "pl-btn-secondary"}`}
          >
            {exploreLabel}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {items.length === 0 ? (
        <div className={`border border-dashed p-10 text-center text-sm opacity-60 ${dark ? "border-white/20" : "border-line"}`}>
          No products in this price range yet.
        </div>
      ) : layout === "scroller" ? (
        <div className="flex snap-x snap-mandatory gap-3 md:gap-6 overflow-x-auto pb-2 scrollbar-hide">
          {items.map((product) => (
            <div key={product._id} className="w-[72%] shrink-0 snap-start sm:w-[260px]">
              <ProductCard product={product} listName={range.label || "Price range"} />
            </div>
          ))}
        </div>
      ) : (
        <div className={`grid gap-x-3 gap-y-10 md:gap-x-6 md:gap-y-14 ${COLUMN_CLASS[columns] || COLUMN_CLASS["4"]}`}>
          {items.map((product) => (
            <ProductCard key={product._id} product={product} listName={range.label || "Price range"} />
          ))}
        </div>
      )}
    </article>
  );
}

export default function PriceRangeShowcase({
  eyebrow,
  title,
  subtitle,
  background = "light",
  layout = "grid",
  columns = "4",
  exploreLabel = "Shop this range",
  showCount = "yes",
  shuffle: shuffleSetting = "yes",
  ranges = [],
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  if (!ranges.length) return null;

  const dark = background === "dark";
  const allowReshuffle = shuffleSetting !== "no";

  return (
    <section className={dark ? "bg-ink text-paper" : "bg-paper text-ink"}>
      <div className="pl-container pl-section space-y-12 md:space-y-16">
        <header className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className={`pl-eyebrow ${dark ? "text-paper/70" : ""}`}>{calmCase(eyebrow || "Shop by price")}</p>
            {title && <Heading className="pl-display-m">{calmCase(title)}</Heading>}
            {subtitle && <p className={`pl-body ${dark ? "text-paper/75" : ""}`}>{subtitle}</p>}
          </div>
          {ranges.length > 1 && (
            <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Jump to price range">
              {ranges.map((range, i) => (
                <a
                  key={i}
                  href={`#price-range-${i}`}
                  className={`font-[family-name:var(--font-ui)] text-[13px] underline-offset-4 decoration-1 hover:underline ${dark ? "text-paper/80 hover:text-paper" : "text-stone hover:text-ink"}`}
                >
                  {range.label || formatRange(range)}
                </a>
              ))}
            </nav>
          )}
        </header>

        {ranges.map((range, index) => (
          <RangeBlock
            key={index}
            range={range}
            index={index}
            layout={layout}
            columns={columns}
            exploreLabel={exploreLabel}
            showCount={showCount}
            allowReshuffle={allowReshuffle}
            dark={dark}
          />
        ))}
      </div>
    </section>
  );
}
