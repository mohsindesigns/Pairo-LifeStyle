"use client";

// Product collection (product_grid): SectionHeader, then a 4-column grid (2 on phones) of ProductCard, or a
// horizontal rail with arrows when the section's layoutType is "carousel". At most 16 products.
import { useEffect, useRef, useState, useCallback } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ProductCard from "./ProductCard";
import { SectionHeader } from "@/components/storefront/ui";
import { trackViewItemList } from "@/lib/analytics";
import { useSiteData } from "@/context/SiteContext";
import { siteHref, calmCase } from "./homeUtils";

export default function ProductSection({
  title,
  products = [],
  seriesLabel,
  ctaLabel,
  ctaLink,
  layoutType,
  headingLevel = "h2",
}) {
  const siteData = useSiteData();
  const activeProducts = (products || []).filter((p) => p && !p.isDeleted && p.status === "Published").slice(0, 16);
  const listTitle = title || "Home products";
  const rail = layoutType === "carousel";

  // Count a list impression once, when the section actually scrolls into view.
  const sectionRef = useRef(null);
  const impressionSent = useRef(false);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || impressionSent.current || activeProducts.length === 0) return;
    const send = () => {
      if (impressionSent.current) return;
      impressionSent.current = true;
      trackViewItemList(activeProducts, String(listTitle));
    };
    if (typeof IntersectionObserver === "undefined") { send(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { send(); io.disconnect(); }
    }, { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [activeProducts, listTitle]);

  // Rail scrolling
  const railRef = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const readEdges = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
  }, []);
  useEffect(() => {
    if (!rail) return;
    const el = railRef.current;
    if (!el) return;
    readEdges();
    el.addEventListener("scroll", readEdges, { passive: true });
    window.addEventListener("resize", readEdges);
    return () => { el.removeEventListener("scroll", readEdges); window.removeEventListener("resize", readEdges); };
  }, [rail, readEdges]);
  const scrollRail = (dir) => {
    const el = railRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: "smooth" });
  };

  if (!siteData || activeProducts.length === 0) return null;

  const eyebrow = seriesLabel ? calmCase(seriesLabel) : null;
  const link = siteHref(ctaLink, "/shop");
  const linkLabel = calmCase(ctaLabel || siteData?.products?.labels?.archiveIndex || "View all");

  return (
    <section ref={sectionRef} className="pl-section">
      <div className="pl-container">
        <div>
          <SectionHeader eyebrow={eyebrow} title={calmCase(title)} href={link} linkLabel={linkLabel} as={headingLevel} />
          {rail && (
            <div className="hidden md:flex justify-end gap-2 -mt-6 mb-6">
              <button type="button" onClick={() => scrollRail(-1)} disabled={edges.start} aria-label="Previous products" className="flex h-11 w-11 items-center justify-center border border-line text-ink transition-colors hover:border-ink disabled:opacity-30 disabled:hover:border-line">
                <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <button type="button" onClick={() => scrollRail(1)} disabled={edges.end} aria-label="More products" className="flex h-11 w-11 items-center justify-center border border-line text-ink transition-colors hover:border-ink disabled:opacity-30 disabled:hover:border-line">
                <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        {rail ? (
          <div
            ref={railRef}
            className="-mx-5 md:-mx-10 flex snap-x snap-mandatory gap-3 md:gap-6 overflow-x-auto scroll-px-5 md:scroll-px-10 px-5 md:px-10 pb-2 scrollbar-hide"
          >
            {activeProducts.map((product) => (
              <div key={product._id || product.id} className="w-[62vw] sm:w-[40vw] md:w-[calc((100%-3*24px)/4)] shrink-0 snap-start">
                <ProductCard product={product} listName={listTitle} />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-10 md:gap-x-6 md:gap-y-14">
            {activeProducts.map((product) => (
              <ProductCard key={product._id || product.id} product={product} listName={listTitle} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
