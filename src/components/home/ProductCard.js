"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { useState, useRef } from "react";
import { getProductUrl } from "@/lib/routes";
import { trackSelectItem } from "@/lib/analytics";
import { preloadFlyImage } from "@/lib/flyToCart";
import { useQuickAdd } from "@/components/storefront/useQuickAdd";
import SizeSelectionModal from "@/components/product/SizeSelectionModal";
import Price, { usePriceSummary } from "@/components/storefront/Price";
import { Tag, RatingLine } from "@/components/storefront/ui";

export default function ProductCard({ product, listName = "Product List" }) {
  const [isHovered, setIsHovered] = useState(false);
  const cardRef = useRef(null);
  const { quickAdd: handleAddToBag, addAndFly, needsOptions, soldOut, optionsOpen: isOptionsModalOpen, closeOptions } = useQuickAdd(product, cardRef);

  // GA4 Event: select_item — the shopper clicked this product within a list.
  const handleSelect = () => trackSelectItem(product, listName);

  const summary = usePriceSummary(product);

  const getAbsoluteUrl = (url) => {
    if (!url) return "/placeholder.jpg";
    if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
      return url;
    }
    return url.startsWith("/") ? url : `/${url}`;
  };

  const mainImage = getAbsoluteUrl(product.images?.[0] || product.image);
  const hoverImage = product.images?.[1] || product.image2 ? getAbsoluteUrl(product.images?.[1] || product.image2) : null;

  // "New" for 30 days. The clock is read once, at the first render (not on every render).
  const [now] = useState(() => Date.now());
  const isNew = product.createdAt && now - new Date(product.createdAt).getTime() < 30 * 86400000;
  const href = getProductUrl(product);

  return (
    <div
      ref={cardRef}
      data-product-card
      className="group w-full"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Photo: 4:5 on bone, second photo on hover, quick add sliding up (desktop) */}
      <div className="relative w-full overflow-hidden bg-bone aspect-[4/5]">
        <Link href={href} onClick={handleSelect} className="absolute inset-0 block" aria-label={product.name}>
          <img
            data-card-photo
            data-photo-main="1"
            src={mainImage}
            alt={product.imageAlts?.[mainImage] || product.name || "Product"}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover pl-img-zoom"
            style={{ opacity: isHovered && hoverImage ? 0 : 1, transition: "opacity 0.7s cubic-bezier(0.22, 1, 0.36, 1), transform 1.2s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
          {hoverImage && (
            <img
              data-card-photo
              data-photo-main="0"
              src={hoverImage}
              alt={product.imageAlts?.[hoverImage] || product.name || "Product"}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
              style={{ opacity: isHovered ? 1 : 0, transition: "opacity 0.7s cubic-bezier(0.22, 1, 0.36, 1)" }}
            />
          )}
        </Link>

        <div className="pointer-events-none absolute left-3 top-3 z-10 flex gap-1.5">
          {soldOut ? <Tag tone="ink">Sold out</Tag> : summary.was ? <Tag>Sale</Tag> : isNew ? <Tag>New</Tag> : null}
        </div>

        {/* Desktop: quick add bar */}
        <button
          type="button"
          onClick={handleAddToBag}
          onPointerEnter={() => preloadFlyImage(product.transparentImage)}
          disabled={soldOut}
          className="absolute inset-x-3 bottom-3 z-20 hidden md:flex h-11 items-center justify-center gap-2 bg-paper/95 backdrop-blur text-ink font-[family-name:var(--font-ui)] text-[11px] font-medium uppercase tracking-[0.14em] translate-y-[calc(100%+12px)] group-hover:translate-y-0 focus-visible:translate-y-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:opacity-60"
        >
          {soldOut ? "Sold out" : needsOptions ? "Quick add · choose size" : "Quick add"}
        </button>

        {/* Phone: small add button */}
        {!soldOut && (
          <button
            type="button"
            onClick={handleAddToBag}
            onTouchStart={() => preloadFlyImage(product.transparentImage)}
            aria-label={`Add ${product.name} to bag`}
            className="md:hidden absolute right-2.5 bottom-2.5 z-20 flex h-9 w-9 items-center justify-center bg-paper/95 text-ink"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Name, price, rating */}
      <div className="pt-3.5 md:pt-4">
        <Link href={href} onClick={handleSelect} className="block">
          <h3 className="font-[family-name:var(--font-ui)] text-[13px] md:text-[14px] leading-snug text-ink line-clamp-2 md:min-h-[2.75em]">
            {product.name}
          </h3>
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <Price item={product} />
          <RatingLine rating={product.rating} count={product.reviewCount} />
        </div>
      </div>

      {isOptionsModalOpen && needsOptions && createPortal(
        <SizeSelectionModal
          product={product}
          isOpen={isOptionsModalOpen}
          onClose={closeOptions}
          onConfirm={(cartItem, e) => addAndFly(cartItem, e)}
        />,
        document.body
      )}
    </div>
  );
}
