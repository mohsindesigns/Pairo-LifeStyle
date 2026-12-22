"use client";

// Product page, above the fold (revamp, docs/revamp/design-system.md): the photo mosaic on the left and the sticky
// buying panel on the right. Prices come from src/lib/displayPricing.js (useDisplayPricing, same numbers as checkout)
// plus the affiliate referral discount; shown as the price, ONE crossed-out price and the total saving.
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { getCategoryUrl } from "@/lib/routes";
import { useDisplayPricing } from "@/lib/useStorePricing";
import { round2 } from "@/lib/displayPricing";
import { formatMoney } from "@/lib/money";
import { useCart } from "@/context/CartContext";
import { sanitizeRichHtml } from "@/lib/sanitize";
import ProductGallery from "./ProductGallery";
import ClientProductActions from "./ClientProductActions";
import Accordion from "@/components/storefront/product/Accordion";
import { prettyCategoryName } from "@/components/storefront/product/richText";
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
  Lock,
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
  Refresh: RefreshCw,
};

function getDeliveryRange() {
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() + 15);
  const end = new Date(now);
  end.setDate(end.getDate() + 20);
  const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const yearSuffix = end.getFullYear() !== now.getFullYear() ? ` ${end.getFullYear()}` : "";
  return `${fmt(start)} – ${fmt(end)}${yearSuffix}`;
}

// Rich text inside the panel: body size, and the first heading hidden (the accordion title already names it).
const COMPACT = "pl-prose text-[14px] [&>h1:first-child]:hidden [&>h2:first-child]:hidden [&>h3:first-child]:hidden [&_ul]:mb-0 [&_li]:my-1 [&_li>p]:m-0";

