"use client";

import { Info } from "lucide-react";
import { useCart } from "@/context/CartContext";

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

/**
 * Tells the shopper about the site-wide automatic sale (Admin → Coupons → "Apply automatically site-wide"):
 * that it is applied and what it saves, or how much more to spend to unlock it; and about any offer left out of this
 * order (usage limit reached, already used...). Renders nothing when there is nothing to say.
 * Used on the cart page, the cart drawer (compact) and the checkout.
 */
export default function SitewideSaleNotice({ compact = false, className = "" }) {
  const { promoNotices = [] } = useCart();
  const sale = <SaleBox compact={compact} className={className} />;
  if (!promoNotices.length) return sale;
  return (
    <>
      {sale}
      <OfferNotices notices={promoNotices} compact={compact} className={className} />
    </>
  );
}

/** "'Buy 2 get 1 free' has reached its usage limit and isn't applied to this order." and the like. */
function OfferNotices({ notices, compact, className }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`border border-line bg-bone/60 font-[family-name:var(--font-ui)] text-ink ${compact ? "px-3 py-2.5" : "px-4 py-3"} ${className}`}
    >
      <ul className="space-y-1">
        {notices.map((n) => (
          <li key={n.key || n.message} className={`flex items-start gap-2 text-ink-soft leading-snug ${compact ? "text-[12px]" : "text-[13px]"}`}>
            <Info className={`shrink-0 mt-0.5 text-stone ${compact ? "w-3.5 h-3.5" : "w-4 h-4"}`} strokeWidth={1.5} aria-hidden="true" />
            <span>{n.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SaleBox({ compact, className }) {
  const { appliedPromo, autoDiscount, cartSubtotal } = useCart();
  if (!autoDiscount) return null;

  const headline = autoDiscount.type === "percentage"
    ? `${autoDiscount.value}% off`
    : `${money(autoDiscount.value)} off`;
  const sitewideEntry = autoDiscount.applied ? appliedPromo?.appliedPromotions?.find((p) => p.isSitewide) : null;
  const sitewideApplied = !!sitewideEntry;
  // The sale's own share (other promotions may be applied too).
  const saved = sitewideApplied ? Number(sitewideEntry.discountAmount ?? autoDiscount.amount ?? 0) : 0;
  // Minimum spend counts what the cart costs after promotions (src/lib/discountStacking.js).
  const afterPromotions = (cartSubtotal || 0) - (sitewideApplied ? 0 : Number(appliedPromo?.discountAmount) || 0);
  const shortBy = !sitewideApplied && autoDiscount.minPurchase > 0 ? autoDiscount.minPurchase - afterPromotions : 0;

  let title, detail;
  if (sitewideApplied) {
    title = `${autoDiscount.label}: ${headline} applied`;
    detail = saved > 0 ? `Applied automatically, no code needed. You save ${money(saved)}.` : "Applied automatically, no code needed.";
  } else if (shortBy > 0) {
    title = `${autoDiscount.label}: ${headline}`;
    detail = `Add ${money(shortBy)} more to unlock it. It applies automatically.`;
  } else {
    return null; // a sale is live but this cart can't use it (or another, bigger discount is applied): stay quiet
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-l-2 border-brass bg-bone/60 font-[family-name:var(--font-ui)] text-ink ${compact ? "px-3 py-2.5" : "px-4 py-3.5"} ${className}`}
    >
      <p className={`font-medium uppercase tracking-[0.14em] text-brass ${compact ? "text-[11px]" : "text-[12px]"}`}>{title}</p>
      <p className={`text-ink-soft leading-snug ${compact ? "text-[12px] mt-0.5" : "text-[13px] mt-1"}`}>{detail}</p>
    </div>
  );
}
