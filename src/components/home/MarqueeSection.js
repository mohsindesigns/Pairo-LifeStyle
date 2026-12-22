"use client";

// A quiet line of brand phrases separated by small marks. No longer scrolls or overlays the hero; kept for any page
// that still places it. Accepts strings or { text } objects.
const DEFAULT_ITEMS = ["Handmade leather", "Cut to your measurements", "Worldwide shipping"];

export default function MarqueeSection({ items: propItems, className = "" }) {
  const raw = Array.isArray(propItems) && propItems.length ? propItems : DEFAULT_ITEMS;
  const items = raw.map((i) => (typeof i === "string" ? i : i?.text || "")).filter(Boolean).slice(0, 5);
  if (!items.length) return null;
  return (
    <div className={`border-y border-line bg-paper ${className}`}>
      <ul className="pl-container flex flex-wrap items-center justify-center gap-x-6 gap-y-2 py-4 font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.16em] text-stone">
        {items.map((text, i) => (
          <li key={i} className="flex items-center gap-6">
            {i > 0 && <span aria-hidden="true" className="h-1 w-1 bg-sand" />}
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}
