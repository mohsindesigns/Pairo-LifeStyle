"use client";

// Made to measure (made_to_measure): the custom-jacket service in three steps on bone (choose, measure, we cut and
// ship), each with a serif step number, a short title and a line of text (and an optional photo), then one button to
// the custom jacket page.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { siteHref, imageSrc } from "./homeUtils";

const DEFAULT_STEPS = [
  { title: "Choose your jacket", text: "Pick a style from the store, or send us a photo of the jacket you have in mind." },
  { title: "Send your measurements", text: "Follow our simple guide with a tape measure. It takes about ten minutes." },
  { title: "We cut it and ship it", text: "Your jacket is cut and sewn to your numbers, then sent to your door with tracking." },
];

export default function MadeToMeasure({
  eyebrow = "Made to measure",
  title = "A jacket cut for you, in three steps",
  description,
  steps,
  ctaText = "Start your custom jacket",
  ctaLink = "/custom-jacket",
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  const list = (Array.isArray(steps) && steps.some((s) => s?.title) ? steps : DEFAULT_STEPS).filter((s) => s && s.title).slice(0, 3);
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <section className="bg-bone">
      <div className="pl-container pl-section">
        <div className="max-w-[720px]">
          {eyebrow && <p className="pl-eyebrow mb-5">{eyebrow}</p>}
          <Heading className="pl-display-l text-ink">{title}</Heading>
          {description && <p className="pl-body mt-6 max-w-[56ch]">{description}</p>}
        </div>

        <ol className="mt-12 md:mt-16 grid gap-10 md:grid-cols-3 md:gap-8">
          {list.map((step, i) => {
            const photo = imageSrc(step.image);
            return (
              <li key={i} className="border-t border-ink/20 pt-6">
                {photo && (
                  <div className="relative mb-6 aspect-[4/3] overflow-hidden bg-sand">
                    <Image src={photo} alt={step.title} fill sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" />
                  </div>
                )}
                <span className="font-[family-name:var(--font-display)] text-[40px] leading-none text-saddle tabular-nums">{pad(i + 1)}</span>
                <h3 className="mt-5 font-[family-name:var(--font-ui)] text-[16px] font-medium text-ink">{step.title}</h3>
                {step.text && <p className="mt-2 text-[14px] leading-relaxed text-stone max-w-[36ch]">{step.text}</p>}
              </li>
            );
          })}
        </ol>

        {ctaText && (
          <div className="mt-12 md:mt-16">
            <Link href={siteHref(ctaLink, "/custom-jacket")} className="pl-btn pl-btn-primary">
              {ctaText}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
