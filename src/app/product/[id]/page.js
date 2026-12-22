import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import "@/models/Category";
import "@/models/SizeChart";
import ClientTabSystem from "@/components/product/ClientTabSystem";
import ProductMainSection from "@/components/product/ProductMainSection";
import ProductProcessSection from "@/components/product/ProductProcessSection";
import { checkAndApplyRedirect } from "@/lib/redirect-resolver";
import { resolveSEOMetadata, escapeJsonLd } from "@/lib/seo-resolver";
import { sanitizeRichHtml } from "@/lib/sanitize";
import Review from "@/models/Review";
import mongoose from "mongoose";
import { permanentRedirect, notFound } from "next/navigation";
import { getCategoryUrl } from "@/lib/routes";
import Accordion from "@/components/storefront/product/Accordion";
import RelatedProducts from "@/components/storefront/product/RelatedProducts";
import { productRichHtml, hasText } from "@/components/storefront/product/richText";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const paramId = resolvedParams.id;

  const currentPath = `/product/${paramId}`;
  await checkAndApplyRedirect(currentPath);

  await dbConnect();

  const isMongoId = mongoose.isValidObjectId(paramId);
  const queryOr = [
    { slug: paramId }
  ];
  if (/^\d+$/.test(paramId)) {
    queryOr.push({ id: parseInt(paramId) });
  }
  if (isMongoId) {
    queryOr.push({ _id: paramId });
  }

  const product = await Product.findOne({
    $or: queryOr,
    isDeleted: { $ne: true }
  }).populate({
    path: 'categories',
    populate: { path: 'sizeChart' }
  }).populate({
    path: 'primaryCategory',
    populate: { path: 'sizeChart' }
  }).populate('sizeChart').lean();

  if (!product) return { title: "Product Not Found" };

  const { getServerSession } = await import("next-auth");
  const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
  const session = await getServerSession(authOptions);

  if (product.status === "Draft") {
    if (!session || !session.user?.isStaff) {
      return {
        title: "Product Not Found",
        robots: {
          index: false,
          follow: false
        }
      };
    }
  }

  if (product.slug !== paramId) {
    const paramsQuery = new URLSearchParams(resolvedSearchParams);
    const queryString = paramsQuery.toString();
    const destUrl = queryString ? `/product/${product.slug}?${queryString}` : `/product/${product.slug}`;
    permanentRedirect(destUrl);
  }

  const reviews = await Review.find({
    productId: product._id,
    status: "Approved",
    isDeleted: { $ne: true }
  }).limit(5).lean();

  const { metadata } = await resolveSEOMetadata({
    entity: product,
    type: "product",
    path: currentPath,
    reviews
  });

  return metadata;
}

