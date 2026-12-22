"use client";

// Trust row (feature_marquee). The old endless marquee is now a calm row of three or four promises: an icon and one
// short line each, between two hairlines. The `speed` setting is kept for older pages but no longer scrolls anything.
import * as LucideIcons from "lucide-react";

const DEFAULT_ITEMS = [
  { text: "Free worldwide shipping", icon: "Truck" },
  { text: "Made to your measurements", icon: "Ruler" },
  { text: "32-day returns and exchanges", icon: "RotateCcw" },
  { text: "Secure checkout", icon: "ShieldCheck" },
];

// A sub-line that only repeats the brand name ("Pairo Lifestyle", "PAIRO — 26") adds nothing.
const isBrandOnly = (t) => !t || /^\s*pairo\b[\s\w—–-]*$/i.test(t);

export default function FeatureMarquee({ items: propItems }) {
  const items = (Array.isArray(propItems) && propItems.length ? propItems : DEFAULT_ITEMS).filter((i) => i && i.text).slice(0, 4);
  if (!items.length) return null;
  const cols = { 1: "md:grid-cols-1", 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-4" }[items.length];

  return (
    <section className="pl-container">
      <ul className={`grid grid-cols-2 ${cols} border-y border-line`}>
        {items.map((item, i) => {
          const Icon = LucideIcons[item.icon] || LucideIcons.Check;
          return (
            <li
              key={i}
              className={`flex flex-col md:flex-row items-center md:justify-center gap-3 px-4 py-7 md:py-9 text-center md:text-left ${i > 0 ? "md:border-l border-line" : ""} ${i % 2 === 1 ? "border-l border-line md:border-l" : ""} ${i > 1 ? "border-t md:border-t-0 border-line" : ""}`}
            >
              <Icon className="h-5 w-5 shrink-0 text-saddle" strokeWidth={1.5} aria-hidden="true" />
              <span>
                <span className="block font-[family-name:var(--font-ui)] text-[13px] md:text-[14px] text-ink">{item.text}</span>
                {!isBrandOnly(item.subText) && <span className="block mt-0.5 text-[12px] text-stone">{item.subText}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
