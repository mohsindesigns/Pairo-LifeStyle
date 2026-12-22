import Product from "@/models/Product";
import Category from "@/models/Category";
import Blog from "@/models/Blog";

// Fields the storefront cards, size modal, cart and GA events actually read.
// Sending whole product docs (descriptions, FAQs, SEO, size charts, populated
// categories with their own long HTML) made the homepage RSC payload ~4MB.
const CARD_FIELDS = [
  '_id', 'id', 'name', 'title', 'slug', 'sku', 'price', 'compareAtPrice', 'oldPrice',
  'image', 'image2', 'images', 'transparentImage', 'productType', 'rating', 'reviewCount', 'attributes',
  'variants', 'variantCombinations', 'madeToMeasure', 'corporateGifting', 'weight',
  'currency', 'collections', 'status', 'isDeleted', 'stock', 'manageStock', 'availabilityStatus',
];

function slimCategory(c) {
  if (!c || typeof c !== 'object') return c;
  return { _id: c._id, name: c.name, slug: c.slug };
}

function slimProduct(p, altMap = {}) {
  const out = {};
  for (const k of CARD_FIELDS) if (p[k] !== undefined) out[k] = p[k];
  if (Array.isArray(p.categories)) out.categories = p.categories.map(slimCategory);
  if (p.primaryCategory) out.primaryCategory = slimCategory(p.primaryCategory);
  const imageAlts = {};
  for (const url of [...(p.images || []), p.image, p.image2]) {
    if (url && altMap[url]) imageAlts[url] = altMap[url];
  }
  out.imageAlts = imageAlts;
  return out;
}

