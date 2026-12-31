"use client";

import { useState, useEffect, useMemo } from "react";
import { useDisplayPricing, useSaleTone } from "@/lib/useStorePricing";
import { round2, fixedAmount, typedAmount } from "@/lib/displayPricing";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { useCart } from "@/context/CartContext";
import { sanitizeRichHtml } from "@/lib/sanitize";
import ProductGallery from "./ProductGallery";
import ClientProductActions from "./ClientProductActions";
import { useShippingEstimate, shippingNoteText } from "@/lib/useShippingEstimate";
import {
  ShieldCheck,
  Truck,
  Zap,
  Package,
  Globe,
  Star,
  Layers,
  Heart,
  Anchor,
  Award,
  RefreshCw,
  Info,
  HelpCircle,
  MessageSquare,
  Clock,
  Tag
} from "lucide-react";

const ICON_MAP = {
  Shield: ShieldCheck,
  Truck: Truck,
  Zap: Zap,
  Package: Package,
  Globe: Globe,
  Star: Star,
  Layers: Layers,
  Heart: Heart,
  Anchor: Anchor,
  Award: Award,
  Refresh: RefreshCw
};

function getDeliveryRange() {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() + 15);
  const end = new Date(now);
  end.setDate(end.getDate() + 20);

  const fmt = (d) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const startStr = fmt(start);
  const endStr = fmt(end);

  // Show year only if end date is in a different year than today
  const yearSuffix =
    end.getFullYear() !== now.getFullYear()
      ? ` ${end.getFullYear()}`
      : "";

  return `${startStr} – ${endStr}${yearSuffix}`;
}

