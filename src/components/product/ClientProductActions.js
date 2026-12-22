"use client";

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Plus, Minus, Check, Ruler, Palette, ChevronRight } from "lucide-react";

import { useCart } from "@/context/CartContext";
import { useRouter } from "next/navigation";
import { trackViewItem } from "@/lib/analytics";
import { flyToCart, isFlying, preloadFlyImage } from "@/lib/flyToCart";
import SwatchBubble from "@/components/common/SwatchBubble";
import MadeToMeasureModal from "@/components/product/MadeToMeasureModal";
import { withSortedSizes } from "@/lib/sizeOrder";
import CustomizeProductModal from "@/components/product/CustomizeProductModal";
import SizeGuideModal from "@/components/product/SizeGuideModal";
import SelectOptionsPopup from "@/components/product/SelectOptionsPopup";
import CorporateGiftingActions from "@/components/product/CorporateGiftingActions";

import { recordOptionSelect } from "@/lib/siteAnalytics";
import { isOptionAvailable } from "@/lib/stock";

// Diagonal "crossed out" line drawn over a sold-out option (uses the button's text colour).
const STRIKE_STYLE = {
  backgroundImage: "linear-gradient(to top right, transparent calc(50% - 0.75px), currentColor calc(50% - 0.75px), currentColor calc(50% + 0.75px), transparent calc(50% + 0.75px))",
};

const noopSubscribe = () => () => {};

