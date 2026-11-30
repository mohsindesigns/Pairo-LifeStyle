"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { ShoppingBag, Eye, Star } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useCart } from "@/context/CartContext";
import { getProductUrl } from "@/lib/routes";
import { trackSelectItem } from "@/lib/analytics";
import { isSoldOut } from "@/lib/stock";
import { flyToCart, isFlying, preloadFlyImage } from "@/lib/flyToCart";
import SizeSelectionModal from "@/components/product/SizeSelectionModal";

export default function ProductCard({ product, listName = "Product List" }) {
  const [isHovered, setIsHovered] = useState(false);
  const [isOptionsModalOpen, setIsOptionsModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const cardRef = useRef(null);
  const { addToCart, setIsCartOpen } = useCart();
  const router = useRouter();

  // GA4 Event: select_item — the shopper clicked this product within a list.
  const handleSelect = () => trackSelectItem(product, listName);

  useEffect(() => {
    setMounted(true);
  }, []);

  const productAttributes =
    product.attributes || product.variants?.map((v) => ({ name: v.name, values: v.values })) || [];
  const needsOptions = product.productType === "variable" && productAttributes.length > 0;

  const soldOut = isSoldOut(product);

  const handleAddToBag = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (soldOut) return;
    if (product.productType === "gifting") {
      // Gifting products need the customer to pick items and upload logos — can't be quick-added.
      router.push(getProductUrl(product));
    } else if (needsOptions) {
      setIsOptionsModalOpen(true);
    } else {
      addAndFly(product, e);
    }
  };

  // Add without opening the drawer, fly the photo into the header cart icon, then open the drawer once it lands.
  // From the card: fly whichever card photo is showing (hover swaps to the second photo). From the size picker:
  // fly the picker's own photo (the one the shopper is looking at). The cut-out is used only for the main photo.
  const addAndFly = (item, e) => {
    const button = e?.currentTarget || null;
    if (isFlying(button)) return; // double click while the photo is still flying
    addToCart(item, false);
    let photoEl = button?.closest("[role=dialog], .fixed")?.querySelector("[data-modal-photo]") || null;
    let showingMain = !!photoEl;
    if (!photoEl) {
      const photos = [...(cardRef.current?.querySelectorAll("[data-card-photo]") || [])];
      photoEl = photos.find((p) => Number(getComputedStyle(p).opacity) > 0.5) || photos[0] || null;
      showingMain = photoEl?.getAttribute("data-photo-main") === "1";
    }
    flyToCart({
      button,
      photoEl,
      cutoutUrl: showingMain ? product.transparentImage || undefined : undefined,
      clickPoint: e && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : undefined,
    }).then(() => setIsCartOpen(true));
  };

  const getAbsoluteUrl = (url) => {
    if (!url) return "/placeholder.jpg";
    if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
      return url;
    }
    return url.startsWith("/") ? url : `/${url}`;
  };

  const mainImage = getAbsoluteUrl(product.images?.[0] || product.image);
  const hoverImage = product.images?.[1] || product.image2 ? getAbsoluteUrl(product.images?.[1] || product.image2) : null;

  return (
    <div
      ref={cardRef}
      data-product-card
      className="group cursor-pointer w-full"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Product Image Container — padding-bottom hack ensures consistent square ratio in all browsers */}
      <div className="relative w-full bg-[var(--secondary)] rounded-[16px] md:rounded-[24px] overflow-hidden border border-[var(--border)]" style={{ paddingBottom: '100%' }}>
        <Link href={getProductUrl(product)} onClick={handleSelect} className="absolute inset-0 block">

          {/* Main Image */}
          <img
            data-card-photo
            data-photo-main="1"
            src={mainImage}
            alt={product.imageAlts?.[mainImage] || product.name || "Product"}
            loading="eager"
            decoding="async"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: isHovered && hoverImage ? 0 : 1,
              transform: isHovered ? 'scale(1.05)' : 'scale(1)',
              transition: 'opacity 0.6s ease, transform 0.6s ease',
            }}
          />

          {/* Hover Image */}
          {hoverImage && (
            <img
              data-card-photo
              data-photo-main="0"
              src={hoverImage}
              alt={product.imageAlts?.[hoverImage] || product.name || "Product"}
              loading="lazy"
              decoding="async"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                opacity: isHovered ? 1 : 0,
                transform: isHovered ? 'scale(1)' : 'scale(1.05)',
                transition: 'opacity 0.6s ease, transform 0.6s ease',
              }}
            />
          )}
        </Link>

        {/* Hover Actions */}
        <div className="absolute bottom-2 md:bottom-3 left-2 md:left-3 right-2 md:right-3 flex gap-2 z-20 pointer-events-none group-hover:pointer-events-auto">
          <button
            onClick={handleAddToBag}
            onPointerEnter={() => preloadFlyImage(product.transparentImage)}
            onTouchStart={() => preloadFlyImage(product.transparentImage)}
            disabled={soldOut}
            className="group/btn relative flex-[2] bg-black text-white h-9 md:h-10 rounded-lg md:rounded-xl font-bold text-[9px] md:text-[11px] uppercase tracking-widest flex items-center justify-center gap-1.5 md:gap-2 shadow-xl translate-y-8 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300 ease-out active:scale-95 hover:bg-neutral-800 disabled:bg-neutral-400 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <ShoppingBag className="w-3 h-3 md:w-3.5 md:h-3.5" />
            {soldOut ? "Out of Stock" : needsOptions ? "Select Options" : "Add to Bag"}
          </button>

          <Link href={getProductUrl(product)} onClick={handleSelect} className="flex-1">
            <button className="group/view w-full bg-white/90 backdrop-blur-md text-black h-9 md:h-10 rounded-lg md:rounded-xl flex items-center justify-center shadow-xl translate-y-8 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300 delay-75 ease-out border border-black/5 active:scale-95 hover:bg-neutral-100">
              <Eye className="w-3.5 h-3.5 md:w-4 md:h-4" />
            </button>
          </Link>
        </div>
      </div>

      {/* Info Section */}
      <div className="mt-3 md:mt-4 space-y-1 md:space-y-2 px-1">
        <h3
          style={{ fontFamily: "var(--brand-font)" }}
          className="text-[11px] md:text-[13px] font-bold uppercase tracking-wider text-foreground/85 group-hover:text-foreground transition-colors line-clamp-2 leading-snug md:min-h-[2.6em]"
        >
          {product.name}
        </h3>

        <div className="flex items-center justify-between border-t border-border pt-2 md:pt-3">
          <div className="flex items-center gap-2 md:gap-3">
            <span className="text-sm md:text-xl font-bold text-foreground">${product.price}</span>
            {Number(product.compareAtPrice || product.oldPrice) > Number(product.price) && (
              <span className="text-[10px] md:text-sm font-medium text-foreground/45 line-through">
                ${product.compareAtPrice || product.oldPrice}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <Star className="w-2.5 h-2.5 fill-primary text-primary" />
            <span className="text-[9px] font-normal text-foreground/60">
              {(product.rating || 0).toFixed(1)} ({product.reviewCount || 0})
            </span>
          </div>
        </div>
      </div>

      {mounted && typeof document !== "undefined" && needsOptions && createPortal(
        <SizeSelectionModal
          product={product}
          isOpen={isOptionsModalOpen}
          onClose={() => setIsOptionsModalOpen(false)}
          onConfirm={(cartItem, e) => addAndFly(cartItem, e)}
        />,
        document.body
      )}
    </div>
  );
}