export default function ProductMainSection({ product, topReview = null }) {
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [selectedVariantImage, setSelectedVariantImage] = useState("");
  const [deliveryRange, setDeliveryRange] = useState("");
  const currency = useStoreCurrency();
  const shippingNote = shippingNoteText(useShippingEstimate(), currency);

  useEffect(() => {
    setDeliveryRange(getDeliveryRange());
  }, []);

  const handleVariantChange = (variant) => {
    if (variant.isPartial) {
      // Always set — empty string resets gallery to product default
      setSelectedVariantImage(variant.image ?? "");
      return;
    }
    setSelectedVariant(variant);
    if (variant.image) setSelectedVariantImage(variant.image);
  };

  // Gifting: the chosen items' price increases are folded into the one main price.
  const [giftingExtra, setGiftingExtra] = useState(0);
  const displayPrice = Number(selectedVariant?.price || product.price) + giftingExtra;
  const baseCompareAt = selectedVariant ? (selectedVariant.compareAtPrice !== undefined && selectedVariant.compareAtPrice !== null ? selectedVariant.compareAtPrice : null) : product.compareAtPrice;
  const displayCompareAtPrice = baseCompareAt ? Number(baseCompareAt) + giftingExtra : baseCompareAt;
  const displaySku = selectedVariant?.sku || product.sku;
  let displayStock = product.stock;
  if (selectedVariant?.stock !== undefined) {
    displayStock = selectedVariant.stock;
  } else if (product.productType === 'variable' && product.variantCombinations?.length) {
    displayStock = product.variantCombinations.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  }

  // What checkout will charge for one unit: the sale price, minus any automatic sale that is certain to apply
  // (src/lib/displayPricing.js, the same helper every product card, the cart and the checkout use).
  const pricingItem = useMemo(
    () => ({ _id: product._id, id: product.id, categories: product.categories, collections: product.collections, price: displayPrice, compareAtPrice: displayCompareAtPrice }),
    [product._id, product.id, product.categories, product.collections, displayPrice, displayCompareAtPrice]
  );
  const pricing = useDisplayPricing(pricingItem);
  const saleTone = useSaleTone();

  // Affiliate referral customer discount: checkout takes it on the sale price, on top of any automatic sale.
  const { affiliateDiscount } = useCart();
  const hasAffiliateDiscount = affiliateDiscount && affiliateDiscount.type !== 'None' && affiliateDiscount.value > 0;
  const affiliateAmount = (() => {
    if (!hasAffiliateDiscount) return 0;
    if (affiliateDiscount.type === 'Percentage') return round2((displayPrice * affiliateDiscount.value) / 100);
    if (affiliateDiscount.type === 'Fixed') return Number(affiliateDiscount.value) || 0;
    return 0;
  })();
  const affiliateSavingsLabel = hasAffiliateDiscount
    ? affiliateDiscount.type === 'Percentage'
      ? `${affiliateDiscount.value}% Referral Discount`
      : `${typedAmount(affiliateDiscount.value, currency)} Referral Discount`
    : null;

  const unitPrice = round2(Math.max(0, pricing.final - affiliateAmount));
  const struck = [
    ...(pricing.regular !== null ? [pricing.regular] : []),
    ...(pricing.promoApplied || affiliateAmount > 0 ? [pricing.sale] : []),
  ];
  const hasSale = pricing.onSale || pricing.promoApplied;
  const salePercent = pricing.percentOff;

  const rating = Number(product.rating) || 0;
  const reviewCount = Number(product.reviewCount) || 0;

  // Urgency only when real stock is low (never fabricated)
  const lowStockLimit = Math.max(Number(product.lowStockThreshold) || 0, 10);
  const showLowStock =
    product.manageStock !== false && displayStock > 0 && displayStock <= lowStockLimit;

  const badgeLabel = product.isFeatured ? "Best Seller" : hasSale ? "On Sale" : null;

  return (
    <div className="">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-12 items-start">
        {/* LEFT SIDE: STICKY GALLERY */}
        <div className="lg:sticky lg:top-28 self-start w-full min-w-0">
          <ProductGallery
            images={product.images && product.images.length > 0 ? product.images : (product.image ? [product.image] : [])}
            variantImage={selectedVariantImage}
            productName={product.name}
            imageAlts={product.imageAlts}
          />
        </div>
        {/* RIGHT SIDE: PRODUCT INFO */}
        <div className="space-y-4 min-w-0 lg:pt-1.5">
          {badgeLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500 text-white text-[12px] md:text-[13px] font-bold uppercase tracking-wide px-4 py-1.5">
              {badgeLabel}
            </span>
          )}

          <h1 className="text-[26px] md:text-[38px] font-extrabold heading-font tracking-tight leading-[1.1] text-primary">
            {product.name}
          </h1>

          <div>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("switch-product-tab", { detail: "Rating & Reviews" }));
                  const el = document.getElementById("product-tabs-section");
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                  }
                }
              }}
              className="flex flex-col items-start gap-1 text-left cursor-pointer group"
              title="Click to view ratings & reviews"
            >
              {reviewCount > 0 && (
                <span className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={`w-5 h-5 ${n <= Math.round(rating) ? "fill-amber-400 text-amber-400" : "fill-transparent text-black/20"}`}
                  />
                ))}
              </span>
              )}
              <span className="text-[14px] md:text-[15px] text-primary/70 group-hover:text-primary group-hover:underline underline-offset-2">
                {reviewCount > 0 ? `${rating.toFixed(1)} (${reviewCount} ${reviewCount === 1 ? "review" : "reviews"})` : "Be the first to review"}
              </span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center flex-wrap gap-x-3 gap-y-2">
              <span
                className={`text-[34px] md:text-[42px] font-extrabold tracking-tight leading-none ${pricing.promoApplied ? "" : "text-primary"}`}
                style={pricing.promoApplied ? { color: saleTone.text } : undefined}
              >
                {fixedAmount(unitPrice, currency)}
              </span>
              {struck.map((v, i) => (
                <span key={i} className="text-lg md:text-xl font-medium text-primary/40 line-through">
                  <span className="sr-only">{i === 0 && pricing.regular !== null ? "Regular price " : "Sale price "}</span>{fixedAmount(v, currency)}
                </span>
              ))}
              {pricing.promoApplied && pricing.discountLabel ? (
                <span
                  className="text-[12px] md:text-[13px] font-bold uppercase tracking-wide px-3 py-1 rounded-md select-none"
                  style={{ background: saleTone.pillBg, color: saleTone.pillText }}
                >
                  {pricing.discountLabel}
                </span>
              ) : (
                pricing.onSale && !hasAffiliateDiscount && (
                  <span className="text-[13px] md:text-[14px] font-bold uppercase text-white bg-red-600 px-3 py-1 rounded-md select-none">
                    {salePercent}% off
                  </span>
                )
              )}
              {hasAffiliateDiscount && affiliateAmount > 0 && (
                <span className="text-[12px] md:text-[13px] font-bold uppercase tracking-wide text-white bg-red-600 px-3 py-1 rounded-md select-none">
                  {affiliateSavingsLabel}
                </span>
              )}
            </div>
            {pricing.promoApplied && pricing.regular !== null && (
              <p className="text-[13px] md:text-[14px] font-semibold" style={{ color: saleTone.text }}>
                You save {fixedAmount(pricing.regular - unitPrice, currency)} ({Math.round(((pricing.regular - unitPrice) / pricing.regular) * 100)}%) on the regular price
              </p>
            )}
            {[...pricing.notes, ...pricing.badges].map((note) => (
              <p key={note} className="flex items-center gap-2 text-[13px] md:text-[14px] font-semibold" style={{ color: saleTone.text }}>
                <Tag className="w-4 h-4 shrink-0" aria-hidden="true" />
                {note}
              </p>
            ))}
            {pricing.fineprint.length > 0 && (
              <p className="text-[12px] text-primary/55">{pricing.fineprint.join(" · ")}. Applied automatically at checkout.</p>
            )}
          </div>

          {showLowStock && (
            <p className="flex items-center gap-2 text-[14px] md:text-[15px] font-semibold text-red-600">
              <Clock className="w-4 h-4 shrink-0" />
              Limited stock left: only {displayStock} left
            </p>
          )}

          {deliveryRange && (
            <div className="flex items-center gap-3 md:gap-4 rounded-xl border-2 border-emerald-600/30 bg-emerald-50 px-4 py-3 md:px-5 md:py-3.5 shadow-sm">
              <span className="flex items-center justify-center w-10 h-10 md:w-11 md:h-11 rounded-full bg-emerald-600 text-white shrink-0 shadow-md">
                <Truck className="w-5 h-5 md:w-6 md:h-6" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] md:text-[12px] font-bold uppercase tracking-wider text-emerald-700">
                  Estimated Delivery
                </p>
                <p className="text-[16px] md:text-[18px] font-semibold text-primary leading-tight">
                  Delivered between{" "}
                  <span className="font-extrabold text-emerald-700 whitespace-nowrap">{deliveryRange}</span>
                </p>
              </div>
            </div>
          )}

          {shippingNote && (
            <p className="-mt-2 flex items-center gap-2 text-[13px] md:text-[14px] font-medium text-neutral-600">
              <Truck className="w-4 h-4 shrink-0" />
              {shippingNote}
            </p>
          )}

          {/* Variant Selector + Stock + ATC */}
          <ClientProductActions
            product={{ ...product, stock: displayStock }}
            onVariantChange={handleVariantChange}
            unitPrice={unitPrice}
            onGiftingExtraChange={setGiftingExtra}
          />

          {/* Trust strip - CMS Driven */}
          {product.stats && product.stats.length > 0 && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
              {product.stats.map((stat, i) => {
                const Icon = ICON_MAP[stat.icon] || Info;
                return (
                  <div key={i} className="flex items-center gap-1.5 text-[13px] text-primary">
                    <Icon className="w-4 h-4 text-primary/70 shrink-0" />
                    <span className="font-semibold">{stat.label}</span>
                    {stat.value && <span className="text-primary/70">{stat.value}</span>}
                  </div>
                );
              })}
            </div>
          )}

          {product.shortDescription && (
            <div className="rounded-xl bg-black/[0.04] p-4 md:p-5 space-y-2">
              <h2 className="text-[17px] md:text-[19px] font-bold text-primary">Why You&apos;ll Love It</h2>
              <div
                className="short-description-prose text-primary/80 text-[14px] md:text-[15px] leading-relaxed"
                dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(product.shortDescription) }}
              />
            </div>
          )}

          {topReview && (
            <div className="rounded-xl bg-black/[0.06] p-4 md:p-5 space-y-1.5">
              <h2 className="text-[17px] md:text-[19px] font-bold text-primary">What Customers Are Saying</h2>
              <p className="text-[14px] md:text-[15px] text-primary/80 leading-snug">
                <span className="inline-flex align-middle gap-0.5 mr-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`w-3.5 h-3.5 ${n <= topReview.rating ? "fill-amber-400 text-amber-400" : "fill-transparent text-black/20"}`}
                    />
                  ))}
                </span>
                &ldquo;{topReview.comment}&rdquo;
              </p>
              <p className="text-[13px] text-primary/60">
                {topReview.customerName}
                {topReview.verifiedPurchase ? ", Verified Buyer" : ""}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

