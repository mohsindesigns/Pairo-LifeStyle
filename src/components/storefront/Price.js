"use client";

// The revamp's one price display (docs/revamp/design-system.md): the price the shopper pays, at most ONE crossed-out
// price, and the total saving against it. Prices come from src/lib/displayPricing.js (useDisplayPricing), the same
// numbers as checkout, so only the presentation changes here.
import { formatMoney } from "@/lib/money";
import { useDisplayPricing } from "@/lib/useStorePricing";

/** { final, was, percent, label, notes } for a product or variant. `was` is the highest earlier price, or null. */
export function usePriceSummary(item) {
  const p = useDisplayPricing(item);
  const was = p.regular !== null ? p.regular : p.promoApplied ? p.sale : null;
  const percent = was && was > p.final ? Math.round(((was - p.final) / was) * 100) : 0;
  return { final: p.final, was: percent > 0 ? was : null, percent, label: p.promoApplied ? p.discountLabel : null, notes: [...p.notes, ...p.badges], fineprint: p.fineprint };
}

/**
 * size: "sm" (cards, search, cart suggestions), "lg" (product page).
 * showPercent: the "−44%" saving next to the crossed-out price.
 */
export default function Price({ item, size = "sm", showPercent = true, className = "" }) {
  const s = usePriceSummary(item);
  const big = size === "lg";
  return (
    <div className={`flex flex-wrap items-baseline gap-x-2.5 gap-y-1 ${className}`}>
      <span className={big ? "font-[family-name:var(--font-display)] text-[32px] leading-none text-ink" : "font-[family-name:var(--font-ui)] text-[14px] font-medium text-ink"}>
        {s.was && <span className="sr-only">Now </span>}${formatMoney(s.final)}
      </span>
      {s.was && (
        <span className={`${big ? "text-[15px]" : "text-[13px]"} font-[family-name:var(--font-ui)] text-stone line-through decoration-stone/60`}>
          <span className="sr-only">Was </span>${formatMoney(s.was)}
        </span>
      )}
      {s.was && showPercent && (
        <span className={`${big ? "text-[13px]" : "text-[12px]"} font-[family-name:var(--font-ui)] font-medium text-brass`}>
          {"−"}{s.percent}%
        </span>
      )}
    </div>
  );
}
