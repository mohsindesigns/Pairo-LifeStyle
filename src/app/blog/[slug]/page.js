import { notFound } from "next/navigation";
import dbConnect from "@/lib/db";
import Blog from "@/models/Blog";
import Product from "@/models/Product";
import BlogDetailClient from "@/components/blog/BlogDetailClient";
import mongoose from "mongoose";
import { checkAndApplyRedirect } from "@/lib/redirect-resolver";
import { resolveSEOMetadata, escapeJsonLd } from "@/lib/seo-resolver";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  await dbConnect();
  
  const currentPath = `/blog/${slug}`;
  const post = await Blog.findOne({ slug, isDeleted: { $ne: true } }).lean();
  if (!post) {
    // Only follow a redirect when no live post exists at this URL, so a stale redirect can never hide a real post.
    await checkAndApplyRedirect(currentPath);
    return { title: 'Post Not Found' };
  }

  if (post.status === "Draft") {
    const { getServerSession } = await import("next-auth");
    const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.isStaff) {
      return {
        title: "Post Not Found",
        robots: {
          index: false,
          follow: false
        }
      };
    }
  }

  const { metadata } = await resolveSEOMetadata({
    entity: post,
    type: "blog",
    path: currentPath
  });

  return metadata;
}

export default async function BlogDetail({ params }) {
  const { slug } = await params;
  
  const currentPath = `/blog/${slug}`;

  await dbConnect();

  const post = await Blog.findOne({ slug, isDeleted: { $ne: true } }).lean();

  if (!post) {
    // Only follow a redirect when no live post exists at this URL (a stale redirect must not hide a real post).
    await checkAndApplyRedirect(currentPath);
    notFound();
  }

  if (post.status === "Draft") {
    const { getServerSession } = await import("next-auth");
    const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.isStaff) {
      notFound();
    }
  }

  // "Shop the story": the post's featured product first (unless "show featured product" is off), then pieces from its category, topped up with the newest
  // published products (4 in all), shown with the storefront ProductCard.
  const productBase = { status: "Published", isDeleted: { $ne: true } };
  let shopProducts = [];
  {
    if (post.featuredProductId && post.showFeaturedProduct !== false) {
      const dbProduct = await Product.findOne({
        $or: [
          { _id: mongoose.isValidObjectId(post.featuredProductId) ? post.featuredProductId : null },
          { slug: post.featuredProductId }
        ],
        ...productBase
      }).populate("categories").populate("primaryCategory").lean();
      if (dbProduct) shopProducts.push(dbProduct);
    }
    const catId = shopProducts[0]?.primaryCategory?._id;
    if (catId) {
      const sameCat = await Product.find({ ...productBase, _id: { $nin: shopProducts.map((p) => p._id) }, $or: [{ primaryCategory: catId }, { categories: catId }] })
        .populate("categories").populate("primaryCategory").sort({ createdAt: -1 }).limit(4 - shopProducts.length).lean();
      shopProducts = [...shopProducts, ...sameCat];
    }
    if (shopProducts.length < 4) {
      const more = await Product.find({ ...productBase, _id: { $nin: shopProducts.map((p) => p._id) } })
        .populate("categories").populate("primaryCategory").sort({ createdAt: -1 }).limit(4 - shopProducts.length).lean();
      shopProducts = [...shopProducts, ...more];
    }
  }

  const latestPosts = await Blog.find({
    slug: { $ne: slug },
    status: 'Published',
    isDeleted: { $ne: true }
  }).limit(6).sort({ publishedAt: -1, createdAt: -1 }).lean();

  // Sanitize for client to ensure only plain objects are passed
  const { getAltTextMap } = await import("@/lib/mediaUsage");
  const postAltMap = post?.image ? await getAltTextMap([post.image]) : {};
  const serializedPost = {
    ...JSON.parse(JSON.stringify(post)),
    imageAlts: postAltMap
  };
  const serializedPosts = JSON.parse(JSON.stringify(latestPosts)).map(p => ({
    ...p,
    id: p._id,
    date: new Date(p.publishedAt || p.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  }));

  const postDate = new Date(post.publishedAt || post.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  const { structuredData } = await resolveSEOMetadata({
    entity: post,
    type: "blog",
    path: currentPath
  });

  return (
    <>
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: escapeJsonLd(structuredData) }}
        />
      )}
      <BlogDetailClient
        post={serializedPost}
        posts={serializedPosts}
        shopProducts={JSON.parse(JSON.stringify(shopProducts))}
        postDate={postDate}
      />
    </>
  );
}