export default function ClientProductActions({ product, onVariantChange, unitPrice, onGiftingExtraChange }) {
  const [selectedOptions, setSelectedOptions] = useState({});
  const [quantity, setQuantity] = useState(1);
  // product.stock is already the stock of the selected variant (or the sum of variants), see ProductMainSection.
  const stockManaged = product.manageStock !== false;
  const soldOut = stockManaged && !(Number(product.stock) > 0);
  const maxQuantity = stockManaged ? Math.max(1, Number(product.stock) || 1) : 99;
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [m2mOpen, setM2mOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  // true once on the client (the sticky bar and modals are portals into document.body).
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  // Sticky mobile "Add to cart" bar: shown only while the real button is scrolled out of view.
  const ctaRef = useRef(null);
  const [ctaVisible, setCtaVisible] = useState(true);
  const [cookieBarOpen, setCookieBarOpen] = useState(false);
  useEffect(() => {
    const el = ctaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(([entry]) => setCtaVisible(entry.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, [soldOut, mounted]);
  useEffect(() => {
    // Keep the bar above the slim cookie notice until the shopper has answered it.
    const sync = () => {
      try { setCookieBarOpen(!localStorage.getItem("pairo_cookie_consent")); } catch { setCookieBarOpen(false); }
    };
    const t0 = setTimeout(sync, 0);
    const t = setTimeout(sync, 1700); // the notice appears 1.5s after load
    window.addEventListener("pairo-cookie-consent", sync);
    return () => { clearTimeout(t0); clearTimeout(t); window.removeEventListener("pairo-cookie-consent", sync); };
  }, []);
  const [missingAttrsModal, setMissingAttrsModal] = useState({ isOpen: false, missing: [] });
  const [highlightedAttrs, setHighlightedAttrs] = useState([]);
  const attrRefs = useRef({});
  const highlightTimeoutRef = useRef(null);

  useEffect(() => {
    return () => window.clearTimeout(highlightTimeoutRef.current);
  }, []);

  // GA4 Event: view_item — fire once per distinct product detail view.
  const lastViewedId = useRef(null);
  useEffect(() => {
    const pid = product?._id || product?.id;
    if (pid && lastViewedId.current !== pid) {
      lastViewedId.current = pid;
      trackViewItem(product);
    }
  }, [product]);
  // SizeGuideModal unlocks body scroll when it closes; keep it locked while the made-to-measure modal is still open
  // (this effect runs after the child modals' effects).
  useEffect(() => {
    if (m2mOpen && !sizeGuideOpen) document.body.style.overflow = "hidden";
  }, [m2mOpen, sizeGuideOpen]);
  const { addToCart, setIsCartOpen } = useCart();
  const router = useRouter();

  // Sold-out options (given what is already selected) are struck through but stay selectable, so the shopper can still
  // see the "Out of stock" state of that combination.
  const isUnavailable = (attrName, label) =>
    product.productType === "variable" && !isOptionAvailable(product, selectedOptions, attrName, label);

  const focusMissingAttributes = (missing) => {
    const firstNode = missing[0] && attrRefs.current[missing[0].name];
    if (firstNode) {
      firstNode.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setHighlightedAttrs(missing.map((a) => a.name));
    window.clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = window.setTimeout(() => setHighlightedAttrs([]), 1600);
  };

  const getResolvedSizeChart = () => {
    const source = product.sizeChartSource || (product.sizeGuide?.enabled ? "product_custom" : "category_default");
    
    if (source === "none") {
      return null;
    }
    
    if (source === "product_custom") {
      return {
        type: "product_custom",
        sizeGuide: product.sizeGuide
      };
    }
    
    if (source === "custom" && product.sizeChart) {
      return {
        type: "reusable",
        chart: product.sizeChart
      };
    }
    
    if (source === "category_default") {
      const primaryCat = product.primaryCategory;
      if (primaryCat && primaryCat.sizeChart) {
        return {
          type: "reusable",
          chart: primaryCat.sizeChart
        };
      }
      
      if (product.categories && product.categories.length > 0) {
        for (const cat of product.categories) {
          if (cat && cat.sizeChart) {
             return {
               type: "reusable",
               chart: cat.sizeChart
             };
          }
        }
      }
    }
    
    return null;
  };

  const resolvedSizeChart = getResolvedSizeChart();
  const hasSizeChart = resolvedSizeChart !== null;

  const attributes = withSortedSizes(
    product.attributes ||
    product.variants?.map((v) => ({
      name: v.name,
      type: v.name.toLowerCase().includes("color") ? "color" : "custom",
      values: v.values.map((val) => ({
        label: val.name || val,
        value: val.name || val,
        hex: val.hex || "",
        colorMode: val.colorMode || "single",
        hex2: val.hex2 || "",
        hex3: val.hex3 || "",
        hex4: val.hex4 || "",
        texture: val.texture || "",
        image: val.image || "",
        swatchType: val.swatchType || "color",
        variantImage: val.variantImage || "",
      })),
    })) ||
    []
  );

  const sizeAttribute = attributes.find(a => a.name.toLowerCase() === "size");
  const isCustomSizeSelected = sizeAttribute && selectedOptions[sizeAttribute.name]?.toLowerCase() === "custom";

  const handleCustomizeClick = () => {
    if (soldOut) return;
    const updatedOptions = { ...selectedOptions };
    for (const key of Object.keys(updatedOptions)) {
      if (key.toLowerCase().includes("size") || key.toLowerCase().includes("color")) {
        delete updatedOptions[key];
      }
    }
    setSelectedOptions(updatedOptions);
    setCustomizeOpen(true);
  };

  const handleM2mClick = () => {
    if (soldOut) return;
    // Made to measure replaces the Size attribute with custom measurements, but every OTHER attribute (e.g. Color) is
    // still required, exactly as for a normal add-to-cart. Checkout (create-payment-intent and order creation) rejects
    // a variable-product line that lacks one, so block here with the same "select options" prompt instead.
    // Same size test the server uses (name contains "size").
    const isSizeAttr = (attr) => attr.name.toLowerCase().includes("size");
    if (product.productType === "variable") {
      const missingAttrs = attributes.filter(attr => !isSizeAttr(attr) && !selectedOptions[attr.name]);
      if (missingAttrs.length > 0) {
        setMissingAttrsModal({ isOpen: true, missing: missingAttrs });
        return;
      }
    }
    const updatedOptions = { ...selectedOptions };
    for (const attr of attributes) {
      if (isSizeAttr(attr)) delete updatedOptions[attr.name];
    }
    setSelectedOptions(updatedOptions);
    setM2mOpen(true);
  };

  const handleOptionSelect = (attrName, option) => {
    const newOptions = { ...selectedOptions, [attrName]: option.label };
    recordOptionSelect(attrName, option.label, product);
    setSelectedOptions(newOptions);

    const attr = attributes.find((a) => a.name === attrName);
    const isColor =
      attr?.type === "color" || attrName.toLowerCase().includes("color");

    if (isColor && onVariantChange) {
      onVariantChange({ image: option.variantImage || "", isPartial: true });
    } else if (option.variantImage && onVariantChange) {
      onVariantChange({ image: option.variantImage, isPartial: true });
    }

    if (product.variantCombinations?.length) {
      const attrOrder = product.attributes?.map(a => newOptions[a.name]).filter(Boolean) || [];
      const selectedStr = attrOrder.join(" / ");
      const match = product.variantCombinations.find(
        (v) => v.title === selectedStr || Object.values(newOptions).join(" / ") === v.title
      );
      if (match && onVariantChange) onVariantChange(match);
    }
  };

  // Returns the fly-to-cart animation's promise (resolves when the photo lands), or null when nothing was added.
  // The drawer opens after the photo lands, so it never covers the cart icon the photo is flying to.
  const handleAddToCart = (openDrawer = true, evt = null) => {
    const button = evt?.currentTarget || null;
    if (soldOut) return null;
    if (isFlying(button)) return null; // double click while the photo is still flying
    if (product.productType === "variable") {
      const missingAttrs = attributes.filter(attr => !selectedOptions[attr.name]);
      if (missingAttrs.length > 0) {
        setMissingAttrsModal({ isOpen: true, missing: missingAttrs });
        return null;
      }
    }

    let price = product.price;
    let compareAtPrice = product.compareAtPrice;
    let image = product.images?.[0] || product.image;
    let sku = product.sku;

    if (product.variantCombinations?.length && Object.keys(selectedOptions).length > 0) {
      const attrOrder = product.attributes?.map(a => selectedOptions[a.name]).filter(Boolean) || [];
      const selectedStr = attrOrder.join(" / ");
      const match = product.variantCombinations.find(
        (v) => v.title === selectedStr || Object.values(selectedOptions).join(" / ") === v.title
      );
      if (match) {
        if (match.price !== undefined && match.price !== null) price = match.price;
        if (match.compareAtPrice !== undefined && match.compareAtPrice !== null) compareAtPrice = match.compareAtPrice;
        if (match.image) image = match.image;
        if (match.sku) sku = match.sku;
      }
    }

    for (let i = 0; i < quantity; i++) {
      addToCart({
        ...product,
        price,
        compareAtPrice,
        image,
        sku,
        selectedOptions
      }, false);
    }
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 1800);

    // Cut-out only while the gallery shows the main photo (a variant or other gallery photo flies as itself).
    const photoEl = typeof document !== "undefined" ? document.querySelector("[data-product-photo]") : null;
    const showingMain = photoEl?.getAttribute("data-photo-main") === "1";
    const flight = flyToCart({
      button,
      photoEl,
      imageUrl: photoEl ? undefined : image,
      cutoutUrl: showingMain ? product.transparentImage || undefined : undefined,
      clickPoint: evt && (evt.clientX || evt.clientY) ? { x: evt.clientX, y: evt.clientY } : undefined,
    });
    if (openDrawer) flight.then(() => setIsCartOpen(true));
    return flight;
  };

  // Warm the cut-out on hover / touch of an add button so it is decoded before the click.
  const warmFlyImage = () => preloadFlyImage(product.transparentImage);

  const handleSecureCheckout = async (evt) => {
    if (product.productType === "variable") {
      const missingAttrs = attributes.filter(attr => !selectedOptions[attr.name]);
      if (missingAttrs.length > 0) {
        setMissingAttrsModal({ isOpen: true, missing: missingAttrs });
        return;
      }
    }
    router.prefetch?.("/checkout");
    const flight = handleAddToCart(false, evt);
    if (!flight) return;
    // Let the photo land (at most 1.2s) while checkout prefetches, then go.
    await Promise.race([flight, new Promise((r) => setTimeout(r, 1200))]);
    router.push("/checkout");
  };

  // Total shown inside the Add to cart button (unit price x quantity)
  const actionTotal = Number.isFinite(Number(unitPrice))
    ? (Number(unitPrice) * quantity).toFixed(2)
    : null;

  const handleCloseMissingAttrsModal = () => {
    setMissingAttrsModal((prev) => ({ ...prev, isOpen: false }));
  };

  const handleJumpToMissingAttrs = () => {
    const missing = missingAttrsModal.missing;
    setMissingAttrsModal({ isOpen: false, missing: [] });
    focusMissingAttributes(missing);
  };

  // Gifting products get their own item-picker UI — never the variant picker or the jacket-only
  // "Made to measure" / "Customize" buttons below. Keyed on the product type as well as the
  // derived flag so a gifting product can't fall through to the jacket UI.
  if (product.productType === "gifting" || product.corporateGifting?.enabled) {
    return <CorporateGiftingActions product={product} unitPrice={unitPrice} onExtraChange={onGiftingExtraChange} />;
  }

  return (
    <>
      <div className="space-y-6">
        {product.productType === "variable" && attributes.map((attr) => {
          const isColor =
            attr.type === "color" || attr.name.toLowerCase().includes("color");
          const isSize = attr.name.toLowerCase() === "size";

          const isHighlighted = highlightedAttrs.includes(attr.name);

          return (
            <div
              key={attr.name}
              ref={(el) => { attrRefs.current[attr.name] = el; }}
              className={`-m-2 p-2 transition-shadow duration-700 ${
                isHighlighted ? "shadow-[0_0_0_1px_var(--color-brass,#8e6235)] animate-attr-shake" : "shadow-[0_0_0_0px_transparent]"
              }`}
            >
              <div className="flex items-baseline justify-between gap-4 mb-3">
                <p className="text-[12px] uppercase tracking-[0.14em] font-medium">
                  <span className={`transition-colors duration-700 ${isHighlighted ? "text-brass" : "text-stone"}`}>{attr.name}</span>
                  {selectedOptions[attr.name] ? (
                    <span className="ml-2 normal-case tracking-normal text-[14px] text-ink">{selectedOptions[attr.name]}</span>
                  ) : isHighlighted ? (
                    <span className="ml-2 normal-case tracking-normal text-[13px] text-brass">Please choose</span>
                  ) : null}
                </p>
                {isSize && hasSizeChart && (
                  <button
                    type="button"
                    onClick={() => setSizeGuideOpen(true)}
                    className="pl-link text-[13px] inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Ruler className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" /> Size guide
                  </button>
                )}
              </div>

              {isSize ? (
                // One row; on phones it scrolls sideways instead of wrapping 3XL / 4XL onto a second line.
                <div className="-mx-5 px-5 md:mx-0 md:px-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div className="flex gap-2 w-max md:w-auto md:flex-wrap">
                    {(attr.values || []).map((option) => {
                      const isSelected = selectedOptions[attr.name] === option.label;
                      const unavailable = isUnavailable(attr.name, option.label);
                      return (
                        <button
                          key={option.label}
                          type="button"
                          onClick={() => handleOptionSelect(attr.name, option)}
                          aria-pressed={isSelected}
                          aria-disabled={unavailable || undefined}
                          aria-label={unavailable ? `${option.label} - Out of stock` : undefined}
                          title={unavailable ? `${option.label} - Out of stock` : undefined}
                          className={`relative shrink-0 h-12 min-w-[56px] px-3 border text-[13px] font-medium uppercase tracking-[0.04em] transition-colors duration-200 ${isSelected
                            ? "bg-ink text-paper border-ink"
                            : "bg-transparent text-ink border-line hover:border-ink"
                            } ${unavailable ? "text-stone/70" : ""}`}
                        >
                          {option.label}
                          {unavailable && <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-50" style={STRIKE_STYLE} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {(attr.values || []).map((option) => {
                    const isSelected = selectedOptions[attr.name] === option.label;
                    const unavailable = isUnavailable(attr.name, option.label);
                    const unavailableProps = unavailable
                      ? { "aria-disabled": true, "aria-label": `${option.label} - Out of stock`, title: `${option.label} - Out of stock` }
                      : {};

                    if (isColor) {
                      return (
                        <button
                          key={option.label}
                          type="button"
                          onClick={() => handleOptionSelect(attr.name, option)}
                          title={option.label}
                          aria-label={option.label}
                          aria-pressed={isSelected}
                          {...unavailableProps}
                          className={`relative w-9 h-9 rounded-full transition-shadow duration-200 ${isSelected
                            ? "ring-1 ring-ink ring-offset-[3px] ring-offset-paper"
                            : "ring-1 ring-line hover:ring-stone ring-offset-[3px] ring-offset-paper"
                            } ${unavailable ? "opacity-50" : ""}`}
                          style={{
                            backgroundColor: option.hex || "#ddd",
                            backgroundImage: option.image
                              ? `url(${option.image})`
                              : "none",
                            backgroundSize: "cover",
                          }}
                        >
                          {unavailable && <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full" style={STRIKE_STYLE} />}
                        </button>
                      );
                    }

                    return (
                      <button
                        key={option.label}
                        type="button"
                        onClick={() => handleOptionSelect(attr.name, option)}
                        aria-pressed={isSelected}
                        {...unavailableProps}
                        className={`relative h-11 min-w-[48px] px-4 border text-[13px] font-medium transition-colors duration-200 ${isSelected
                          ? "bg-ink text-paper border-ink"
                          : "bg-transparent text-ink border-line hover:border-ink"
                          } ${unavailable ? "text-stone/70" : ""}`}
                      >
                        {option.label}
                        {unavailable && <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-50" style={STRIKE_STYLE} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        <div className="space-y-3">
          {soldOut ? (
            <div role="status" className="w-full h-[52px] bg-bone text-stone text-[13px] uppercase tracking-[0.14em] font-medium flex items-center justify-center">
              Sold out
            </div>
          ) : (
            <div className="flex gap-2">
              <div className="flex items-center h-[52px] border border-line shrink-0" role="group" aria-label="Quantity">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="h-full w-10 flex items-center justify-center text-ink hover:text-stone transition-colors"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <span className="w-6 text-center text-[14px] text-ink tabular-nums select-none" aria-live="polite">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                  className="h-full w-10 flex items-center justify-center text-ink hover:text-stone transition-colors"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
              <button
                ref={ctaRef}
                type="button"
                onClick={(e) => handleAddToCart(true, e)}
                onPointerEnter={warmFlyImage}
                onTouchStart={warmFlyImage}
                className="pl-btn pl-btn-primary flex-1 h-[52px]"
              >
                {addedFeedback ? (
                  <>
                    <Check className="w-4 h-4" strokeWidth={2} aria-hidden="true" /> Added to bag
                  </>
                ) : (
                  <>
                    Add to bag{actionTotal !== null ? <span className="opacity-70 font-normal">&nbsp;·&nbsp;${actionTotal}</span> : null}
                  </>
                )}
              </button>
            </div>
          )}

          {!soldOut && (
            <button
              type="button"
              onClick={handleSecureCheckout}
              onPointerEnter={warmFlyImage}
              onTouchStart={warmFlyImage}
              className="pl-btn pl-btn-secondary pl-btn-block h-[52px]"
            >
              Buy now
            </button>
          )}
        </div>

        {!soldOut && (
          <div className="border-t border-line">
            <button
              type="button"
              onClick={handleM2mClick}
              className="group w-full flex items-center gap-4 py-4 border-b border-line text-left"
            >
              <Ruler className="w-5 h-5 text-stone shrink-0" strokeWidth={1.25} aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] text-ink">Made to measure <span className="text-stone">· +$25</span></span>
                <span className="block text-[13px] text-stone">Send your measurements and we cut the piece to them.</span>
              </span>
              <ChevronRight className="w-4 h-4 text-stone shrink-0 transition-transform duration-300 group-hover:translate-x-0.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleCustomizeClick}
              className="group w-full flex items-center gap-4 py-4 border-b border-line text-left"
            >
              <Palette className="w-5 h-5 text-stone shrink-0" strokeWidth={1.25} aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-[14px] text-ink">Customize</span>
                <span className="block text-[13px] text-stone">Request a different leather, lining, hardware or artwork.</span>
              </span>
              <ChevronRight className="w-4 h-4 text-stone shrink-0 transition-transform duration-300 group-hover:translate-x-0.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {mounted && typeof document !== "undefined" && !soldOut && !ctaVisible && createPortal(
        <div
          className="md:hidden fixed inset-x-0 z-[60] bg-paper border-t border-line px-5 py-3 flex items-center gap-4"
          style={{ bottom: cookieBarOpen ? 52 : 0 }}
        >
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-stone truncate">{product.name || product.title}</p>
            <p className="text-[15px] text-ink leading-tight tabular-nums">{actionTotal !== null ? `$${actionTotal}` : ""}</p>
          </div>
          <button
            type="button"
            onClick={(e) => handleAddToCart(true, e)}
            onTouchStart={warmFlyImage}
            className="pl-btn pl-btn-primary h-11 px-6"
          >
            {addedFeedback ? "Added" : "Add to bag"}
          </button>
        </div>,
        document.body
      )}

      {mounted && typeof document !== "undefined" && createPortal(
        <>
          <MadeToMeasureModal
            product={product}
            selectedOptions={selectedOptions}
            onHowToMeasure={hasSizeChart ? () => setSizeGuideOpen(true) : undefined}
            isOpen={m2mOpen}
            onClose={() => setM2mOpen(false)}
            onAddToCart={(cartItem) => {
              // Same as Add to cart: fly the product photo into the cart icon first, then open the drawer.
              addToCart(cartItem, false);
              const photoEl = document.querySelector("[data-product-photo]");
              flyToCart({
                photoEl,
                cutoutUrl: photoEl?.getAttribute("data-photo-main") === "1" ? product.transparentImage || undefined : undefined,
              }).then(() => setIsCartOpen(true));
            }}
          />
          <CustomizeProductModal
            product={product}
            isOpen={customizeOpen}
            onClose={() => setCustomizeOpen(false)}
          />
          <SizeGuideModal
            isOpen={sizeGuideOpen}
            onClose={() => setSizeGuideOpen(false)}
            resolvedSizeChart={resolvedSizeChart}
          />
          <SelectOptionsPopup
            product={product}
            missing={missingAttrsModal.missing}
            isOpen={missingAttrsModal.isOpen}
            onClose={handleCloseMissingAttrsModal}
            onSelectOptions={handleJumpToMissingAttrs}
          />
        </>,
        document.body
      )}

      <style jsx global>{`
        @keyframes attrShake {
          10%, 90% { transform: translateX(-1px); }
          20%, 80% { transform: translateX(2px); }
          30%, 50%, 70% { transform: translateX(-3px); }
          40%, 60% { transform: translateX(3px); }
        }
        .animate-attr-shake { animation: attrShake 0.5s cubic-bezier(.36,.07,.19,.97) both; }
      `}</style>
    </>
  );
}