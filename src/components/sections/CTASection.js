// Closing call to action of a content page: one serif line, two buttons, on ink.
import Link from "next/link";
import { displayCase } from "./_shared";

export default function CTASection({
  title = "Made for you, to last for years",
  primaryBtnLabel = "Shop the collection",
  primaryBtnLink = "/shop",
  secondaryBtnLabel = "Design a custom jacket",
  secondaryBtnLink = "/custom-jacket",
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  return (
    <section className="bg-ink text-paper">
      <div className="pl-container py-24 md:py-36 text-center">
        <Heading className="pl-display-l mx-auto max-w-[18ch] text-paper">{displayCase(title)}</Heading>
        <div className="mt-12 flex flex-wrap justify-center gap-3">
          {primaryBtnLabel && (
            <Link href={primaryBtnLink || "/shop"} className="pl-btn pl-btn-light">
              {displayCase(primaryBtnLabel)}
            </Link>
          )}
          {secondaryBtnLabel && (
            <Link href={secondaryBtnLink || "/contact"} className="pl-btn pl-btn-ghost-light">
              {displayCase(secondaryBtnLabel)}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
