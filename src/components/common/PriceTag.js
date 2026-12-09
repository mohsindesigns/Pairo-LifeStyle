"use client";

// The storefront's one price block for a product before it is in the cart (cards, search, quick pickers, rack, blog,
// sitemap). Prices come from src/lib/displayPricing.js through useDisplayPricing, so every surface shows the same
// final price, struck prices, sale badge and conditional-offer note as the product page. The discounted price and the
// badge use the sale colour (Discount.saleColor, kept readable by saleTone); struck prices stay grey.
import { formatMoney } from "@/lib/money";
import { useDisplayPricing, useSaleTone } from "@/lib/useStorePricing";

/** "~~$300~~ ~~$250~~ $175": the struck prices that sit next to the final price. */
export function struckPrices(p) {
  const out = [];
  if (p.regular !== null) out.push(p.regular);
  if (p.promoApplied) out.push(p.sale);
  return out;
}

/**
 * tone: "foreground" (theme text colour), "black", or "inherit" (takes the surrounding colour, struck prices faded).
 * size:
 *   "card"    product grid cards: final + struck prices, then the sale badge and one note line;
 *   "compact" one line (search results, option pickers, rack, blog, sitemap): final + struck + "−30%", label as title.
 */
export default function PriceTag({ item, size = "card", className = "", showNote = true, tone = "foreground" }) {
  const p = useDisplayPricing(item);
  const sale = useSaleTone();
  const struck = struckPrices(p);
  const muted = tone === "black" ? "text-black/45" : tone === "inherit" ? "opacity-50" : "text-foreground/45";
  const strong = tone === "black" ? "text-black" : tone === "inherit" ? "" : "text-foreground";
  const saleText = p.promoApplied ? { color: sale.text } : undefined;

  const struckList = struck.map((v, i) => (
    <span key={i} className={`${size === "compact" ? "text-[0.85em]" : "text-[10px] md:text-sm"} font-medium line-through ${muted}`}>
      <span className="sr-only">{i === 0 && p.regular !== null ? "Regular price " : "Sale price "}</span>${formatMoney(v)}
    </span>
  ));

  if (size === "compact") {
    return (
      <span className={`inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 ${className}`} title={p.discountLabel || undefined}>
        <span className="font-bold" style={saleText}>${formatMoney(p.final)}</span>
        {struckList}
        {p.promoApplied && p.promoPercent ? (
          <span className="text-[0.8em] font-bold whitespace-nowrap" style={saleText}>{"−"}{p.promoPercent}%</span>
        ) : null}
      </span>
    );
  }

  const note = showNote ? p.notes[0] || p.badges[0] || null : null;
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 md:gap-x-3 gap-y-0.5">
        <span className={`text-sm md:text-xl font-bold ${p.promoApplied ? "" : strong}`} style={saleText}>
          {p.promoApplied && <span className="sr-only">Price after {p.discountLabel}: </span>}${formatMoney(p.final)}
        </span>
        {struckList}
      </div>
      {p.promoApplied && p.discountLabel && (
        <span
          className="mt-1 inline-flex max-w-full items-center rounded-md px-1.5 md:px-2 py-0.5 text-[9px] md:text-[10px] font-bold uppercase tracking-wide"
          style={{ background: sale.pillBg, color: sale.pillText }}
        >
          <span className="truncate">{p.discountLabel}</span>
        </span>
      )}
      {note && (
        <p className="mt-1 text-[10px] md:text-[11px] font-semibold leading-snug line-clamp-2" style={{ color: sale.text }}>
          {note}
        </p>
      )}
    </div>
  );
}
