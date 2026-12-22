"use client";

// Custom Jacket (flagship) opening: full-bleed photo, breadcrumb, one call to the inquiry form, and the three promises
// that matter before anyone starts. In-page links scroll smoothly. Props unchanged (admin section schema).
import { PageHero } from "./_shared";

export default function CustomJacketHero({
  title = "Craft your perfect jacket",
  subtitle = "Every jacket is a story. Tell us yours, and we'll bring it to life with premium leather, expert craftsmanship and timeless style.",
  label = "Made to order",
  image = "",
  mobileImage = "",
  buttonText = "Start your design",
  buttonLink = "#inquiry-form",
  breadcrumb = "Custom Jacket",
  headingLevel = "h1",
}) {
  const handleScrollClick = (e, link) => {
    if (link && link.startsWith("#")) {
      e.preventDefault();
      document.getElementById(link.substring(1))?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <>
      <PageHero
        slides={[{ title, subtitle, label, image, mobileImage, buttonText, link: buttonLink }]}
        headingLevel={headingLevel}
        height="tall"
        breadcrumb={breadcrumb}
        onLinkClick={handleScrollClick}
      />
      <div className="border-b border-line bg-paper">
        <dl className="pl-container grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[
            ["Made to your measurements", "Cut from a pattern drawn for you"],
            ["Full-grain leather", "Chosen with you: hide, colour, lining"],
            ["Reply within 24 hours", "A real person, with a quote and next steps"],
          ].map(([t, d]) => (
            <div key={t} className="py-6 sm:px-8 sm:first:pl-0 sm:last:pr-0">
              <dt className="font-[family-name:var(--font-ui)] text-[13px] font-medium text-ink">{t}</dt>
              <dd className="mt-1 font-[family-name:var(--font-ui)] text-[13px] text-stone">{d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}
