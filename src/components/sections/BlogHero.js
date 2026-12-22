// src/components/sections/BlogHero.js
// Page-builder "Blog hero": the journal title band. The section's settings arrive as props (SectionRenderer spreads
// the config); an older call shape passed them as `config`. The /blog page itself reads them from the DB.
export default function BlogHero({ config = {}, headingLevel = "h1", ...props }) {
  const c = { ...config, ...props };
  const badge = c.badge || "The journal";
  const heading = c.heading || "Stories from the workshop";
  const subheading = c.subheading || "";
  const Heading = headingLevel;

  return (
    <section className="bg-paper">
      <div className="pl-container pt-14 pb-12 md:pt-20 md:pb-16">
        <div className="flex flex-col gap-6 border-b border-line pb-10 md:flex-row md:items-end md:justify-between md:pb-14">
          <div className="max-w-2xl">
            <p className="pl-eyebrow mb-5">{badge}</p>
            <Heading className="pl-display-xl text-ink">{heading}</Heading>
          </div>
          {subheading && <p className="max-w-[44ch] font-[family-name:var(--font-ui)] text-[15px] leading-relaxed text-ink-soft md:text-right">{subheading}</p>}
        </div>
      </div>
    </section>
  );
}
