"use client";

// Promotional banner (banner_feature), as a split editorial band on bone: a large photo on one side, the story on the
// other (eyebrow, serif title, a paragraph, up to two features, one button).
import Image from "next/image";
import Link from "next/link";
import * as LucideIcons from "lucide-react";
import { ArrowRight } from "lucide-react";
import { getProductUrl, getCategoryUrl } from "@/lib/routes";
import { calmCase, imageSrc } from "./homeUtils";

export default function FeaturedBanner({
  title,
  description,
  badge1,
  badge2,
  product,
  ctaText,
  linkType,
  productId,
  collectionId,
  image,
  features = [],
}) {
  const photo = imageSrc(image || product?.images?.[0] || product?.image);
  const heading = calmCase(title || product?.name || "");
  if (!photo && !heading) return null;

  const href =
    linkType === "product" && (product || productId) ? getProductUrl(product || { slug: productId })
      : linkType === "collection" && collectionId ? getCategoryUrl(collectionId)
        : "/shop";
  const eyebrow = [badge1, badge2].filter(Boolean).map(calmCase).join(" · ");
  const list = (Array.isArray(features) ? features : []).filter((f) => f && f.text).slice(0, 2);

  return (
    <section className="pl-section">
      <div className="pl-container">
        <div className="grid md:grid-cols-2 bg-bone">
          <div className="relative aspect-[4/5] md:aspect-auto md:min-h-[640px] overflow-hidden">
            {photo && <Image src={photo} alt={heading || "Pairo"} fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover object-center" />}
          </div>
          <div className="flex flex-col justify-center px-6 py-12 md:px-16 md:py-20 lg:px-24">
            {eyebrow && <p className="pl-eyebrow mb-5">{eyebrow}</p>}
            {heading && <h2 className="pl-display-l text-ink">{heading}</h2>}
            {description && <p className="pl-body mt-6 max-w-[48ch]">{description}</p>}
            {list.length > 0 && (
              <ul className="mt-8 space-y-3 border-t border-line pt-6">
                {list.map((f, i) => {
                  const Icon = LucideIcons[f.icon] || LucideIcons.Check;
                  return (
                    <li key={i} className="flex items-center gap-3 font-[family-name:var(--font-ui)] text-[14px] text-ink">
                      <Icon className="h-4 w-4 text-saddle" strokeWidth={1.5} aria-hidden="true" />
                      {calmCase(f.text)}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-10">
              <Link href={href} className="pl-btn pl-btn-primary">
                {ctaText || "Discover"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
