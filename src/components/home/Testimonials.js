"use client";

// Testimonials: one large serif quote at a time on bone, stars, the customer's name, "Verified purchase", and quiet
// previous/next buttons with a counter. Reviews come from the section (admin-typed, or real approved reviews when the
// section's source is "reviews"; see page-data-resolver) or from siteData.testimonials.
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Star } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";
import { calmCase } from "./homeUtils";

const norm = (r) => ({
  name: r.name || r.customerName || "Customer",
  text: r.text || r.comment || "",
  rating: Math.max(0, Math.min(5, Number(r.rating) || 5)),
  product: r.productName || r.product || "",
  productHref: r.productHref || "",
});

export default function Testimonials({ title, label, verifiedLabel, reviews: propReviews, headingLevel = "h2" }) {
  const siteData = useSiteData();
  const source = Array.isArray(propReviews) && propReviews.length ? propReviews : siteData?.testimonials?.reviews || [];
  const reviews = source.map(norm).filter((r) => r.text);
  const [index, setIndex] = useState(0);
  if (!reviews.length) return null;

  const Heading = headingLevel;
  const current = reviews[index % reviews.length];
  const go = (step) => setIndex((i) => (i + step + reviews.length) % reviews.length);
  const pad = (n) => String(n).padStart(2, "0");
  const verified = verifiedLabel && !/account/i.test(verifiedLabel) ? verifiedLabel : "Verified purchase";

  return (
    <section className="bg-bone">
      <div className="pl-container pl-section">
        <div className="mx-auto max-w-[880px] text-center">
          <p className="pl-eyebrow">{calmCase(label || siteData?.testimonials?.label || "Reviews")}</p>
          <Heading className="sr-only">{calmCase(title || siteData?.testimonials?.title || "What our customers say")}</Heading>

          <div className="mt-8 flex justify-center gap-1" aria-label={`Rated ${current.rating} out of 5`} role="img">
            {[0, 1, 2, 3, 4].map((i) => (
              <Star key={i} className={`h-4 w-4 ${i < current.rating ? "fill-saddle text-saddle" : "text-sand"}`} strokeWidth={1.5} aria-hidden="true" />
            ))}
          </div>

          {/* min-height keeps the buttons from jumping when quotes differ in length */}
          <figure key={index} className="mt-8 min-h-[220px] md:min-h-[260px] pl-quote-fade">
            <blockquote className="pl-display-m text-ink">&ldquo;{current.text}&rdquo;</blockquote>
            <figcaption className="mt-8 font-[family-name:var(--font-ui)] text-[13px] text-ink">
              <span className="font-medium">{current.name}</span>
              <span className="text-stone"> · {verified}</span>
              {current.product && (
                <span className="block mt-1 text-stone">
                  {current.productHref ? <Link href={current.productHref} className="pl-link">{current.product}</Link> : current.product}
                </span>
              )}
            </figcaption>
          </figure>

          {reviews.length > 1 && (
            <div className="mt-10 flex items-center justify-center gap-6">
              <button type="button" onClick={() => go(-1)} aria-label="Previous review" className="flex h-11 w-11 items-center justify-center border border-line text-ink transition-colors hover:border-ink">
                <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <span className="font-[family-name:var(--font-ui)] text-[12px] tabular-nums tracking-[0.12em] text-stone" aria-live="polite">
                {pad(index + 1)} / {pad(reviews.length)}
              </span>
              <button type="button" onClick={() => go(1)} aria-label="Next review" className="flex h-11 w-11 items-center justify-center border border-line text-ink transition-colors hover:border-ink">
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>
      </div>
      <style>{`.pl-quote-fade{animation:pl-quote-fade 500ms cubic-bezier(0.22,1,0.36,1)}@keyframes pl-quote-fade{from{opacity:0}to{opacity:1}}@media (prefers-reduced-motion: reduce){.pl-quote-fade{animation:none}}`}</style>
    </section>
  );
}
