// Small shared pieces of the revamped storefront (docs/revamp/design-system.md). Server-safe: no hooks.
import Link from "next/link";
import { ArrowRight } from "lucide-react";

/** Eyebrow + display heading + optional link on the right, used by every section. */
export function SectionHeader({ eyebrow, title, href, linkLabel = "View all", align = "left", as: Tag = "h2", className = "" }) {
  const center = align === "center";
  return (
    <div className={`flex ${center ? "flex-col items-center text-center" : "flex-col md:flex-row md:items-end md:justify-between"} gap-5 mb-10 md:mb-14 ${className}`}>
      <div className={center ? "max-w-2xl" : "max-w-3xl"}>
        {eyebrow && <p className="pl-eyebrow mb-4">{eyebrow}</p>}
        {title && <Tag className="pl-display-m text-ink">{title}</Tag>}
      </div>
      {href && (
        <Link href={href} className="pl-link inline-flex items-center gap-2 shrink-0">
          {linkLabel}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/** A link styled as a button. variant: primary | secondary | light | ghost-light. */
export function ButtonLink({ href, variant = "primary", block = false, className = "", children, ...rest }) {
  return (
    <Link href={href || "#"} className={`pl-btn pl-btn-${variant} ${block ? "pl-btn-block" : ""} ${className}`} {...rest}>
      {children}
    </Link>
  );
}

/** Small uppercase label sitting on a product photo: "Sale", "New", "Sold out". */
export function Tag({ children, tone = "paper", className = "" }) {
  const tones = { paper: "bg-paper text-ink", ink: "bg-ink text-paper", brass: "bg-brass text-paper" };
  return (
    <span className={`inline-flex items-center h-6 px-2.5 font-[family-name:var(--font-ui)] text-[10px] font-medium uppercase tracking-[0.14em] ${tones[tone] || tones.paper} ${className}`}>
      {children}
    </span>
  );
}

/** Star rating, quiet: "★ 4.8 (12)". Hidden below `min` reviews so new products never show "0.0 (0)". */
export function RatingLine({ rating, count, min = 3, className = "" }) {
  if (!count || count < min || !rating) return null;
  return (
    <span className={`inline-flex items-center gap-1 font-[family-name:var(--font-ui)] text-[12px] text-stone ${className}`}>
      <span aria-hidden="true" className="text-ink">★</span>
      <span>
        {Number(rating).toFixed(1)} <span className="sr-only">out of 5 from</span>({count}
        <span className="sr-only"> reviews</span>)
      </span>
    </span>
  );
}
