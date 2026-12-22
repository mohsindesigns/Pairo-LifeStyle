// About: the atelier in pictures — an asymmetric editorial grid on a dark band.
import { displayCase } from "./_shared";

export default function StudioGallery({
  label = "The atelier",
  title = "Where ideas take shape",
  images = [
    { url: "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&q=80" },
    { url: "https://images.unsplash.com/photo-1581092160562-40aa08e78837?auto=format&fit=crop&q=80" },
    { url: "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&q=80" },
  ],
  headingLevel = "h2",
}) {
  const Heading = headingLevel;
  const list = (images || []).filter((i) => i?.url).slice(0, 6);
  // Editorial rhythm on desktop: a tall first picture, then the rest in a column grid.
  // With 4 pictures the last one takes the whole second row beside the first, so the grid has no hole.
  const span = (i) =>
    i === 0
      ? "md:col-span-6 md:row-span-2 aspect-[4/5] md:aspect-auto"
      : list.length === 4 && i === 3
        ? "col-span-2 md:col-span-6 aspect-[16/10]"
        : "md:col-span-3 aspect-[4/5]";
  return (
    <section className="pl-section bg-ink text-paper">
      <div className="pl-container">
        <div className="mb-12 md:mb-16 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            {label && <p className="pl-eyebrow mb-4 !text-paper/60">{label}</p>}
            <Heading className="pl-display-l text-paper max-w-[14ch]">{displayCase(title)}</Heading>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-5">
          {list.map((img, i) => (
            <figure key={i} className={`group relative overflow-hidden bg-ink-soft ${span(i)} ${i === 0 ? "col-span-2" : ""}`}>
              <img src={img.url} alt={img.alt || `${displayCase(title)}, photo ${i + 1}`} loading="lazy" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
