"use client";

import { useCart, getCartItemKey } from "@/context/CartContext";
import { cartColorHex } from "@/lib/cartColor";
import { formatMoney } from "@/lib/money";
import { useShippingEstimate, shippingRowText, amountToFreeShipping } from "@/lib/useShippingEstimate";
import { useSiteData } from "@/context/SiteContext";
import Link from "next/link";
import { Plus, Minus, ArrowRight, Lock, Truck, RotateCcw } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { getProductUrl } from "@/lib/routes";
import { trackBeginCheckout, trackViewCart } from "@/lib/analytics";
import SitewideSaleNotice from "@/components/common/SitewideSaleNotice";
import BogoOffers from "@/components/common/BogoOffers";
import { useCartPricingDisplay, CartLinePrice } from "@/components/common/CartPricing";
import { useBagShippingRates, BagShipping } from "./CartShipping";
import { Tag } from "@/components/storefront/ui";

export default function CartPage() {
  const siteData = useSiteData();
  const shippingEstimate = useShippingEstimate();
  const { 
    cartItems, 
    updateQuantity, 
    removeFromCart, 
    cartSubtotal, 
    cartTotal,
    appliedPromo, 
    discountTotal, 
    applyPromoCode, 
    removePromoCode,
    isCartLoaded,
    selectedShipping,
    setSelectedShipping,
  } = useCart();
  const { lines: priceLines, rows: discountLines, tone: saleTone } = useCartPricingDisplay();
  const freeShipLeft = amountToFreeShipping(shippingEstimate, Math.max(0, (cartSubtotal || 0) - (discountTotal || 0)));
  // Shipping methods for the country the customer picks; checkout confirms with the full address.
  const preShipping = Math.max(0, (cartSubtotal || 0) - (discountTotal || 0));
  const shippingOff = siteData?.commerce?.shippingEnabled === false;
  const bagShipping = useBagShippingRates({ enabled: !shippingOff && preShipping > 0, subtotal: preShipping, items: cartItems, setSelectedShipping });
  const freeByPromo = appliedPromo?.freeShipping === true;
  const chosenRate = !shippingOff && preShipping > 0 && bagShipping.status === "ready"
    ? bagShipping.rates.find((r) => String(r.methodId) === String(selectedShipping?.methodId))
    : null;
  const bagShippingCost = chosenRate && !freeByPromo ? Number(chosenRate.cost) || 0 : 0;
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [applying, setApplying] = useState(false);
  const [promoError, setPromoError] = useState("");

  // GA4 Event: view_cart — fire once when the cart page loads with items.
  const viewCartFired = useRef(false);
  useEffect(() => {
    if (isCartLoaded && cartItems.length > 0 && !viewCartFired.current) {
      viewCartFired.current = true;
      trackViewCart(cartItems, cartSubtotal);
    }
  }, [isCartLoaded, cartItems, cartSubtotal]);

  const handleApplyPromo = async () => {
    if (!promoCodeInput) return;
    setApplying(true);
    setPromoError("");
    const res = await applyPromoCode(promoCodeInput);
    setApplying(false);
    if (res.success) {
      setPromoCodeInput("");
    } else {
      setPromoError(res.error);
    }
  };

  // Sale amounts in the revamp's one accent colour (brass), never the sale red.
  const tone = { ...saleTone, text: "var(--color-brass)" };
  const itemCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  if (!isCartLoaded) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="pl-container py-12 md:py-20" aria-busy="true">
          <div className="h-12 w-56 bg-bone animate-pulse mb-12" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
            <div className="lg:col-span-7 xl:col-span-8 space-y-8">
              {[1, 2].map((i) => (
                <div key={i} className="flex gap-5 border-b border-line pb-8">
                  <div className="w-24 md:w-28 aspect-[4/5] bg-bone animate-pulse shrink-0" />
                  <div className="flex-1 space-y-3 pt-1">
                    <div className="h-4 w-2/3 bg-bone animate-pulse" />
                    <div className="h-3 w-1/3 bg-bone animate-pulse" />
                    <div className="h-10 w-28 bg-bone animate-pulse mt-6" />
                  </div>
                </div>
              ))}
            </div>
            <div className="lg:col-span-5 xl:col-span-4 h-96 bg-bone animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="bg-paper min-h-[70vh] flex items-center">
        <div className="pl-container py-24 text-center flex flex-col items-center">
          <p className="pl-eyebrow mb-5">Your bag</p>
          <h1 className="pl-display-l text-ink max-w-xl">Your bag is empty.</h1>
          <p className="pl-body text-stone mt-5 max-w-md">
            Handmade leather jackets, cut to order and shipped free worldwide. Start with what&rsquo;s new.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-3">
            <Link href="/collections/new-arrival" className="pl-btn pl-btn-primary">
              Shop new in <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href="/shop" className="pl-btn pl-btn-secondary">Browse all</Link>
          </div>
        </div>
      </div>
    );
  }

  const optionText = (item) => {
    const parts = [];
    if (item.selectedSize && item.selectedSize !== "Standard") parts.push(`Size ${item.selectedSize}`);
    if (item.selectedColor && item.selectedColor !== "Standard") parts.push(item.selectedColor);
    return parts;
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <div className="pl-container pt-10 pb-20 md:pt-16 md:pb-28">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-8 mb-10 md:mb-14">
          <div>
            <p className="pl-eyebrow mb-3">{itemCount} {itemCount === 1 ? "item" : "items"}</p>
            <h1 className="pl-display-l">Your bag</h1>
          </div>
          <Link href="/shop" className="pl-link w-fit">Continue shopping</Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          {/* Lines */}
          <div className="lg:col-span-7 xl:col-span-8">
            <ul className="divide-y divide-line border-b border-line">
              {cartItems.map((item, idx) => {
                const uniqueKey = getCartItemKey(item);
                const options = optionText(item);
                const swatch = cartColorHex(item);
                return (
                  <li key={uniqueKey + idx} className="flex gap-4 sm:gap-6 py-7 first:pt-0">
                    <Link
                      href={getProductUrl(item)}
                      className="relative w-24 sm:w-28 md:w-32 aspect-[4/5] overflow-hidden bg-bone shrink-0 block group"
                      title={item.name}
                    >
                      <img src={item.image || "/placeholder.jpg"} alt={item.name} className="w-full h-full object-cover pl-img-zoom" />
                    </Link>

                    <div className="flex-1 min-w-0 flex flex-col">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <Link
                            href={getProductUrl(item)}
                            className="font-[family-name:var(--font-ui)] text-[15px] leading-snug text-ink hover:underline underline-offset-4 decoration-sand line-clamp-2"
                          >
                            {item.name}
                          </Link>
                          {options.length > 0 && (
                            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13px] text-stone">
                              {options.map((o, i) => (
                                <span key={o} className="inline-flex items-center gap-1.5">
                                  {i > 0 && <span aria-hidden="true" className="text-sand">/</span>}
                                  {o === item.selectedColor && swatch && (
                                    <span className="w-2.5 h-2.5 rounded-full border border-line" style={{ backgroundColor: swatch }} aria-hidden="true" />
                                  )}
                                  {o}
                                </span>
                              ))}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {item.giftOf && <Tag tone="ink">Free gift</Tag>}
                            {item.madeToMeasure?.enabled && <Tag tone="paper" className="border border-line">Made to measure</Tag>}
                            {item.corporateGifting?.enabled && (
                              <Tag tone="paper" className="border border-line">
                                Corporate gifting · {(item.corporateGifting.selections || []).length} items
                              </Tag>
                            )}
                          </div>
                        </div>
                        <CartLinePrice
                          item={item}
                          line={priceLines[idx]}
                          tone={tone}
                          align="right"
                          className="shrink-0"
                          amountClassName="font-[family-name:var(--font-ui)] text-[15px] font-medium text-ink"
                        />
                      </div>

                      <div className="mt-auto pt-5 flex items-center justify-between gap-4">
                        {item.giftOf ? (
                          <span className="text-[13px] text-stone">Qty {item.quantity}</span>
                        ) : (
                          <div className="inline-flex items-center h-10 border border-line">
                            <button
                              type="button"
                              onClick={() => updateQuantity(uniqueKey, -1)}
                              aria-label={`One less ${item.name}`}
                              className="w-10 h-full flex items-center justify-center text-stone hover:text-ink hover:bg-bone transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                            <span className="w-10 text-center text-[14px] tabular-nums" aria-label={`Quantity ${item.quantity}`}>{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(uniqueKey, 1)}
                              aria-label={`One more ${item.name}`}
                              className="w-10 h-full flex items-center justify-center text-stone hover:text-ink hover:bg-bone transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => removeFromCart(uniqueKey)}
                          className="text-[12px] uppercase tracking-[0.14em] text-stone hover:text-ink underline underline-offset-4 decoration-sand"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Trust row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-10">
              {[
                { icon: Lock, title: "Secure payment", desc: "Encrypted checkout, cards, Apple Pay and Google Pay" },
                { icon: Truck, title: "Free worldwide shipping", desc: "Tracked delivery to your door" },
                { icon: RotateCcw, title: "Easy returns", desc: "See our return and refund policy" },
              ].map((prop) => (
                <div key={prop.title} className="flex items-start gap-3">
                  <prop.icon className="w-[18px] h-[18px] text-ink shrink-0 mt-0.5" strokeWidth={1.5} aria-hidden="true" />
                  <div>
                    <p className="text-[13px] font-medium text-ink">{prop.title}</p>
                    <p className="text-[12px] text-stone leading-relaxed">{prop.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Summary */}
          <aside className="lg:col-span-5 xl:col-span-4 bg-bone p-6 md:p-8 lg:sticky lg:top-28 self-start" aria-labelledby="bag-summary-title">
            <h2 id="bag-summary-title" className="pl-display-s text-ink mb-6">Summary</h2>
            <div className="space-y-4 [&:empty]:hidden">
              <SitewideSaleNotice />
              <BogoOffers />
            </div>

            <dl className="space-y-3.5 text-[14px] mt-2">
              <div className="flex justify-between gap-4">
                <dt className="text-stone">Subtotal</dt>
                <dd className="text-ink tabular-nums">${formatMoney(cartSubtotal || 0)}</dd>
              </div>
              {discountLines.map((row) => (
                <div key={row.key} className="flex justify-between gap-4">
                  <dt className="text-brass">{row.label}</dt>
                  <dd className="text-brass tabular-nums whitespace-nowrap">{"−"}${formatMoney(row.amount)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4">
                <dt className="text-stone">Shipping</dt>
                <dd className="text-ink text-right">
                  {shippingOff || preShipping === 0 || bagShipping.status === "free"
                    ? "Free"
                    : chosenRate
                      ? (bagShippingCost === 0 ? "Free" : <span className="tabular-nums">${formatMoney(bagShippingCost)}</span>)
                      : shippingRowText(shippingEstimate, preShipping)}
                </dd>
              </div>
            </dl>
            {!shippingOff && preShipping > 0 && (
              <div className="mt-4">
                <BagShipping bag={bagShipping} selectedShipping={selectedShipping} setSelectedShipping={setSelectedShipping} freeByPromo={freeByPromo} />
              </div>
            )}
            {siteData?.commerce?.shippingEnabled !== false && freeShipLeft !== null && (
              <div className="mt-4">
                <p className="text-[12px] text-stone">Add ${formatMoney(freeShipLeft)} more for free shipping</p>
                <div className="mt-2 h-px w-full bg-line">
                  <div
                    className="h-px bg-ink transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, ((shippingEstimate.freeShippingOver - freeShipLeft) / shippingEstimate.freeShippingOver) * 100))}%` }}
                  />
                </div>
              </div>
            )}
            <div className="flex justify-between gap-4 text-[14px] mt-3.5">
              <span className="text-stone">Tax</span>
              <span className="text-stone">Calculated at checkout</span>
            </div>

            <div className="mt-6 pt-6 border-t border-sand flex justify-between items-baseline gap-4">
              <span className="text-[13px] uppercase tracking-[0.14em] text-ink">Estimated total</span>
              <span className="font-[family-name:var(--font-display)] text-[32px] leading-none text-ink tabular-nums">
                ${formatMoney(preShipping + bagShippingCost)}
              </span>
            </div>

            <Link
              href="/checkout"
              onClick={() => trackBeginCheckout(cartItems, cartTotal || cartSubtotal || 0)}
              className="pl-btn pl-btn-primary pl-btn-block mt-7"
            >
              Checkout <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>

            {/* Discount code */}
            <details className="mt-6 border-t border-sand pt-5 group" open={!!promoError}>
              <summary className="flex items-center justify-between cursor-pointer list-none text-[13px] text-ink">
                Add a discount code
                <Plus className="w-4 h-4 transition-transform group-open:rotate-45" strokeWidth={1.5} aria-hidden="true" />
              </summary>
              <div className="mt-4 flex">
                <label htmlFor="bag-discount-code" className="sr-only">Discount code</label>
                <input
                  id="bag-discount-code"
                  type="text"
                  placeholder="Discount code"
                  className="pl-input bg-paper uppercase tracking-wider text-[13px] border-r-0"
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === "Enter") handleApplyPromo(); }}
                />
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  disabled={!promoCodeInput || applying}
                  className="pl-btn pl-btn-secondary shrink-0 px-5"
                >
                  {applying ? "…" : "Apply"}
                </button>
              </div>
              {promoError && <p className="mt-2 text-[12px] text-[#9b2c2c]" role="alert">{promoError}</p>}
            </details>
            {appliedPromo && (discountTotal > 0 || appliedPromo.isAutomatic === false) && (
              <div className="mt-4 flex items-center justify-between gap-3 text-[12px]">
                <span className="text-ink">
                  {appliedPromo.appliedPromotions?.find((p) => p.isSitewide)
                    ? `${appliedPromo.appliedPromotions.find((p) => p.isSitewide).title} applied automatically`
                    : `${appliedPromo.code || appliedPromo.appliedPromotions?.[0]?.title || "Discount"} applied`}
                </span>
                {/* The site-wide sale has nothing to remove: removing it would only re-apply it. */}
                {!appliedPromo.appliedPromotions?.some((p) => p.isSitewide) && (
                  <button type="button" onClick={removePromoCode} className="text-stone hover:text-ink underline underline-offset-4 decoration-sand">Remove</button>
                )}
              </div>
            )}

            <p className="mt-6 text-[12px] text-stone leading-relaxed text-center">Taxes and final shipping are confirmed at checkout.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
