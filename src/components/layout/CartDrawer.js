"use client";

import { motion, AnimatePresence } from "framer-motion";
import { cartColorHex } from "@/lib/cartColor";
import { formatMoney } from "@/lib/money";
import { useShippingEstimate, shippingRowText, amountToFreeShipping } from "@/lib/useShippingEstimate";
import { X, Plus, Minus, ShoppingBag, ArrowRight } from "lucide-react";
import Image from "next/image";
import { useCart, getCartItemKey } from "@/context/CartContext";
import { useSiteData } from "@/context/SiteContext";
import Link from "next/link";
import { getProductUrl } from "@/lib/routes";
import { trackBeginCheckout } from "@/lib/analytics";
import SitewideSaleNotice from "@/components/common/SitewideSaleNotice";
import BogoOffers from "@/components/common/BogoOffers";
import { useCartPricingDisplay, CartLinePrice } from "@/components/common/CartPricing";

// Cart drawer: paper panel, hairlines, 4:5 thumbnails. Presentation only — every
// cart value (lines, discounts, shipping, gifts, quantities) comes from the same
// hooks the cart page uses.
const UI = "font-[family-name:var(--font-ui)]";

export default function CartDrawer() {
  const siteData = useSiteData();
  const { isCartOpen, setIsCartOpen, cartItems, updateQuantity, removeFromCart, cartSubtotal, affiliateDiscount, affiliateDiscountAmount } = useCart();
  // Each applied promotion as its own Discount line (the automatic sale by name), adding up to the server's total.
  const { lines: priceLines, rows: discountLines, tone: saleTone } = useCartPricingDisplay();
  const shippingEstimate = useShippingEstimate();
  const freeShipLeft = amountToFreeShipping(shippingEstimate, (cartSubtotal || 0) - (affiliateDiscountAmount || 0));

  const itemCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const shippingFree = siteData?.commerce?.shippingEnabled === false;
  const shipProgress = !shippingFree && freeShipLeft !== null && shippingEstimate?.freeShippingOver
    ? Math.min(100, Math.max(0, ((shippingEstimate.freeShippingOver - freeShipLeft) / shippingEstimate.freeShippingOver) * 100))
    : null;
  const close = () => setIsCartOpen(false);

  return (
    <AnimatePresence>
      {isCartOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            onClick={close}
            className="fixed inset-0 z-[100] bg-ink/30"
            aria-hidden="true"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="fixed right-0 top-0 z-[101] flex h-[100dvh] w-full max-w-[440px] flex-col bg-paper text-ink"
            role="dialog"
            aria-modal="true"
            aria-label="Your bag"
          >
            {/* Header */}
            <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-line px-6">
              <p className="font-[family-name:var(--font-display)] text-[28px] leading-none">
                Your bag <span className={`${UI} align-middle text-[13px] text-stone`}>({itemCount})</span>
              </p>
              <button
                type="button"
                onClick={close}
                aria-label="Close bag"
                className="-mr-2 flex h-11 w-11 items-center justify-center transition-colors hover:text-saddle"
              >
                <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>

            {/* Free shipping: one quiet line */}
            {cartItems.length > 0 && shipProgress !== null && (
              <div className="shrink-0 border-b border-line px-6 py-3.5">
                <p className={`${UI} text-[12px] text-ink-soft`}>
                  {freeShipLeft > 0 ? <>Add ${formatMoney(freeShipLeft)} more for free shipping</> : "Your order ships free"}
                </p>
                <div className="mt-2 h-px w-full bg-line">
                  <div className="h-px bg-ink transition-all duration-500" style={{ width: `${shipProgress}%` }} />
                </div>
              </div>
            )}

            {/* Lines */}
            <div className="flex-1 overflow-y-auto px-6 scrollbar-hide">
              {cartItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
                  <ShoppingBag className="h-7 w-7 text-stone" strokeWidth={1.25} aria-hidden="true" />
                  <p className="pl-display-s">Your bag is empty</p>
                  <button type="button" onClick={close} className="pl-btn pl-btn-secondary">
                    Continue shopping
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {cartItems.map((item, idx) => {
                    const uniqueKey = getCartItemKey(item);
                    const itemImage = item.image || (Array.isArray(item.images) && item.images[0]) || "/placeholder.jpg";
                    const hasSize = item.selectedSize && item.selectedSize !== "Standard" && item.selectedSize !== "";
                    const hasColor = item.selectedColor && item.selectedColor !== "Standard" && item.selectedColor !== "";
                    const hex = hasColor ? cartColorHex(item) : null;
                    return (
                      <motion.li layout key={uniqueKey + idx} className="flex gap-4 py-5">
                        <Link
                          href={getProductUrl(item)}
                          onClick={close}
                          className="relative block aspect-[4/5] w-[84px] shrink-0 overflow-hidden bg-bone"
                          title={item.name}
                        >
                          <Image
                            src={itemImage}
                            alt={item.name}
                            fill
                            sizes="84px"
                            className="object-cover"
                            unoptimized={!itemImage.startsWith("http") && !itemImage.includes("cloudinary.com")}
                          />
                        </Link>

                        <div className="flex min-w-0 flex-1 flex-col">
                          <div className="flex items-start justify-between gap-3">
                            <Link
                              href={getProductUrl(item)}
                              onClick={close}
                              className={`${UI} line-clamp-2 text-[14px] leading-snug decoration-sand underline-offset-4 hover:underline`}
                              title={item.name}
                            >
                              {item.name}
                            </Link>
                            <CartLinePrice
                              item={item}
                              line={priceLines[idx]}
                              tone={saleTone}
                              amountClassName={`${UI} text-[14px] font-medium tabular-nums whitespace-nowrap`}
                            />
                          </div>

                          <div className={`${UI} mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-stone`}>
                            {hasSize && <span>Size {item.selectedSize}</span>}
                            {hasColor && (
                              <span className="inline-flex items-center gap-1.5">
                                {hex && <span className="h-2.5 w-2.5 rounded-full border border-line" style={{ backgroundColor: hex }} aria-hidden="true" />}
                                {item.selectedColor}
                              </span>
                            )}
                            {item.giftOf && <span className="text-brass">Free gift</span>}
                          </div>

                          <div className="mt-auto flex items-center justify-between pt-3">
                            {item.giftOf ? (
                              <span className={`${UI} text-[12px] text-stone`} aria-label={`Quantity ${item.quantity}`}>Qty {item.quantity}</span>
                            ) : (
                              <div className="flex h-9 items-center border border-line">
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(uniqueKey, -1)}
                                  aria-label={`Decrease quantity of ${item.name}`}
                                  className="flex h-full w-9 items-center justify-center text-ink-soft transition-colors hover:text-ink"
                                >
                                  <Minus className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                                </button>
                                <span className={`${UI} w-6 text-center text-[13px] tabular-nums`}>{item.quantity}</span>
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(uniqueKey, 1)}
                                  aria-label={`Increase quantity of ${item.name}`}
                                  className="flex h-full w-9 items-center justify-center text-ink-soft transition-colors hover:text-ink"
                                >
                                  <Plus className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => removeFromCart(uniqueKey)}
                              className={`${UI} text-[12px] text-stone underline decoration-line underline-offset-4 transition-colors hover:text-ink hover:decoration-ink`}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Summary */}
            {cartItems.length > 0 && (
              <div className="shrink-0 space-y-4 border-t border-line px-6 pb-6 pt-5">
                <SitewideSaleNotice compact />
                <BogoOffers compact />
                <dl className={`${UI} space-y-1.5 text-[13px]`}>
                  <div className="flex items-center justify-between">
                    <dt className="text-stone">Subtotal</dt>
                    <dd className="tabular-nums">${formatMoney(cartSubtotal)}</dd>
                  </div>
                  {discountLines.map((row) => (
                    <div key={row.key} className="flex items-center justify-between gap-3" style={row.isSitewide ? { color: saleTone.text } : undefined}>
                      <dt className={row.isSitewide ? "" : "text-stone"}>{row.label}</dt>
                      <dd className="whitespace-nowrap tabular-nums">{"−"}${formatMoney(row.amount)}</dd>
                    </div>
                  ))}
                  {affiliateDiscount?.type !== 'None' && affiliateDiscountAmount > 0 && (
                    <div className="flex items-center justify-between">
                      <dt className="text-stone">Referral discount</dt>
                      <dd className="tabular-nums">{"−"}${affiliateDiscountAmount.toFixed(2)}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-stone">Shipping</dt>
                    <dd>{shippingFree ? "Free" : shippingRowText(shippingEstimate, cartSubtotal)}</dd>
                  </div>
                </dl>

                <div className="grid gap-2 pt-1">
                  <Link
                    href="/checkout"
                    onClick={() => {
                      setIsCartOpen(false);
                      trackBeginCheckout(cartItems, cartSubtotal || 0);
                    }}
                    className="pl-btn pl-btn-primary pl-btn-block"
                  >
                    Checkout
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </Link>
                  <Link href="/cart" onClick={close} className="pl-btn pl-btn-secondary pl-btn-block">
                    View bag
                  </Link>
                </div>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
