// "You may also like" on the product page: the shared ProductCard, 2 across on phones (a sideways rail when there are
// more than 2), 4 across from desktop.
import ProductCard from "@/components/home/ProductCard";
import { SectionHeader } from "@/components/storefront/ui";

export default function RelatedProducts({ products = [], href, title = "You may also like" }) {
  if (!products.length) return null;
  return (
    <section className="pl-section border-t border-line" aria-labelledby="related-title">
      <div className="pl-container">
        <SectionHeader eyebrow="More to discover" title={<span id="related-title">{title}</span>} href={href} linkLabel="Shop the collection" />
        <div className="-mx-5 px-5 md:mx-0 md:px-0 overflow-x-auto md:overflow-visible snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <ul className="grid grid-flow-col auto-cols-[46%] md:grid-flow-row md:auto-cols-auto md:grid-cols-4 gap-x-3 md:gap-x-6 gap-y-10">
            {products.map((p) => (
              <li key={p._id} className="snap-start min-w-0">
                <ProductCard product={p} listName="Related products" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
