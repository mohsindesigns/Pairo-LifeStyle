import Link from "next/link";
import { ArrowRight } from "lucide-react";
import dbConnect from "@/lib/db";
import Blog from "@/models/Blog";
import { resolveSEOMetadata, escapeJsonLd } from "@/lib/seo-resolver";
import Page from "@/models/Page";
import BlogNewsletterForm from "./BlogNewsletterForm";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  await dbConnect();
  const page = await Page.findOne({ slug: "blog", isDeleted: { $ne: true } }).lean();
  const { metadata } = await resolveSEOMetadata({
    entity: page || {},
    type: "page",
    fallbackTitle: "Journal | Pairo Editorial",
    fallbackDesc: "Explore the stories, craftsmanship, and heritage behind Pairo's archival shearling collection.",
    path: "/blog"
  });
  return metadata;
}

// ── Cards ──────────────────────────────────────────────────────────────────
const Meta = ({ post, light = false }) => {
  const showCategory = post.category && post.category.trim() && post.category.toLowerCase() !== "uncategorized";
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-[family-name:var(--font-ui)] text-[12px] ${light ? "text-paper/75" : "text-stone"}`}>
      {showCategory && <span className="uppercase tracking-[0.14em] text-[11px]">{post.category}</span>}
      {showCategory && <span aria-hidden="true">·</span>}
      <time dateTime={post.iso}>{post.date}</time>
    </p>
  );
};

// The newest story: a large photo with the title beside it.
const LeadStory = ({ post }) => (
  <Link href={`/blog/${post.slug}`} className="group grid items-center gap-8 md:grid-cols-12 md:gap-12">
    <div className="relative aspect-[4/3] overflow-hidden bg-bone md:col-span-7">
      {post.image && <img src={post.image} alt={post.title} className="absolute inset-0 h-full w-full object-cover pl-img-zoom" fetchPriority="high" />}
    </div>
    <div className="md:col-span-5">
      <p className="pl-eyebrow mb-5">Latest story</p>
      <h2 className="pl-display-l text-ink transition-colors group-hover:text-ink-soft">{post.title}</h2>
      {post.excerpt && <p className="mt-6 line-clamp-4 font-[family-name:var(--font-ui)] text-[16px] leading-relaxed text-ink-soft">{post.excerpt}</p>}
      <div className="mt-6"><Meta post={post} /></div>
      <span className="pl-link mt-8 inline-flex items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] font-medium text-ink">
        Read the story <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" strokeWidth={1.5} />
      </span>
    </div>
  </Link>
);

const BlogCard = ({ post }) => (
  <Link href={`/blog/${post.slug}`} className="group block">
    <article>
      <div className="relative aspect-[3/2] overflow-hidden bg-bone">
        {post.image && <img src={post.image} alt={post.title} loading="lazy" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />}
      </div>
      <div className="mt-5"><Meta post={post} /></div>
      <h3 className="mt-3 font-[family-name:var(--font-display)] text-[24px] leading-[1.15] text-ink transition-colors group-hover:text-ink-soft md:text-[26px]">
        {post.title}
      </h3>
      {post.excerpt && <p className="mt-3 line-clamp-2 font-[family-name:var(--font-ui)] text-[14px] leading-relaxed text-ink-soft">{post.excerpt}</p>}
    </article>
  </Link>
);

export default async function BlogArchive() {
  await dbConnect();

  const [dbBlogs, page] = await Promise.all([
    Blog.find({
      status: "Published",
      isDeleted: { $ne: true }
    }).sort({ publishedAt: -1, createdAt: -1 }).lean(),
    Page.findOne({ slug: "blog", status: "Published", isDeleted: { $ne: true } }).lean()
  ]);

  const posts = dbBlogs.map(b => {
    const when = new Date(b.publishedAt || b.createdAt);
    return {
      id: b._id.toString(),
      title: b.title,
      slug: b.slug,
      image: b.image,
      category: b.category,
      excerpt: (b.excerpt || b.seo?.description || "").trim(),
      iso: when.toISOString(),
      date: when.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    };
  });
  const [lead, ...rest] = posts;

  // Hero config from admin page builder
  const heroSection = page?.sections?.find(s => s.type === "blog_hero");
  const badge       = heroSection?.config?.badge        || "The journal";
  const heading     = heroSection?.config?.heading      || "Stories from the workshop";
  const subheading  = heroSection?.config?.subheading   || "";

  const { structuredData } = await resolveSEOMetadata({
    entity: page || {},
    type: "page",
    fallbackTitle: "Journal | Pairo Editorial",
    fallbackDesc: "Explore the stories, craftsmanship, and heritage behind Pairo's archival shearling collection.",
    path: "/blog"
  });

  return (
    <div className="min-h-screen bg-paper text-ink">
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: escapeJsonLd(structuredData) }}
        />
      )}

      {/* ── Header ──────────────────────────────────────── */}
      <header className="pl-container pt-14 pb-12 md:pt-20 md:pb-16">
        <div className="flex flex-col gap-6 border-b border-line pb-10 md:flex-row md:items-end md:justify-between md:pb-14">
          <div className="max-w-2xl">
            <p className="pl-eyebrow mb-5">{badge}</p>
            <h1 className="pl-display-xl text-ink">{heading}</h1>
          </div>
          {subheading && <p className="max-w-[44ch] font-[family-name:var(--font-ui)] text-[15px] leading-relaxed text-ink-soft md:text-right">{subheading}</p>}
        </div>
      </header>

      {/* ── Stories ─────────────────────────────────────── */}
      <section className="pl-container pb-24 md:pb-32">
        {posts.length === 0 ? (
          <p className="border-t border-line py-20 text-center font-[family-name:var(--font-ui)] text-[15px] text-stone">
            No stories published yet.
          </p>
        ) : (
          <>
            <LeadStory post={lead} />
            {rest.length > 0 && (
              <div className="mt-20 grid grid-cols-1 gap-x-8 gap-y-14 border-t border-line pt-14 sm:grid-cols-2 md:mt-28 md:pt-20 lg:grid-cols-3">
                {rest.map(post => (
                  <BlogCard key={post.id} post={post} />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* ── Newsletter ──────────────────────────────────── */}
      <section className="bg-ink text-paper">
        <div className="pl-container grid gap-10 py-20 md:grid-cols-2 md:items-end md:py-28">
          <div>
            <p className="pl-eyebrow mb-5 !text-paper/60">The letter</p>
            <h2 className="pl-display-m max-w-[18ch] text-paper">New stories and first look at new pieces, by email.</h2>
          </div>
          <BlogNewsletterForm dark />
        </div>
      </section>
    </div>
  );
}