export async function resolvePageSections(sections) {
  const resolvedSections = await Promise.all(sections.map(async (section) => {
    const config = { ...(section.config || {}) };
    
    try {
      // Resolve Product Grid Data
      if (section.type === 'product_grid') {
        const query = { isDeleted: { $ne: true }, status: 'Published' };
        let products = [];

        if (config.showType === 'products' && config.productIds && config.productIds.length > 0) {
          const mongoose = require('mongoose');
          const productIdsOrSlugs = config.productIds;
          const orConditions = [];
          const objectIds = [];
          const slugs = [];

          productIdsOrSlugs.forEach(id => {
            if (mongoose.Types.ObjectId.isValid(id)) {
              objectIds.push(new mongoose.Types.ObjectId(id));
            } else {
              slugs.push(id);
            }
          });

          if (objectIds.length > 0) {
            orConditions.push({ _id: { $in: objectIds } });
          }
          if (slugs.length > 0) {
            orConditions.push({ slug: { $in: slugs } });
          }

          if (orConditions.length > 0) {
            query.$or = orConditions;
          } else {
            query._id = new mongoose.Types.ObjectId();
          }

          const rawProducts = await Product.find(query)
            .populate('categories')
            .populate('primaryCategory')
            .lean();

          products = productIdsOrSlugs.map(id => {
            if (!id) return null;
            const targetId = id.toString();
            return rawProducts.find(p => p._id.toString() === targetId || p.slug === targetId);
          }).filter(Boolean).slice(0, 16);
        } else {
          if (config.collectionId) {
            const mongoose = require('mongoose');
            let categoryId = config.collectionId;
            if (!mongoose.Types.ObjectId.isValid(categoryId)) {
              // Resolve slug to ObjectId
              const catDoc = await Category.findOne({ slug: categoryId, isDeleted: false });
              if (catDoc) {
                categoryId = catDoc._id;
              } else {
                categoryId = null;
              }
            }
            if (categoryId) {
              query.categories = categoryId;
            } else {
              // Force empty result if category doesn't exist
              query.categories = new mongoose.Types.ObjectId();
            }
          }

          const limitCount = Math.min(config.limit || 16, 16);
          products = await Product.find(query)
            .populate('categories')
            .populate('primaryCategory')
            .sort({ createdAt: -1 })
            .limit(limitCount)
            .lean();
        }
          
        const { getAltTextMap } = await import("@/lib/mediaUsage");
        const allUrls = [];
        products.forEach(p => {
          if (p.images) allUrls.push(...p.images);
          if (p.image) allUrls.push(p.image);
        });
        const altMap = await getAltTextMap(allUrls);
        const enriched = products.map(p => slimProduct(p, altMap));
          
        config.products = JSON.parse(JSON.stringify(enriched));
      }

      // Resolve Price Range Showcase Data
      if (section.type === 'price_range_showcase') {
        const { getAltTextMap } = await import("@/lib/mediaUsage");
        const perRange = Math.min(Number(config.productsPerRange) || 8, 16);
        const shuffleAll = config.shuffle !== 'no';
        const showCount = config.showCount !== 'no';
        const ranges = (Array.isArray(config.ranges) ? config.ranges : [])
          .filter((range) => range && range.visible !== 'no')
          .slice(0, 20);

        config.ranges = await Promise.all(ranges.map(async (range) => {
          const min = Number(range.minPrice) || 0;
          const hasMax = range.maxPrice !== '' && range.maxPrice !== null && range.maxPrice !== undefined && !Number.isNaN(Number(range.maxPrice));
          const max = hasMax ? Number(range.maxPrice) : null;
          const priceQuery = { $gte: min };
          if (max !== null) priceQuery.$lte = max;
          const baseQuery = { isDeleted: false, status: 'Published', price: priceQuery };

          // Filter by particular Category if chosen
          let categorySlug = null;
          if (range.category) {
            try {
              const mongoose = (await import("mongoose")).default;
              const Category = mongoose.models.Category || (await import("@/models/Category")).default;
              const catDoc = await Category.findById(range.category).lean().catch(() => null);
              if (catDoc) categorySlug = catDoc.slug;
            } catch {
              // Ignore
            }
            baseQuery.$or = [
              { categories: range.category },
              { primaryCategory: range.category },
              { category: range.category }
            ];
          }

          // Filter by particular Products if chosen
          if (Array.isArray(range.productIds) && range.productIds.length > 0) {
            baseQuery._id = { $in: range.productIds };
          }

          const sortKey = range.sort || 'shuffle';
          const randomize = sortKey === 'shuffle' && shuffleAll;
          const sortSpec = sortKey === 'price_asc' ? { price: 1 } : sortKey === 'price_desc' ? { price: -1 } : { createdAt: -1 };

          const [total, pool] = await Promise.all([
            showCount ? Product.countDocuments(baseQuery) : Promise.resolve(0),
            Product.find(baseQuery)
              .populate('categories')
              .populate('primaryCategory')
              .sort(sortSpec)
              .limit(randomize ? 60 : perRange)
              .lean(),
          ]);
          const picked = randomize
            ? [...pool].sort(() => Math.random() - 0.5).slice(0, perRange)
            : pool.slice(0, perRange);

          const altMap = await getAltTextMap(picked.flatMap((p) => [...(p.images || []), p.image].filter(Boolean)));
          return {
            label: range.label || '',
            badge: range.badge || '',
            minPrice: min,
            maxPrice: max,
            category: range.category || null,
            categorySlug: categorySlug || null,
            total,
            randomize,
            products: JSON.parse(JSON.stringify(picked.map((p) => slimProduct(p, altMap)))),
          };
        }));
      }

      // Resolve Banner Feature Data
      if (section.type === 'banner_feature') {
         if (config.productId) {
            const mongoose = require('mongoose');
            const query = { isDeleted: false, status: 'Published' };
            if (mongoose.Types.ObjectId.isValid(config.productId)) {
               query._id = config.productId;
            } else {
               query.slug = config.productId;
            }
            const product = await Product.findOne(query).populate('categories').populate('primaryCategory').lean();
            if (product) {
               const { getAltTextMap } = await import("@/lib/mediaUsage");
               const altMap = await getAltTextMap([...(product.images || []), product.image]);
               config.product = JSON.parse(JSON.stringify(slimProduct(product, altMap)));
            }
         }
         if (config.collectionId) {
            const mongoose = require('mongoose');
            const query = { isDeleted: false, status: 'Published' };
            if (mongoose.Types.ObjectId.isValid(config.collectionId)) {
               query._id = config.collectionId;
            } else {
               query.slug = config.collectionId;
            }
            const category = await Category.findOne(query).lean();
            if (category) {
               config.collectionId = category.slug;
            }
         }
      }

      // New Year sale: the live site-wide automatic coupon drives the "% off" and the countdown.
      if (section.type === 'new_year_sale') {
         const { getActiveAutoDiscount, publicAutoDiscount } = await import("@/lib/autoDiscount");
         const live = publicAutoDiscount(await getActiveAutoDiscount());
         config.liveDiscount = live ? JSON.parse(JSON.stringify(live)) : null;
      }

      // Testimonials from real customers (source "reviews"): approved 5-star reviews with a real comment, featured
      // first, then newest. Only a first name and initial and the product name leave the server.
      if (section.type === 'testimonials' && config.source === 'reviews') {
        const Review = (await import("@/models/Review")).default;
        const limit = Math.min(Math.max(Number(config.limit) || 8, 1), 12);
        const base = {
          status: 'Approved', rating: 5, isDeleted: { $ne: true }, shadowBanned: { $ne: true },
          $expr: { $gt: [{ $strLenCP: { $ifNull: ['$comment', ''] } }, 60] },
        };
        // Reviews of published jackets and coats first (this is a leather store), then any others to fill up.
        const outerwearIds = await Product.find({
          isDeleted: { $ne: true }, status: 'Published',
          name: { $regex: 'jacket|coat|leather|shearling|blazer', $options: 'i', $not: /santa|claus|christmas|grinch/i },
        }).distinct('_id');
        const findReviews = (extra, n) => Review.find({ ...base, ...extra }).sort({ isFeatured: -1, createdAt: -1 }).limit(n)
          .populate({ path: 'productId', select: 'name slug isDeleted status' })
          .select('customerName comment rating productId').lean();
        let rows = await findReviews({ productId: { $in: outerwearIds } }, limit);
        if (rows.length < limit) rows = rows.concat(await findReviews({ productId: { $nin: outerwearIds } }, limit - rows.length));
        const shortName = (n = '') => {
          const [first, last] = String(n).trim().split(/\s+/);
          return first ? `${first}${last ? ` ${last[0].toUpperCase()}.` : ''}` : 'Customer';
        };
        const reviews = rows.map((r) => {
          const p = r.productId && !r.productId.isDeleted && r.productId.status === 'Published' ? r.productId : null;
          return { name: shortName(r.customerName), text: r.comment.trim(), rating: r.rating, productName: p?.name || '', productHref: p?.slug ? `/product/${p.slug}` : '' };
        });
        if (reviews.length) config.reviews = reviews;
      }

      // Resolve Category Showcase Data
      if (section.type === 'category_showcase') {
        let categories = [];
        if (config.categoryIds?.length > 0) {
          const mongoose = require('mongoose');
          const objectIds = [];
          const slugs = [];
          config.categoryIds.forEach(id => {
            if (mongoose.Types.ObjectId.isValid(id)) {
              objectIds.push(new mongoose.Types.ObjectId(id));
            } else if (id) {
              slugs.push(id);
            }
          });

          categories = await Category.find({
            $or: [
              { _id: { $in: objectIds } },
              { slug: { $in: slugs } }
            ],
            isDeleted: { $ne: true },
            status: 'Published'
          }).lean();
        }
        // Fallback to active categories if none selected or if all selected are unpublished/deleted
        if (categories.length === 0) {
          categories = await Category.find({ isDeleted: false, status: 'Published' }).limit(3).lean();
        }

        // Enrich categories with imageAlts
        const { getAltTextMap } = await import("@/lib/mediaUsage");
        const categoryUrls = categories.map(c => c.image).filter(Boolean);
        const altMap = await getAltTextMap(categoryUrls);
        const enrichedCategories = categories.map(c => ({
          _id: c._id,
          name: c.name,
          slug: c.slug,
          image: c.image,
          showBannerOverlay: c.showBannerOverlay,
          imageAlts: c.image && altMap[c.image] ? { [c.image]: altMap[c.image] } : {},
        }));

        config.categories = JSON.parse(JSON.stringify(enrichedCategories));
      }

    } catch (err) {
      console.error(`Error resolving data for section ${section.type}:`, err);
    }

    return { ...section.toObject ? section.toObject() : section, config };
  }));

  return resolvedSections;
}
