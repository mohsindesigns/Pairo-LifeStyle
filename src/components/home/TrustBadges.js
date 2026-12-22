"use client";

// Trust badges (trust_badges): a quiet row of promises between hairlines, icon above a short title and a line of
// detail. Admin items may carry a custom icon image and a link. The default shipping badge only claims what the real
// shipping setup supports (neutral until it loads, or if it fails).
import Image from "next/image";
import Link from "next/link";
import * as LucideIcons from "lucide-react";
import { formatMoney } from "@/lib/money";
import { useShippingEstimate } from "@/lib/useShippingEstimate";
import { calmCase } from "./homeUtils";

const str = (v) => (typeof v === "string" ? v.trim() : "");

export default function TrustBadges({ items: propItems }) {
  const shippingEstimate = useShippingEstimate();

  let shippingBadge = { title: "Worldwide shipping", description: "Tracked to your door" };
  if (shippingEstimate?.allFree) shippingBadge = { title: "Free shipping", description: "On every order" };
  else if (shippingEstimate?.freeShippingOver > 0) shippingBadge = { title: "Free shipping", description: `Over $${formatMoney(shippingEstimate.freeShippingOver)}` };

  const defaultItems = [
    { title: "Real leather", description: "Lambskin, cowhide, shearling", icon: "Shield" },
    { ...shippingBadge, icon: "Truck" },
    { title: "Made to measure", description: "Cut to your size", icon: "Ruler" },
    { title: "Easy returns", description: "And exchanges", icon: "RotateCcw" },
  ];

  const items = (Array.isArray(propItems) && propItems.length > 0 ? propItems : defaultItems).filter((i) => i && str(i.title));
  if (!items.length) return null;

  return (
    <section className="pl-container">
      <ul className="flex md:grid md:auto-cols-fr md:grid-flow-col overflow-x-auto scrollbar-hide border-y border-line snap-x">
        {items.map((item, index) => {
          const Icon = LucideIcons[str(item.icon)] || LucideIcons.Shield;
          const customIcon = str(item.customIcon);
          const href = str(item.link);
          const body = (
            <div className="flex h-full flex-col items-center text-center gap-2 px-4 py-7 md:py-9">
              {customIcon ? (
                <span className="relative h-6 w-6">
                  <Image src={customIcon} alt="" fill sizes="24px" className="object-contain" unoptimized />
                </span>
              ) : (
                <Icon className="h-5 w-5 text-saddle" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span className="font-[family-name:var(--font-ui)] text-[13px] md:text-[14px] text-ink">{calmCase(str(item.title))}</span>
              {str(item.description) && <span className="text-[12px] text-stone">{str(item.description)}</span>}
            </div>
          );
          return (
            <li key={index} className={`min-w-[46%] sm:min-w-[30%] md:min-w-0 shrink-0 snap-start ${index > 0 ? "border-l border-line" : ""}`}>
              {href ? <Link href={href} className="block h-full hover:bg-bone transition-colors">{body}</Link> : body}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
