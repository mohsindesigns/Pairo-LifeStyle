"use client";

// Gallery: our work as an even grid of 4:5 photos with their names, opening a detail view that links to the product.
// Items come from the section config, else /api/gallery/items.
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight, ShoppingBag, X } from "lucide-react";
import { SectionIntro } from "./_shared";

function GalleryCard({ item, onClick }) {
  return (
    <button
      type="button"
      className="group block w-full cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
      onClick={onClick}
      aria-label={`View ${item.title || "gallery item"}`}
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-bone">
        {item.image ? (
          <img src={item.image} alt={item.title || "Gallery item"} loading="lazy" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ShoppingBag className="h-8 w-8 text-sand" strokeWidth={1.5} />
          </div>
        )}
      </div>
      {item.title && (
        <p className="mt-3 line-clamp-2 font-[family-name:var(--font-ui)] text-[13px] leading-snug text-ink-soft transition-colors group-hover:text-ink">
          {item.title}
        </p>
      )}
    </button>
  );
}

function GalleryDetailModal({ item, onClose }) {
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const productUrl = item.linkedProductSlug
    ? `/product/${item.linkedProductSlug}`
    : item.linkedProductId
    ? `/product/${item.linkedProductId}`
    : item.linkedProduct
    ? `/product/${item.linkedProduct}`
    : "/shop";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/80 p-4 md:p-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={item.title || "Gallery item"}
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="relative grid max-h-[92vh] w-full max-w-5xl grid-cols-1 overflow-y-auto bg-paper md:h-[min(86vh,640px)] md:grid-cols-[1.25fr_1fr] md:overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center bg-paper text-ink transition-colors hover:bg-bone"
        >
          <X className="h-5 w-5" strokeWidth={1.5} />
        </button>

        <div className="relative h-[50vh] min-h-[260px] bg-bone md:h-full">
          {item.image ? (
            <img src={item.image} alt={item.title || "Gallery item"} className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <ShoppingBag className="h-12 w-12 text-sand" strokeWidth={1.5} />
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-8 p-6 md:p-10">
          <div>
            <p className="pl-eyebrow mb-4">From our workshop</p>
            <h2 className="pl-display-s text-ink">{item.title}</h2>
            {item.description && (
              <p className="mt-4 max-h-[30vh] overflow-y-auto font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-ink-soft md:max-h-[260px]">
                {item.description}
              </p>
            )}
            <p className="mt-4 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-stone">
              Want one like this, or with your own changes? We make every piece to order.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <Link href={productUrl} onClick={onClose} className="pl-btn pl-btn-primary pl-btn-block">
              View product <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
            <Link href="/custom-jacket" onClick={onClose} className="pl-btn pl-btn-secondary pl-btn-block">
              Make it custom
            </Link>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

// Stable reference: a fresh [] default on every render would re-run the loading effect.
const NO_ITEMS = [];

export default function GalleryGrid({
  sectionTitle = "Our work",
  sectionLabel = "Gallery",
  sectionDescription = "A selection of pieces from our workshop, each one cut and finished by hand.",
  emptyText = "Gallery coming soon. Check back for our latest work.",
  headingLevel = "h2",
  customItems = NO_ITEMS
}) {
  // The items configured in the dashboard render straight away; without them, the list comes from the API.
  const hasCustom = Array.isArray(customItems) && customItems.length > 0;
  const [fetched, setFetched] = useState([]);
  const [fetching, setFetching] = useState(!hasCustom);
  const [activeItem, setActiveItem] = useState(null);

  useEffect(() => {
    if (hasCustom) return undefined;
    let alive = true;
    fetch("/api/gallery/items")
      .then(r => r.json())
      .then(data => {
        if (alive && Array.isArray(data)) setFetched(data);
      })
      .catch(() => {})
      .finally(() => alive && setFetching(false));
    return () => { alive = false; };
  }, [hasCustom]);

  const items = hasCustom ? customItems : fetched;
  const loading = !hasCustom && fetching;

  return (
    <section className="pl-section bg-paper">
      <div className="pl-container">
        <SectionIntro
          label={sectionLabel}
          title={sectionTitle}
          description={sectionDescription}
          headingLevel={headingLevel}
          className="mb-12 md:mb-16"
        />

        {loading ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 md:gap-x-6 md:gap-y-12 lg:grid-cols-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
              <div key={i} className="animate-pulse">
                <div className="aspect-[4/5] bg-bone" />
                <div className="mt-3 h-3 w-2/3 bg-bone" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="border-t border-line py-20 text-center">
            <p className="font-[family-name:var(--font-ui)] text-[15px] text-stone">{emptyText}</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 md:gap-x-6 md:gap-y-12 lg:grid-cols-4">
            {items.map((item, index) => (
              <GalleryCard key={item._id || index} item={item} onClick={() => setActiveItem(item)} />
            ))}
          </div>
        )}

        <div className="mt-16 flex flex-col items-start justify-between gap-6 border-t border-line pt-10 md:mt-24 md:flex-row md:items-center">
          <p className="pl-display-s max-w-[24ch] text-ink">Have a piece in mind? We can make it for you.</p>
          <Link href="/custom-jacket" className="pl-btn pl-btn-primary">
            Start a custom jacket <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        </div>
      </div>

      <AnimatePresence>
        {activeItem && <GalleryDetailModal item={activeItem} onClose={() => setActiveItem(null)} />}
      </AnimatePresence>
    </section>
  );
}
