"use client";

// Craft story (craft_story): a large photo beside the story of how a jacket is made, a serif title, a paragraph and
// three numbered craft facts (hide, stitching, hardware) between hairlines, then one quiet link.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { siteHref, imageSrc } from "./homeUtils";

const DEFAULT_FACTS = [
  { title: "The hide", text: "Soft lambskin, sturdy cowhide and natural shearling, chosen for how they feel on day one and how they age after." },
  { title: "The stitching", text: "Panels cut by hand and sewn with heavy thread, with seams placed where a jacket bends and wears." },
  { title: "The hardware", text: "Solid metal zips, snaps and buckles, picked to last as long as the leather around them." },
];

export default function CraftStory({
  eyebrow = "The craft",
  title = "Every jacket starts as a single hide",
  description = "We cut, stitch and finish each piece in our own workshop, one jacket at a time, so it fits the way leather should.",
  image,
  imageAlt,
  imagePosition = "left",
  facts,
  ctaText = "Our story",
  ctaLink = "/about",
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  const photo = imageSrc(image);
  const list = (Array.isArray(facts) && facts.some((f) => f?.title) ? facts : DEFAULT_FACTS).filter((f) => f && f.title).slice(0, 3);
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <section className="pl-section">
      <div className="pl-container grid items-center gap-10 md:grid-cols-12 md:gap-16">
        {photo && (
          <div className={`relative aspect-[4/5] overflow-hidden bg-bone md:col-span-6 ${imagePosition === "right" ? "md:order-2" : ""}`}>
            <Image src={photo} alt={imageAlt || title} fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" />
          </div>
        )}
        <div className={photo ? "md:col-span-6 lg:col-span-5 lg:col-start-8" : "md:col-span-8 md:col-start-3"}>
          {eyebrow && <p className="pl-eyebrow mb-5">{eyebrow}</p>}
          <Heading className="pl-display-l text-ink">{title}</Heading>
          {description && <p className="pl-body mt-6 max-w-[52ch]">{description}</p>}
          <ol className="mt-10 border-t border-line">
            {list.map((fact, i) => (
              <li key={i} className="grid grid-cols-[44px_1fr] gap-x-4 border-b border-line py-6">
                <span className="font-[family-name:var(--font-display)] text-[22px] leading-none text-saddle tabular-nums">{pad(i + 1)}</span>
                <div>
                  <h3 className="font-[family-name:var(--font-ui)] text-[15px] font-medium text-ink">{fact.title}</h3>
                  {fact.text && <p className="mt-2 text-[14px] leading-relaxed text-stone">{fact.text}</p>}
                </div>
              </li>
            ))}
          </ol>
          {ctaText && (
            <Link href={siteHref(ctaLink, "/about")} className="pl-link mt-8 inline-flex items-center gap-2">
              {ctaText}
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
