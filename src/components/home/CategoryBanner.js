"use client";

// Category showcase (category_showcase): up to three collection tiles, the middle one wider on desktop. Square photos
// with a bottom scrim, the collection name in serif and a quiet "Explore" link.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";
import { getCategoryUrl } from "@/lib/routes";
import { SectionHeader } from "@/components/storefront/ui";
import { calmCase } from "./homeUtils";

const SPANS = ["lg:col-span-1", "lg:col-span-2", "lg:col-span-1"];

export default function CategoryBanner({ title, label, viewAll, categories: propCategories, headingLevel = "h2" }) {
  const siteData = useSiteData();
  const categories = Array.isArray(propCategories) ? propCategories.slice(0, 3) : [];
  if (categories.length === 0) return null;
  const explore = siteData?.categories?.exploreSingle || "Explore";

  return (
    <section className="pl-section">
      <div className="pl-container">
        <SectionHeader
          eyebrow={calmCase(label || siteData?.categories?.label || "Collections")}
          title={calmCase(title || siteData?.categories?.title || "Shop by category")}
          href="/shop"
          linkLabel={calmCase(viewAll || siteData?.categories?.viewAll || "View all")}
          as={headingLevel}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
          {categories.map((category, index) => (
            <Link
              key={category._id || category.slug || category.name}
              href={getCategoryUrl(category)}
              className={`group relative block aspect-[4/5] lg:aspect-auto lg:h-[560px] overflow-hidden bg-bone ${SPANS[index]} ${index === 2 ? "sm:col-span-2 lg:col-span-1" : ""}`}
            >
              {category.image && (
                <Image
                  src={category.image}
                  alt={category.imageAlts?.[category.image] || category.name || "Collection"}
                  fill
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover pl-img-zoom"
                />
              )}
              <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink/70 to-transparent" aria-hidden="true" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 md:p-8 text-paper">
                <h3 className="pl-display-m text-paper">{category.name}</h3>
                <span className="inline-flex shrink-0 items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] underline underline-offset-4 decoration-1">
                  {explore}
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
