"use client";

import { motion, AnimatePresence } from "framer-motion";
import { cartColorHex } from "@/lib/cartColor";
import { fixedAmount } from "@/lib/displayPricing";
import { useMoney } from "@/lib/useStoreCurrency";
import { useShippingEstimate, shippingRowText, amountToFreeShipping } from "@/lib/useShippingEstimate";
import { X, Plus, Minus, ShoppingBag, ArrowRight, Trash2 } from "lucide-react";
import Image from "next/image";
import { useCart, getCartItemKey } from "@/context/CartContext";
import { useSiteData } from "@/context/SiteContext";
import Link from "next/link";
import { getProductUrl } from "@/lib/routes";
import { trackBeginCheckout } from "@/lib/analytics";
import SitewideSaleNotice from "@/components/common/SitewideSaleNotice";
import BogoOffers from "@/components/common/BogoOffers";
import { useCartPricingDisplay, CartLinePrice } from "@/components/common/CartPricing";

export default function CartDrawer() {
  const siteData = useSiteData();
  const { currency, price } = useMoney();
  const { isCartOpen, setIsCartOpen, cartItems, updateQuantity, removeFromCart, cartSubtotal, affiliateDiscount, affiliateDiscountAmount, appliedPromo, discountTotal } = useCart();
  // Each applied promotion as its own Discount line (the automatic sale by name), adding up to the server's total.
  const { lines: priceLines, rows: discountLines, tone: saleTone } = useCartPricingDisplay();
  const shippingEstimate = useShippingEstimate();
  const freeShipLeft = amountToFreeShipping(shippingEstimate, (cartSubtotal || 0) - (affiliateDiscountAmount || 0));

  const drawerVariants = {
    hidden: { x: "100%" },
    visible: {
      x: 0,
      transition: {
        type: "spring",
        damping: 30,
        stiffness: 300,
        staggerChildren: 0.05,
        delayChildren: 0.1
      }
    },
    exit: { x: "100%", transition: { type: "spring", damping: 30, stiffness: 300 } }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 10 }
  };

  return (
    <AnimatePresence>
      {isCartOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsCartOpen(false)}
            className="fixed inset-0 bg-black/20 backdrop-blur-[1px] z-[100]"
          />

          <motion.div
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={drawerVariants}
            className="fixed right-0 top-0 h-full w-full max-w-[380px] bg-white z-[101] shadow-2xl flex flex-col"
          >
            {/* Header - Compact */}
            <div className="px-6 py-6 flex items-center justify-between border-b border-black/[0.03]">
              <div className="space-y-0.5">
                <p className="text-base font-bold heading-font uppercase tracking-tight">Your Bag</p>
                <p className="text-[10px] text-black/50 font-bold uppercase tracking-widest">
                  {cartItems.reduce((acc, item) => acc + item.quantity, 0)} Items
                </p>
              </div>
              <button
                onClick={() => setIsCartOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 transition-all active:scale-90"
              >
                <X className="w-4 h-4 text-black/60" />
              </button>
            </div>


            {/* Cart Items - Tight Spacing */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 scrollbar-hide">
              {cartItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-4">
                  <ShoppingBag className="w-8 h-8 text-black/5" />
                  <p className="text-[11px] font-bold uppercase tracking-widest text-black/50">Your bag is empty</p>
                  <button
                    onClick={() => setIsCartOpen(false)}
                    className="text-[10px] font-bold uppercase tracking-[0.2em] underline underline-offset-4 hover:text-black/60"
                  >
                    Continue Shopping
                  </button>
                </div>
              ) : (
                cartItems.map((item, idx) => {
                  const uniqueKey = getCartItemKey(item);
                  const itemImage = item.image || (Array.isArray(item.images) && item.images[0]) || "/placeholder.jpg";
                  return (
                    <motion.div
                      layout
                      variants={itemVariants}
                      key={uniqueKey + idx}
                      className="flex gap-4 relative group py-2"
                    >
                      <Link
                        href={getProductUrl(item)}
                        onClick={() => setIsCartOpen(false)}
                        className="relative w-16 h-22 rounded-lg overflow-hidden bg-black/[0.02] shrink-0 border border-black/5 block hover:opacity-85 transition-opacity"
                        title={item.name}
                      >
                        <Image
                          src={itemImage}
                          alt={item.name}
                          fill
                          className="object-cover"
                          unoptimized={!itemImage.startsWith("http") && !itemImage.includes("cloudinary.com")}
                        />
                      </Link>

                      <div className="flex-1 flex flex-col justify-between py-0.5 min-w-0">
                        <div className="space-y-1">
                          <div className="flex justify-between items-start gap-2">
                            <Link
                              href={getProductUrl(item)}
                              onClick={() => setIsCartOpen(false)}
                              className="text-xs sm:text-sm font-bold heading-font uppercase tracking-tight truncate hover:underline hover:text-black/80 transition-all block"
                              title={item.name}
                            >
                              {item.name}
                            </Link>
                            <button
                              onClick={() => removeFromCart(uniqueKey)}
                              className="text-black/40 hover:text-red-500 transition-colors p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {/* Selected Options (Size & Color) */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] text-neutral-500 font-bold uppercase tracking-wider">
                            {item.selectedSize && item.selectedSize !== "Standard" && item.selectedSize !== "" && (
                              <span>Size: {item.selectedSize}</span>
                            )}
                            
                            {item.selectedSize && item.selectedSize !== "Standard" && item.selectedSize !== "" && item.selectedColor && item.selectedColor !== "Standard" && item.selectedColor !== "" && (
                              <span className="text-black/10">•</span>
                            )}

                            {item.giftOf && (
                              <span className="px-1.5 py-px bg-black text-white rounded-sm">Free gift</span>
                            )}
                            {item.selectedColor && item.selectedColor !== "Standard" && item.selectedColor !== "" && (
                              <div className="flex items-center gap-1">
                                <span>Color: {item.selectedColor}</span>
                                {cartColorHex(item) && <div className="w-2 h-2 rounded-full border border-black/10" style={{ backgroundColor: cartColorHex(item) }} />}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between mt-2">
                          {item.giftOf ? (
                            <span className="text-xs font-bold" aria-label={`Quantity ${item.quantity}`}>Qty {item.quantity}</span>
                          ) : (
                          <div className="flex items-center gap-3 bg-[#F9F9F9] border border-black/[0.05] rounded-md px-2 py-1">
                            <button
                              onClick={() => updateQuantity(uniqueKey, -1)}
                              className="text-black/40 hover:text-black transition-colors"
                            >
                              <Minus className="w-2 h-2" />
                            </button>
                            <span className="text-xs font-bold w-3 text-center">{item.quantity}</span>
                            <button
                              onClick={() => updateQuantity(uniqueKey, 1)}
                              className="text-black/40 hover:text-black transition-colors"
                            >
                              <Plus className="w-2 h-2" />
                            </button>
                          </div>
                          )}
                          <CartLinePrice item={item} line={priceLines[idx]} tone={saleTone} amountClassName="font-bold text-xs sm:text-sm heading-font tracking-tight" />
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            {/* Footer - Professional & Compact */}
            {cartItems.length > 0 && (
              <div className="p-6 space-y-4 bg-white border-t border-black/[0.03]">
                <SitewideSaleNotice compact />
                <BogoOffers compact />
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-black/50 uppercase tracking-widest font-bold text-[10px]">Subtotal</span>
                    <span className="text-lg font-bold heading-font tracking-tight">{price(cartSubtotal)}</span>
                  </div>
                  {discountLines.map((row) => (
                    <div key={row.key} className="flex justify-between items-center gap-3" style={row.isSitewide ? { color: saleTone.text } : undefined}>
                      <span className="uppercase tracking-widest font-bold text-[10px]">{row.label}</span>
                      <span className="text-[12px] font-bold font-mono whitespace-nowrap">{"\u2212"}{price(row.amount)}</span>
                    </div>
                  ))}
                  {affiliateDiscount?.type !== 'None' && affiliateDiscountAmount > 0 && (
                    <div className="flex justify-between items-center">
                      <span className="text-black uppercase tracking-widest font-bold text-[10px]">Referral Discount</span>
                      <span className="text-[12px] font-bold text-black font-mono">-{fixedAmount(affiliateDiscountAmount, currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    <span className="text-black/50 uppercase tracking-widest font-bold text-[10px]">Shipping</span>
                    <span className="text-[10px] font-bold text-black/75 uppercase tracking-widest">
                      {siteData?.commerce?.shippingEnabled === false ? "Free" : shippingRowText(shippingEstimate, cartSubtotal, currency)}
                    </span>
                  </div>
                  {siteData?.commerce?.shippingEnabled !== false && freeShipLeft !== null && (
                    <div className="pt-1">
                      <p className="text-[10px] font-semibold text-black/60 tracking-wide">
                        Add {price(freeShipLeft)} more for free shipping
                      </p>
                      <div className="mt-1 h-[3px] w-full rounded-full bg-black/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-black/70 rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, ((shippingEstimate.freeShippingOver - freeShipLeft) / shippingEstimate.freeShippingOver) * 100))}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Link
                    href="/checkout"
                    onClick={() => {
                      setIsCartOpen(false);
                      trackBeginCheckout(cartItems, cartSubtotal || 0);
                    }}
                    className="w-full bg-black text-white h-12 rounded-lg font-bold uppercase tracking-[0.2em] text-[11px] flex items-center justify-center gap-2 hover:bg-black/90 active:scale-[0.98] transition-all"
                  >
                    Checkout
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
