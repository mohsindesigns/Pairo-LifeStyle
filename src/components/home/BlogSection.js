"use client";

// Journal (blog_grid): three editorial stories, image on top, category, serif title, date. On phones the cards scroll
// sideways. Posts come from the server (siteData._homeBlogs) on first paint, then the latest list from /api/blogs.
import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { SectionHeader } from "@/components/storefront/ui";
import { useSiteData } from "@/context/SiteContext";
import { calmCase, imageSrc } from "./homeUtils";

function JournalCard({ post }) {
  return (
    <Link href={`/blog/${post.slug}`} className="group block">
      <div className="relative aspect-[4/3] overflow-hidden bg-bone">
        {post.image && <Image src={post.image} alt={post.title} fill sizes="(max-width: 768px) 80vw, 33vw" className="object-cover pl-img-zoom" />}
      </div>
      <div className="pt-5">
        {post.category && <p className="pl-eyebrow mb-3">{post.category}</p>}
        <h3 className="pl-display-s text-ink line-clamp-2 group-hover:text-saddle transition-colors">{post.title}</h3>
        <p className="mt-3 font-[family-name:var(--font-ui)] text-[12px] text-stone">{post.date}</p>
      </div>
    </Link>
  );
}

export default function BlogSection({ title, label, limit, headingLevel = "h2" }) {
  const siteData = useSiteData();
  const serverBlogs = Array.isArray(siteData?._homeBlogs) ? siteData._homeBlogs : [];
  const count = Math.min(Number(limit) || 3, 6);
  const [blogs, setBlogs] = useState(serverBlogs.slice(0, count));

  useEffect(() => {
    let live = true;
    fetch(`/api/blogs?limit=${count}`)
      .then((res) => res.json())
      .then((data) => { if (live && Array.isArray(data) && data.length) setBlogs(data.slice(0, count)); })
      .catch(() => {});
    return () => { live = false; };
  }, [count]);

  const posts = blogs.map((b) => ({
    id: b._id,
    title: b.title,
    slug: b.slug,
    image: imageSrc(b.image),
    category: b.category,
    // UTC so the server and the browser print the same date (no hydration mismatch)
    date: b.createdAt ? new Date(b.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "",
  }));
  if (posts.length === 0) return null;

  return (
    <section className="pl-section">
      <div className="pl-container">
        <SectionHeader
          eyebrow={calmCase(label || siteData?.blogs?.label || "Journal")}
          title={calmCase(title || siteData?.blogs?.title || "From the journal")}
          href="/blog"
          linkLabel="All stories"
          as={headingLevel}
        />
        <div className="-mx-5 md:mx-0 flex md:grid md:grid-cols-3 gap-4 md:gap-8 overflow-x-auto md:overflow-visible snap-x snap-mandatory scroll-px-5 px-5 md:px-0 scrollbar-hide">
          {posts.map((post) => (
            <div key={post.id} className="w-[80vw] sm:w-[55vw] md:w-auto shrink-0 snap-start">
              <JournalCard post={post} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