export default async function ProductDetailPage({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const paramId = resolvedParams.id;

  const currentPath = `/product/${paramId}`;
  await checkAndApplyRedirect(currentPath);

  await dbConnect();

  const isMongoId = mongoose.isValidObjectId(paramId);
  const queryOr = [
    { slug: paramId }
  ];
  if (/^\d+$/.test(paramId)) {
    queryOr.push({ id: parseInt(paramId) });
  }
  if (isMongoId) {
    queryOr.push({ _id: paramId });
  }

  const product = await Product.findOne({
    $or: queryOr,
    isDeleted: { $ne: true }
  })
    .populate({
      path: 'categories',
      populate: { path: 'sizeChart' }
    })
    .populate({
      path: 'primaryCategory',
      populate: { path: 'sizeChart' }
    })
    .populate('sizeChart')
    .lean();

  if (!product) {
    notFound();
  }

  const { getServerSession } = await import("next-auth");
  const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");
  const session = await getServerSession(authOptions);

  if (product.status === "Draft") {
    if (!session || !session.user?.isStaff) {
      notFound();
    }
  }

  if (product.slug !== paramId) {
    const paramsQuery = new URLSearchParams(resolvedSearchParams);
    const queryString = paramsQuery.toString();
    const destUrl = queryString ? `/product/${product.slug}?${queryString}` : `/product/${product.slug}`;
    permanentRedirect(destUrl);
  }

  // Get primary category info for breadcrumbs
  // Only use populated objects (have .slug/.name). If populate didn't resolve (deleted cat), skip to next.
  const primaryCategory = (() => {
    const candidate = product.primaryCategory || (product.categories && product.categories[0]);
    if (candidate && typeof candidate === 'object' && candidate.slug && candidate.name) return candidate;
    // Try the rest of categories[] if first was unpopulated
    if (product.categories) {
      for (const cat of product.categories) {
        if (cat && typeof cat === 'object' && cat.slug && cat.name) return cat;
      }
    }
    return null;
  })();

  const { getAltTextMap } = await import("@/lib/mediaUsage");
  const allUrls = [
    ...(product.images || []),
    product.image,
    ...(product.variantCombinations || []).map(v => v.image)
  ].filter(Boolean);

  // Related = same category first (never the product itself), topped up with other published products.
  const relatedBase = { isDeleted: { $ne: true }, status: 'Published' };
  const relatedCatId = product.primaryCategory?._id || product.primaryCategory;
  let relatedProducts = relatedCatId
    ? await Product.find({ ...relatedBase, _id: { $ne: product._id }, $or: [{ primaryCategory: relatedCatId }, { categories: relatedCatId }] })
        .populate('categories').populate('primaryCategory').limit(4).lean()
    : [];
  if (relatedProducts.length < 4) {
    const more = await Product.find({ ...relatedBase, _id: { $nin: [product._id, ...relatedProducts.map((r) => r._id)] } })
      .populate('categories').populate('primaryCategory').limit(4 - relatedProducts.length).lean();
    relatedProducts = [...relatedProducts, ...more];
  }

  relatedProducts.forEach(rp => {
    allUrls.push(...(rp.images || []), rp.image);
  });

  const altMap = await getAltTextMap(allUrls);
  product.imageAlts = altMap;
  relatedProducts.forEach(rp => {
    rp.imageAlts = altMap;
  });

  const sanitizedProduct = JSON.parse(JSON.stringify(product));
  const sanitizedRelated = JSON.parse(JSON.stringify(relatedProducts));

  const reviews = await Review.find({
    productId: product._id,
    status: "Approved",
    isDeleted: { $ne: true }
  }).limit(5).lean();

  const { structuredData } = await resolveSEOMetadata({
    entity: product,
    type: "product",
    path: currentPath,
    reviews
  });

  // Best approved review with real text: featured first, then highest rating
  const topReviewDoc = [...reviews]
    .filter((r) => r.comment && r.comment.trim())
    .sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0) || b.rating - a.rating)[0];
  const topReview = topReviewDoc
    ? {
        rating: topReviewDoc.rating,
        comment: topReviewDoc.comment.trim().slice(0, 220),
        customerName: topReviewDoc.customerName,
        verifiedPurchase: !!topReviewDoc.verifiedPurchase,
      }
    : null;

  const descriptionHtml = productRichHtml(product.description);
  const narrativeHtml = product.narrative?.content ? sanitizeRichHtml(product.narrative.content).replace(/\n/g, "<br/>") : "";
  const faqs = (product.faqs || []).filter((f) => f?.question && f?.answer);

  return (
    <div className="bg-paper text-ink min-h-screen">
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: escapeJsonLd(structuredData) }}
        />
      )}

      <div className="pl-container pt-4 md:pt-8 pb-16 lg:pb-24">
        <ProductMainSection product={sanitizedProduct} topReview={topReview} category={primaryCategory ? { name: primaryCategory.name, slug: primaryCategory.slug } : null} />
      </div>

      {/* The long description, in reading width, beside its label */}
      {(hasText(descriptionHtml) || narrativeHtml || faqs.length > 0) && (
        <section className="pl-section border-t border-line" aria-label="About this piece">
          <div className="pl-container grid lg:grid-cols-12 gap-8 lg:gap-10">
            <div className="lg:col-span-4">
              <p className="pl-eyebrow lg:sticky lg:top-28">About this piece</p>
            </div>
            <div className="lg:col-span-8 min-w-0 space-y-16">
              {hasText(descriptionHtml) && (
                <div
                  className="pl-prose [&>*:first-child]:mt-0 [&_li>p]:m-0 [&_img]:my-6 [&_img]:w-full [&_img]:h-auto"
                  dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                />
              )}

              {narrativeHtml && (
                <figure className="max-w-[68ch] border-t border-line pt-10">
                  <p className="pl-eyebrow mb-5">{product.narrative.title || "The story"}</p>
                  <div className="font-[family-name:var(--font-display)] text-[22px] md:text-[26px] leading-[1.35] text-ink" dangerouslySetInnerHTML={{ __html: narrativeHtml }} />
                </figure>
              )}

              {faqs.length > 0 && (
                <div className="max-w-[68ch]">
                  <h2 className="pl-display-s text-ink mb-4">Questions about this piece</h2>
                  <div className="border-t border-line">
                    {faqs.map((f, i) => (
                      <Accordion key={i} title={f.question}>
                        <div className="pl-prose text-[14px]" dangerouslySetInnerHTML={{ __html: productRichHtml(f.answer) }} />
                      </Accordion>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* How it is made: the craft band */}
      <ProductProcessSection />

      {/* Reviews and questions */}
      <ClientTabSystem product={sanitizedProduct} />

      <RelatedProducts products={sanitizedRelated} href={primaryCategory ? getCategoryUrl(primaryCategory) : "/shop"} />
    </div>
  );
}
