"use client";

// Cart / cart drawer / checkout pricing display. Totals stay the server's numbers (CartContext's discountTotal comes
// from /api/coupons/validate, which prices like checkout); this only splits them for display, through
// src/lib/displayPricing.js: one Discount row per applied promotion ("New Year sale (−30%)  −$75.00"), adding up
// exactly to discountTotal, and each line's share of it for a small "With New Year sale: $175" note.
import { useMemo } from "react";
import { useCart } from "@/context/CartContext";
import { useStorePricing, useSaleTone } from "@/lib/useStorePricing";
import { cartLineBreakdown, discountRows } from "@/lib/displayPricing";
import { useMoney } from "@/lib/useStoreCurrency";

/** { lines: per-cart-line breakdown (aligned with cartItems), rows: Discount rows of the totals, tone } */
export function useCartPricingDisplay() {
  const { cartItems, appliedPromo, discountTotal } = useCart();
  const { pricing } = useStorePricing();
  const tone = useSaleTone();
  const lines = useMemo(() => cartLineBreakdown(cartItems, appliedPromo, pricing), [cartItems, appliedPromo, pricing]);
  const rows = useMemo(() => discountRows(appliedPromo, discountTotal), [appliedPromo, discountTotal]);
  return { lines, rows, tone };
}

/**
 * A cart line's price: its total at the sale price, the regular total struck through when the item is marked down,
 * and, when an automatic sale takes part of the Discount off this line, what the line comes to after it.
 */
export function CartLinePrice({ item, line, tone, className = "", amountClassName = "", align = "right" }) {
  const { price } = useMoney();
  const qty = item.quantity || 0;
  const total = (Number(item.price) || 0) * qty;
  const compare = Number(item.compareAtPrice);
  const regularTotal = Number.isFinite(compare) && compare > Number(item.price) ? compare * qty : null;
  // A line the discount takes entirely (a BOGO free item or free gift): its price struck, "Free — Buy 2 get 1 free".
  if (line?.final === 0 && line.discount > 0) {
    return (
      <div className={`flex flex-col ${align === "right" ? "items-end text-right" : "items-start text-left"} ${className}`}>
        <div className={`flex flex-wrap items-baseline gap-x-2 ${align === "right" ? "justify-end" : ""}`}>
          <span className="text-[11px] font-medium text-black/40 line-through font-mono">
            <span className="sr-only">Regular price </span>{price(regularTotal ?? total)}
          </span>
          <span className={amountClassName} style={{ color: tone?.text }}>Free</span>
        </div>
        {line.labels.length > 0 && (
          <span className="text-[10px] font-bold tracking-wide mt-0.5" style={{ color: tone?.text }}>
            Free {"—"} {line.labels.join(" + ")}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className={`flex flex-col ${align === "right" ? "items-end text-right" : "items-start text-left"} ${className}`}>
      <div className={`flex flex-wrap items-baseline gap-x-2 ${align === "right" ? "justify-end" : ""}`}>
        {regularTotal !== null && (
          <span className="text-[11px] font-medium text-black/40 line-through font-mono">
            <span className="sr-only">Regular price </span>{price(regularTotal)}
          </span>
        )}
        <span className={amountClassName}>{price(total)}</span>
      </div>
      {line?.final !== null && line?.final !== undefined && line.discount > 0 && (
        <span className="text-[10px] font-bold tracking-wide mt-0.5" style={{ color: tone?.text }}>
          With {line.labels.join(" + ")}: {price(line.final)}
        </span>
      )}
    </div>
  );
}
