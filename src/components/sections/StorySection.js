// About: the philosophy block — a tall photo beside the story, then the craft points as numbered notes.
import { displayCase } from "./_shared";

export default function StorySection({
  label = "The journey",
  title = "Defining a new standard of quality",
  description = "Pairo was born from a simple observation: the world didn't need more products; it needed better ones. We focus on the intersection of intentional design and uncompromising quality.",
  image = "https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&q=80",
  features = [
    { title: "Pure materials", desc: "We source only the finest materials from certified partners." },
    { title: "Master craft", desc: "Every piece is overseen by artisans with decades of experience." },
  ],
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  return (
    <section className="pl-section bg-paper">
      <div className="pl-container grid items-center gap-12 lg:grid-cols-12 lg:gap-20">
        <div className="relative aspect-[4/5] overflow-hidden bg-bone lg:col-span-6">
          {image && <img src={image} alt={displayCase(title)} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
        </div>
        <div className="lg:col-span-6 lg:max-w-[560px]">
          {label && <p className="pl-eyebrow mb-5">{label}</p>}
          <Heading className="pl-display-l text-ink">{displayCase(title)}</Heading>
          {description && <p className="mt-7 font-[family-name:var(--font-ui)] text-[16px] md:text-[17px] leading-relaxed text-ink-soft">{description}</p>}
          {features?.length > 0 && (
            <ol className="mt-12 border-t border-line">
              {features.map((f, i) => (
                <li key={i} className="grid grid-cols-[48px_1fr] gap-4 border-b border-line py-7">
                  <span className="font-[family-name:var(--font-display)] text-[22px] leading-none text-brass">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <h3 className="font-[family-name:var(--font-ui)] text-[13px] font-medium uppercase tracking-[0.14em] text-ink">{displayCase(f.title)}</h3>
                    {f.desc && <p className="mt-2.5 font-[family-name:var(--font-ui)] text-[15px] leading-relaxed text-ink-soft">{f.desc}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
