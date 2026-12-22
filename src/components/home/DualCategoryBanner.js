"use client";

// Side-by-side category tiles (dual_category_banner): large photos, the category name in the serif display face
// bottom-left and a quiet "Shop now" link. The whole tile is the link.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { siteHref, imageSrc } from "./homeUtils";

// "MENS" / "Womens" (typed as button labels) read as plain category names.
function tileName(banner) {
  const raw = String(banner.heading || banner.buttonText || "").trim();
  if (/^mens?$/i.test(raw)) return "Men";
  if (/^womens?$/i.test(raw)) return "Women";
  const lower = raw === raw.toUpperCase() ? raw.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : raw;
  return lower;
}

export default function DualCategoryBanner({ banners = [] }) {
  const tiles = (Array.isArray(banners) ? banners : []).filter((b) => b && imageSrc(b.image));
  if (tiles.length === 0) return null;

  return (
    <section className="pl-container pt-4 md:pt-6">
      <div className={`grid gap-3 md:gap-5 ${tiles.length > 1 ? "md:grid-cols-2" : ""}`}>
        {tiles.map((banner, index) => {
          const name = tileName(banner);
          const hasExplicitButton = banner.heading && banner.buttonText && banner.buttonText.trim();
          const action = hasExplicitButton ? banner.buttonText.trim() : "Shop now";
          return (
            <Link
              key={index}
              href={siteHref(banner.link, "/shop")}
              className="group relative block overflow-hidden bg-ink aspect-[4/5] md:aspect-auto md:h-[min(80svh,760px)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass"
            >
              <Image
                src={imageSrc(banner.image)}
                alt={name ? `${name} collection` : `Collection ${index + 1}`}
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                className="object-cover object-center pl-img-zoom"
                priority={index === 0}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/0 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-6 md:p-10 text-paper">
                {name && <h3 className="pl-display-l">{name}</h3>}
                <span className="inline-flex items-center gap-2 pb-2 font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] underline underline-offset-[6px] decoration-paper/40 group-hover:decoration-paper transition-colors">
                  {action}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-500 group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
