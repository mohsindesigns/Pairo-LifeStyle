// About: the quality promise — split layout, photo on one side, promise and proof points on bone.
import { displayCase } from "./_shared";

export default function PromiseSection({
  label = "Our promise",
  title = "Uncompromising quality",
  description = "We believe luxury should last. Every decision we make is guided by a commitment to longevity and responsibility.",
  image = "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&q=80",
  items = [
    { title: "Longevity first", desc: "Designed to endure seasons and trends, built with materials that age with grace." },
    { title: "Ethical craft", desc: "Fair wages and safe conditions for every hand that touches our products." },
  ],
  stats = [],
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  return (
    <section className="bg-bone">
      <div className="grid lg:grid-cols-2">
        <div className="relative min-h-[420px] lg:min-h-[760px] overflow-hidden bg-sand">
          {image && <img src={image} alt={displayCase(title)} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
        </div>
        <div className="flex items-center px-5 py-16 md:px-16 lg:px-20 lg:py-24">
          <div className="max-w-[560px]">
            {label && <p className="pl-eyebrow mb-5">{label}</p>}
            <Heading className="pl-display-l text-ink">{displayCase(title)}</Heading>
            {description && <p className="mt-7 font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft">{description}</p>}
            {items?.length > 0 && (
              <div className="mt-12 grid gap-8 sm:grid-cols-2">
                {items.map((item, i) => (
                  <div key={i} className="border-t border-ink/15 pt-5">
                    <h3 className="font-[family-name:var(--font-ui)] text-[13px] font-medium uppercase tracking-[0.14em] text-ink">{displayCase(item.title)}</h3>
                    {item.desc && <p className="mt-2.5 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-ink-soft">{item.desc}</p>}
                  </div>
                ))}
              </div>
            )}
            {stats?.length > 0 && (
              <dl className="mt-12 grid grid-cols-2 gap-x-8 gap-y-6 border-t border-ink/15 pt-8 sm:grid-cols-3">
                {stats.map((s, i) => (
                  <div key={i}>
                    <dt className="pl-eyebrow">{s.label}</dt>
                    <dd className="mt-2 font-[family-name:var(--font-display)] text-[26px] leading-tight text-ink">{displayCase(s.value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