const scrollToReviews = () => {
  window.dispatchEvent(new CustomEvent("switch-product-tab", { detail: "Rating & Reviews" }));
  document.getElementById("product-tabs-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
};

export default function ProductMainSection({ product, topReview = null, category = null }) {
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [selectedVariantImage, setSelectedVariantImage] = useState("");
  const [deliveryRange, setDeliveryRange] = useState("");
  const shippingNote = shippingNoteText(useShippingEstimate());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the date range depends on the shopper's clock (client only)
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
  let displayStock = product.stock;
  if (selectedVariant?.stock !== undefined) {
    displayStock = selectedVariant.stock;
  } else if (product.productType === "variable" && product.variantCombinations?.length) {
    displayStock = product.variantCombinations.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  }

  // What checkout will charge for one unit: the sale price, minus any automatic sale that is certain to apply.
  const pricingItem = useMemo(
    () => ({ _id: product._id, id: product.id, categories: product.categories, collections: product.collections, price: displayPrice, compareAtPrice: displayCompareAtPrice }),
    [product._id, product.id, product.categories, product.collections, displayPrice, displayCompareAtPrice]
  );
  const pricing = useDisplayPricing(pricingItem);

  // Affiliate referral customer discount: checkout takes it on the sale price, on top of any automatic sale.
  const { affiliateDiscount } = useCart();
  const hasAffiliateDiscount = affiliateDiscount && affiliateDiscount.type !== "None" && affiliateDiscount.value > 0;
  const affiliateAmount = (() => {
    if (!hasAffiliateDiscount) return 0;
    if (affiliateDiscount.type === "Percentage") return round2((displayPrice * affiliateDiscount.value) / 100);
    if (affiliateDiscount.type === "Fixed") return Number(affiliateDiscount.value) || 0;
    return 0;
  })();
  const affiliateLabel = hasAffiliateDiscount
    ? affiliateDiscount.type === "Percentage"
      ? `${affiliateDiscount.value}% referral discount`
      : `$${affiliateDiscount.value} referral discount`
    : null;

  const unitPrice = round2(Math.max(0, pricing.final - affiliateAmount));
  // ONE crossed-out price: the regular price, or the price before today's discounts.
  const was = pricing.regular !== null ? pricing.regular : pricing.promoApplied || affiliateAmount > 0 ? pricing.sale : null;
  const percent = was && was > unitPrice ? Math.round(((was - unitPrice) / was) * 100) : 0;
  const applied = [pricing.promoApplied ? pricing.discountLabel : null, affiliateAmount > 0 ? affiliateLabel : null].filter(Boolean);

  const rating = Number(product.rating) || 0;
  const reviewCount = Number(product.reviewCount) || 0;

  // Urgency only when real stock is low (never fabricated)
  const lowStockLimit = Math.max(Number(product.lowStockThreshold) || 0, 10);
  const showLowStock = product.manageStock !== false && displayStock > 0 && displayStock <= lowStockLimit;

  const specs = (product.specifications || []).filter((s) => s?.label && s?.value);
  const hasShort = !!(product.shortDescription && product.shortDescription.replace(/<[^>]*>/g, "").trim());

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 xl:gap-20 items-start">
      {/* Photos */}
      <div className="lg:col-span-7 min-w-0">
        <ProductGallery
          images={product.images && product.images.length > 0 ? product.images : product.image ? [product.image] : []}
          variantImage={selectedVariantImage}
          productName={product.name}
          imageAlts={product.imageAlts}
        />
      </div>

      {/* Buying panel */}
      <div className="lg:col-span-5 min-w-0 lg:sticky lg:top-28 lg:pb-10">
        <nav aria-label="Breadcrumb" className="mb-4 font-[family-name:var(--font-ui)] text-[12px] text-stone">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <li><Link href="/" className="hover:text-ink transition-colors">Home</Link></li>
            {category && (
              <>
                <li aria-hidden="true" className="text-sand">/</li>
                <li><Link href={getCategoryUrl(category)} className="hover:text-ink transition-colors">{prettyCategoryName(category.name)}</Link></li>
              </>
            )}
          </ol>
        </nav>
        <h1 className="pl-display-m text-ink">{product.name}</h1>

        {reviewCount >= 3 && rating > 0 && (
          <button
            type="button"
            onClick={scrollToReviews}
            className="mt-4 inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] text-stone hover:text-ink transition-colors"
          >
            <span className="flex text-ink" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`w-3.5 h-3.5 ${n <= Math.round(rating) ? "fill-ink" : "fill-transparent text-ink/30"}`} strokeWidth={1.5} />
              ))}
            </span>
            <span className="underline underline-offset-4 decoration-sand">
              {rating.toFixed(1)} · {reviewCount} reviews
            </span>
          </button>
        )}

        {/* Price */}
        <div className="mt-6">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-[family-name:var(--font-display)] text-[34px] leading-none text-ink">
              {was && <span className="sr-only">Now </span>}${formatMoney(unitPrice)}
            </span>
            {was && (
              <span className="font-[family-name:var(--font-ui)] text-[15px] text-stone line-through decoration-stone/60">
                <span className="sr-only">Was </span>${formatMoney(was)}
              </span>
            )}
            {percent > 0 && (
              <span className="font-[family-name:var(--font-ui)] text-[13px] font-medium text-brass">
                {"−"}{percent}%
              </span>
            )}
          </div>
          {applied.length > 0 && (
            <p className="mt-2 font-[family-name:var(--font-ui)] text-[13px] text-stone">{applied.join(" + ")} included</p>
          )}
          {[...pricing.notes, ...pricing.badges].map((note) => (
            <p key={note} className="mt-1.5 font-[family-name:var(--font-ui)] text-[13px] text-brass">{note}</p>
          ))}
          {pricing.fineprint.length > 0 && (
            <p className="mt-1 font-[family-name:var(--font-ui)] text-[12px] text-stone">{pricing.fineprint.join(" · ")}. Applied automatically at checkout.</p>
          )}
        </div>

        {showLowStock && (
          <p className="mt-4 flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] text-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-brass" aria-hidden="true" />
            Only {displayStock} left
          </p>
        )}

        <div className="mt-8">
          <ClientProductActions
            product={{ ...product, stock: displayStock }}
            onVariantChange={handleVariantChange}
            unitPrice={unitPrice}
            onGiftingExtraChange={setGiftingExtra}
          />
        </div>

        {/* Service row */}
        <ul className="mt-8 grid grid-cols-1 gap-3 border-t border-line pt-6 font-[family-name:var(--font-ui)] text-[13px] text-stone">
          {deliveryRange && (
            <li className="flex items-start gap-3">
              <Truck className="mt-0.5 w-[18px] h-[18px] shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
              <span>
                <span className="text-ink">Estimated delivery {deliveryRange}</span>
                {shippingNote ? <span className="block">{shippingNote}</span> : null}
              </span>
            </li>
          )}
          {!deliveryRange && shippingNote && (
            <li className="flex items-start gap-3">
              <Truck className="mt-0.5 w-[18px] h-[18px] shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
              <span>{shippingNote}</span>
            </li>
          )}
          <li className="flex items-start gap-3">
            <RefreshCw className="mt-0.5 w-[18px] h-[18px] shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
            <span>
              Returns and exchanges.{" "}
              <Link href="/return-refund-policy" className="underline underline-offset-4 decoration-sand hover:text-ink">Read the policy</Link>
            </span>
          </li>
          <li className="flex items-start gap-3">
            <Lock className="mt-0.5 w-[18px] h-[18px] shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
            <span>Secure checkout</span>
          </li>
          {(product.stats || []).map((stat, i) => {
            const Icon = ICON_MAP[stat.icon] || Info;
            return (
              <li key={i} className="flex items-start gap-3">
                <Icon className="mt-0.5 w-[18px] h-[18px] shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
                <span>
                  <span className="text-ink">{stat.label}</span>
                  {stat.value ? ` ${stat.value}` : ""}
                </span>
              </li>
            );
          })}
        </ul>

        {/* Details */}
        <div className="mt-8 border-t border-line">
          {(hasShort || specs.length > 0) && (
            <Accordion title="Details & materials" defaultOpen>
              {hasShort && (
                <div className={COMPACT} dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(product.shortDescription) }} />
              )}
              {specs.length > 0 && (
                <dl className="mt-3 grid grid-cols-[minmax(0,40%)_1fr] gap-x-4 gap-y-2 font-[family-name:var(--font-ui)] text-[14px]">
                  {specs.map((s, i) => (
                    <div key={i} className="contents">
                      <dt className="text-stone">{s.label}</dt>
                      <dd className="text-ink">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Accordion>
          )}
          <Accordion title="Fit & sizing">
            <div className={COMPACT}>
              <p>Check the size guide next to the size buttons for this piece&rsquo;s measurements. Between sizes? Choose <strong>Made to measure</strong> instead.</p>
              <p>With Made to measure you send your measurements and the piece is cut to them.</p>
            </div>
          </Accordion>
          <Accordion title="Care">
            <div className={COMPACT}>
              <p>Hang on a wide, padded hanger, away from direct heat and sunlight. Wipe marks with a soft, dry cloth. For deeper cleaning, take it to a specialist leather or garment cleaner.</p>
            </div>
          </Accordion>
          <Accordion title="Delivery & returns">
            <div className={COMPACT}>
              {deliveryRange && <p>Estimated delivery: {deliveryRange}.{shippingNote ? ` ${shippingNote}.` : ""}</p>}
              <p>
                See our <Link href="/shipping-policy">shipping policy</Link> and <Link href="/return-refund-policy">returns and refunds</Link>.
              </p>
            </div>
          </Accordion>
        </div>

        {topReview && (
          <figure className="mt-8 border-t border-line pt-8">
            <blockquote className="font-[family-name:var(--font-display)] text-[22px] leading-snug text-ink">
              &ldquo;{topReview.comment}&rdquo;
            </blockquote>
            <figcaption className="mt-3 font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] text-stone">
              {topReview.customerName}
              {topReview.verifiedPurchase ? " · Verified buyer" : ""}
            </figcaption>
          </figure>
        )}
      </div>
    </div>
  );
}
