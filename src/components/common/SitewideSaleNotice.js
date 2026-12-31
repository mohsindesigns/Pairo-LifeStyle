"use client";

import { Sparkles, Info } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { fixedAmount } from "@/lib/displayPricing";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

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
      className={`rounded-[var(--radius,12px)] border border-black/10 bg-black/[0.03] text-foreground ${compact ? "px-3 py-2.5" : "px-4 py-3"} ${className}`}
    >
      <ul className="space-y-1">
        {notices.map((n) => (
          <li key={n.key || n.message} className={`flex items-start gap-2 text-foreground/80 leading-snug ${compact ? "text-[11px]" : "text-[13px]"}`}>
            <Info className={`shrink-0 mt-0.5 text-foreground/50 ${compact ? "w-3.5 h-3.5" : "w-4 h-4"}`} aria-hidden="true" />
            <span>{n.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SaleBox({ compact, className }) {
  const { appliedPromo, autoDiscount, cartSubtotal } = useCart();
  const currency = useStoreCurrency();
  if (!autoDiscount) return null;
  // "$24.00" (USD, exactly as before) / "Rs 6,720".
  const money = (n) => fixedAmount(Number(n || 0), currency);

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
      className={`relative overflow-hidden rounded-[var(--radius,12px)] border border-primary/20 bg-primary/[0.06] text-foreground ${compact ? "px-3 py-2.5" : "px-4 py-3.5"} ${className}`}
    >
      <div className="flex items-start gap-3">
        <span className={`shrink-0 inline-flex items-center justify-center rounded-full bg-primary text-white ${compact ? "w-7 h-7" : "w-9 h-9"}`}>
          <Sparkles className={compact ? "w-3.5 h-3.5" : "w-4 h-4"} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className={`font-bold uppercase tracking-[0.12em] text-primary ${compact ? "text-[11px]" : "text-[12px]"}`}>{title}</p>
          <p className={`text-foreground/70 leading-snug ${compact ? "text-[11px] mt-0.5" : "text-[13px] mt-1"}`}>{detail}</p>
        </div>
      </div>
    </div>
  );
}
