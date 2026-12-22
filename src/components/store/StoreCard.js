"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { getProductUrl } from "@/lib/routes";
import { formatMoney } from "@/lib/money";
import { trackSelectItem } from "@/lib/analytics";
import { preloadFlyImage } from "@/lib/flyToCart";
import { usePriceSummary } from "@/components/storefront/Price";
import { useQuickAdd } from "@/components/storefront/useQuickAdd";
import SizeSelectionModal from "@/components/product/SizeSelectionModal";
import { Stars } from "./parts";

export default function StoreCard({ product, listName = "Store preview", className = "" }) {
  const cardRef = useRef(null);
  const [hover, setHover] = useState(false);
  const { quickAdd, addAndFly, needsOptions, soldOut, optionsOpen, closeOptions } = useQuickAdd(product, cardRef);
  const price = usePriceSummary(product);
  const href = getProductUrl(product);
  const main = product.images?.[0] || product.image;
  const second = product.images?.[1];
  // Second line: the most specific category ("Shearling jackets"), not the broad "Men"/"Women".
  const cats = [product.primaryCategory, ...(product.categories || [])].map((c) => c?.name?.trim()).filter(Boolean);
  const sub = cats.find((n) => !/^(men|women|mens|womens|men's|women's|new.*|sale|all.*)$/i.test(n)) || cats[0] || "";
  const select = () => trackSelectItem(product, listName);

  return (
    <div ref={cardRef} className={`group ${className}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="relative aspect-[4/5] overflow-hidden rounded-[var(--st-r)] bg-[var(--st-card)]">
        <Link href={href} onClick={select} aria-label={product.name} className="absolute inset-0" data-cursor="View">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-card-photo data-photo-main="1" src={main} alt={product.imageAlts?.[main] || product.name} loading="lazy" decoding="async"
            className="st-zoom absolute inset-0 h-full w-full object-cover mix-blend-multiply"
            style={{ opacity: hover && second ? 0 : 1 }} />
          {second && (
            // eslint-disable-next-line @next/next/no-img-element
            <img data-card-photo data-photo-main="0" src={second} alt="" loading="lazy" decoding="async"
              className="st-zoom absolute inset-0 h-full w-full object-cover mix-blend-multiply"
              style={{ opacity: hover ? 1 : 0 }} />
          )}
        </Link>

        <div className="pointer-events-none absolute left-3 top-3 flex gap-1.5">
          {soldOut ? (
            <span className="rounded-full bg-[var(--st-ink)] px-2.5 py-1 text-[11px] font-medium text-white">Sold out</span>
          ) : price.was ? (
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--st-sale)]">−{price.percent}%</span>
          ) : null}
        </div>

        {!soldOut && (
          <button
            type="button"
            onClick={quickAdd}
            onPointerEnter={() => preloadFlyImage(product.transparentImage)}
            aria-label={`Quick add ${product.name}`}
            className="absolute bottom-3 right-3 flex h-10 items-center overflow-hidden rounded-full bg-white text-[13px] font-medium shadow-[0_2px_12px_rgba(0,0,0,0.08)] transition-[width,transform,opacity] duration-500 ease-[cubic-bezier(.22,1,.36,1)] w-10 md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:hover:w-[132px] focus-visible:opacity-100"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center"><Plus className="h-[18px] w-[18px]" /></span>
            <span className="whitespace-nowrap pr-4">{needsOptions ? "Choose size" : "Quick add"}</span>
          </button>
        )}
      </div>

      <Link href={href} onClick={select} className="mt-3 block">
        <h3 className="st-ui line-clamp-1 text-[14px] font-medium leading-snug md:text-[15px]">{product.name}</h3>
        {sub && <p className="mt-0.5 line-clamp-1 text-[13px] text-[var(--st-mute)]">{sub}</p>}
        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-[14px] md:text-[15px]">
          <span className="font-semibold">${formatMoney(price.final)}</span>
          {price.was && <span className="text-[13px] text-[var(--st-mute)] line-through">${formatMoney(price.was)}</span>}
        </div>
        {product.reviewCount >= 3 && (
          <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--st-mute)]">
            <Stars value={product.rating || 5} size={12} className="text-[var(--st-ink)]" />({product.reviewCount})
          </div>
        )}
      </Link>

      {optionsOpen && needsOptions && createPortal(
        <SizeSelectionModal product={product} isOpen={optionsOpen} onClose={closeOptions} onConfirm={(item, e) => addAndFly(item, e)} />,
        document.body
      )}
    </div>
  );
}
