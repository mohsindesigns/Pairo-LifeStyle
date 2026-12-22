"use client";

// Quick add from a product card: simple products go straight to the bag (the photo flies into the header bag icon,
// then the drawer opens); variable products open the size picker first; gifting products open their page.
// Shared by every product card so the cart behaviour is identical wherever a card is shown.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { getProductUrl } from "@/lib/routes";
import { isSoldOut } from "@/lib/stock";
import { flyToCart, isFlying } from "@/lib/flyToCart";

export function useQuickAdd(product, cardRef) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const { addToCart, setIsCartOpen } = useCart();
  const router = useRouter();

  const attributes = product.attributes || product.variants?.map((v) => ({ name: v.name, values: v.values })) || [];
  const needsOptions = product.productType === "variable" && attributes.length > 0;
  const soldOut = isSoldOut(product);

  // From the card: fly whichever card photo is showing (hover swaps to the second photo). From the size picker:
  // fly the picker's own photo. The cut-out is used only for the main photo.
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

  const quickAdd = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (soldOut) return;
    if (product.productType === "gifting") router.push(getProductUrl(product));
    else if (needsOptions) setOptionsOpen(true);
    else addAndFly(product, e);
  };

  return { quickAdd, addAndFly, needsOptions, soldOut, optionsOpen, closeOptions: () => setOptionsOpen(false) };
}
