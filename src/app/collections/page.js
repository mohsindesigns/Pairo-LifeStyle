import Link from "next/link";
import dbConnect from "@/lib/db";
import Category from "@/models/Category";
import Product from "@/models/Product";
import Page from "@/models/Page";
import { ChevronRight, ArrowRight } from "lucide-react";
import { resolveSEOMetadata } from "@/lib/seo-resolver";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  await dbConnect();
  const page = await Page.findOne({ slug: "collections", isDeleted: { $ne: true } }).lean();
  const { metadata } = await resolveSEOMetadata({
    entity: page || {},
    type: "page",
    fallbackTitle: "Collections | Pairo Store",
    fallbackDesc: "Browse all Pairo collections — premium shearling and leather jackets crafted for modern wear.",
    path: "/collections"
  });
  return metadata;
}

/** One collection tile: a large photo with the name over it (Men, Women), or a 4:5 photo with the name below. */
function CollectionTile({ cat, count = 0, large = false }) {
  const img = (large && cat.banner) || cat.image;
  return (
    <Link href={`/collections/${cat.slug}`} className="group block">
      <div className={`relative w-full overflow-hidden bg-bone ${large ? "aspect-[4/5] md:aspect-[5/4]" : "aspect-[4/5]"}`}>
        {img ? (
          <img src={img} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center font-[family-name:var(--font-display)] text-7xl text-ink/15">{cat.name.charAt(0)}</span>
        )}
        {large && <div className="absolute inset-0 bg-gradient-to-t from-ink/65 via-ink/5 to-transparent" aria-hidden="true" />}
        {large && (
          <div className="absolute inset-x-0 bottom-0 p-6 md:p-10 text-paper">
            <p className="pl-display-l">{cat.name}</p>
            <span className="mt-4 inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] underline underline-offset-[6px] decoration-paper/40 group-hover:decoration-paper transition-colors">
              Shop {cat.name}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
        )}
      </div>
      {!large && (
        <div className="mt-4 flex items-baseline justify-between gap-3">
          <p className="font-[family-name:var(--font-display)] text-[22px] md:text-[24px] leading-tight text-ink">{cat.name}</p>
          {count > 0 && <span className="shrink-0 font-[family-name:var(--font-ui)] text-[12px] text-stone">{count}</span>}
        </div>
      )}
    </Link>
  );
}

export default async function CollectionsPage() {
  await dbConnect();

  const [categories, counts] = await Promise.all([
    Category.find({
      status: "Published",
      isDeleted: { $in: [false, null] },
      type: "product",
    })
      .select("name slug image banner")
      .sort({ name: 1 })
      .lean(),
    Product.aggregate([
      { $match: { isDeleted: false, status: "Published" } },
      { $unwind: "$categories" },
      { $group: { _id: "$categories", count: { $sum: 1 } } },
    ]).catch(() => []),
  ]);
  const countOf = Object.fromEntries(counts.filter((c) => c._id).map((c) => [String(c._id), c.count]));

  // Men and Women lead as two large tiles (one-word slugs); every other collection follows in the grid.
  const featured = categories.filter((c) => /^[a-z]+$/i.test(c.slug || "")).slice(0, 2);
  const rest = categories.filter((c) => !featured.includes(c));

  return (
    <div className="min-h-screen bg-paper text-ink">
      <section className="pl-container pt-10 md:pt-16 pb-10 md:pb-16">
        <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] text-stone">
          <Link href="/" className="hover:text-ink transition-colors">Home</Link>
          <ChevronRight className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
          <span className="text-ink">Collections</span>
        </nav>
        <div className="grid gap-6 md:grid-cols-12 md:items-end">
          <h1 className="pl-display-l md:col-span-7">Collections</h1>
          <p className="pl-body md:col-span-5 max-w-md">
            Leather jackets, shearling and coats, cut and finished by hand. Plus the pieces worn on screen, made the same way.
          </p>
        </div>
      </section>

      {categories.length === 0 ? (
        <div className="pl-container pb-24">
          <div className="flex flex-col items-center justify-center py-28 text-center border border-line">
            <p className="pl-display-m mb-3">No collections yet</p>
            <p className="pl-body">Check back soon.</p>
          </div>
        </div>
      ) : (
        <div className="pl-container pb-20 md:pb-28">
          {featured.length > 0 && (
            <div className="grid gap-4 md:gap-6 md:grid-cols-2 mb-14 md:mb-20">
              {featured.map((cat) => <CollectionTile key={String(cat._id)} cat={cat} large />)}
            </div>
          )}
          {rest.length > 0 && (
            <>
              <p className="pl-eyebrow mb-8">All collections</p>
              <div className="grid grid-cols-2 lg:grid-cols-3 min-[1440px]:grid-cols-4 gap-x-4 md:gap-x-6 gap-y-10 md:gap-y-14">
                {rest.map((cat) => <CollectionTile key={String(cat._id)} cat={cat} count={countOf[String(cat._id)] || 0} />)}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
