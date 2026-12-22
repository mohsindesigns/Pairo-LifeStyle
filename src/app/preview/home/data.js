// Data for the LOCAL homepage design previews (/preview/home and /preview/home-2).
// Everything shown comes from the store's own data: products, prices, categories, reviews, posts, menu, sale.
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Review from "@/models/Review";
import Category from "@/models/Category";
import Blog from "@/models/Blog";
import Page from "@/models/Page";
import SiteConfig from "@/models/SiteConfig";
import { getProductsForShop } from "@/lib/products-server";
import { getProductUrl } from "@/lib/routes";


const NOVELTY = /santa|claus|christmas|grinch|elf|costume|hoodie|pajama|night suit|gta|jingle|heist|duval|lucia|cotton|denim|puffer|red one/i;
// Homepage reviews should read as clear praise: skip hedged or off-topic ones.
const LUKEWARM = /\bbut\b|however|would have|expected|satisf|interesting|decent|\bokay\b|\bok\b|costume|santa|christmas|halloween|took .* longer|delay/i;
const LEATHER = /leather|shearling|sheepskin|suede|aviator|b3/i;

const CATEGORY_TILES = [
  { label: "Men's leather", slug: "men-leather-jackets", image: "/uploads/1783949788760-mens-leather-jackets.webp" },
  { label: "Women's leather", slug: "women-leather-jackets", image: "/uploads/1784202787046-women-s-leather-jackets.webp" },
  { label: "Men's shearling", slug: "men-shearling-jackets", image: "/uploads/1784035442263-mens-shearling-jackets.webp" },
  { label: "Women's shearling", slug: "women-shearling-jackets", image: "/uploads/1786024571810-womens-shearling-jackets.webp" },
  { label: "Biker jackets", slug: "men-biker-jackets", image: "/uploads/1783949788755-mens-biker-jackets.webp" },
  { label: "Women's biker", slug: "women-biker-jackets", image: "/uploads/1786021069659-women-biker-jackets.webp" },
  { label: "Bomber jackets", slug: "men-bomber-jackets", image: "/uploads/1784032693490-mens-bomber-jackets.webp" },
  { label: "Women's bomber", slug: "women-bomber-jackets", image: "/uploads/1786021367252-women-bomber-jackets.webp" },
  { label: "Coats", slug: "women-coat", image: "/uploads/1786024796376-womens-coat.webp" },
  { label: "Vests", slug: "men-vests", image: "/uploads/1784131257554-mens-leather-vest.webp" },
];

// Slide 0 is the sale slide: its words come from the live sale (StoreHome); without a sale it is skipped.
const SLIDES = [
  { image: "/uploads/1796321403986-new-year-sale.webp", alt: "A man and a woman in leather jackets", position: "70% 30%", kicker: "", title: "", text: "", label: "Sale",
    ctas: [{ label: "Shop men", href: "/collections/men" }, { label: "Shop women", href: "/collections/women" }] },
  { image: "/uploads/1794073265239-men.webp", alt: "A man in a brown shearling jacket", position: "60% 30%", kicker: "Men", title: "Shearling,\n*built for winter.*", label: "Men's shearling",
    text: "Aviators, bombers and B3 jackets in real sheepskin.",
    ctas: [{ label: "Shop men", href: "/collections/men" }, { label: "Men's shearling", href: "/collections/men-shearling-jackets" }] },
  { image: "/uploads/1794073265233-women.webp", alt: "A woman in a brown shearling jacket", position: "60% 30%", kicker: "Women", title: "Leather,\n*cut to fit.*", label: "Women's leather",
    text: "Biker, bomber and shearling jackets, in your size or made to your measurements.",
    ctas: [{ label: "Shop women", href: "/collections/women" }, { label: "Made to measure", href: "/custom-jacket" }] },
];

const TILES = [
  { kicker: "Men", title: "The leather\njacket *edit*", cta: "Shop men's leather", href: "/collections/men-leather-jackets", image: "/uploads/1783949788760-mens-leather-jackets.webp", position: "78% center", alt: "A man in a brown leather jacket" },
  { kicker: "Women", title: "Shearling *season*", cta: "Shop women's shearling", href: "/collections/women-shearling-jackets", image: "/uploads/1786024571810-womens-shearling-jackets.webp", position: "78% center", alt: "A woman in a shearling jacket" },
];

const shortName = (n = "") => {
  const [first, last] = String(n).trim().split(/\s+/);
  return first ? `${first}${last ? ` ${last[0].toUpperCase()}.` : ""}` : "Customer";
};
const relHref = (h = "") => String(h).replace(/^https?:\/\/(www\.)?pairolifestyle\.com/i, "") || "/";
const catSlugs = (p) => (p.categories || []).map((c) => c?.slug).filter(Boolean);

export async function loadPreviewData() {
  await dbConnect();
  const all = await getProductsForShop();

  // Leather pool for the product rails, split by the men/women collections each product sits in.
  const leather = all.filter((p) => LEATHER.test(p.name) && !NOVELTY.test(p.name) && (p.image || p.images?.length));
  const men = leather.filter((p) => catSlugs(p).some((s) => s.startsWith("men")));
  const women = leather.filter((p) => catSlugs(p).some((s) => s.startsWith("women")));
  const byPopularity = [...leather].sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0) || (b.rating || 0) - (a.rating || 0));

  const count = (slug) => all.filter((p) => catSlugs(p).includes(slug)).length;
  const categories = CATEGORY_TILES.map((c) => ({ ...c, href: `/collections/${c.slug}`, count: count(c.slug) })).filter((c) => c.count > 0);

  // Menu: Men / Women mega menus from the live collections, then the store's own extra nav links.
  const cats = await Category.find({ type: "product", isDeleted: { $ne: true }, status: { $ne: "Draft" } }).select("name slug").lean();
  const group = (prefix) => {
    const list = cats
      .filter((c) => c.slug.startsWith(`${prefix}-`) && count(c.slug) > 0)
      .map((c) => ({ label: c.name.replace(/^(men|women)'?s?\s*/i, "").replace(/^\w/, (x) => x.toUpperCase()), href: `/collections/${c.slug}`, slug: c.slug, count: count(c.slug) }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [
      { title: "Jackets", links: list.filter((l) => /jacket/i.test(l.slug)) },
      { title: "More", links: list.filter((l) => !/jacket/i.test(l.slug)) },
    ].filter((g) => g.links.length);
  };
  const site = await SiteConfig.findOne({}).select("headerConfig").lean();
  const extras = (site?.headerConfig?.navItems || [])
    .filter((n) => n.enabled !== false && !/^(mens?|women|custom jacket)$/i.test(n.label || ""))
    .map((n) => ({ key: n.id || n.label, label: (n.label || "").replace(/\bTv\b/, "TV"), href: relHref(n.labelHref || n.href || n.value) }))
    .filter((n) => n.label && n.href && n.href !== "/");
  const menu = [
    { key: "men", label: "Men", href: "/collections/men", groups: group("men"), promos: [
      { label: "Shearling", href: "/collections/men-shearling-jackets", image: "/uploads/1784035442263-mens-shearling-jackets.webp" },
      { label: "Leather", href: "/collections/men-leather-jackets", image: "/uploads/1783949788760-mens-leather-jackets.webp" }] },
    { key: "women", label: "Women", href: "/collections/women", groups: group("women"), promos: [
      { label: "Shearling", href: "/collections/women-shearling-jackets", image: "/uploads/1786024571810-womens-shearling-jackets.webp" },
      { label: "Leather", href: "/collections/women-leather-jackets", image: "/uploads/1784202787046-women-s-leather-jackets.webp" }] },
    { key: "new", label: "New in", href: "/shop" },
    ...extras,
    { key: "custom", label: "Custom jacket", href: "/custom-jacket" },
  ];

  // Promise strip: the same items the live homepage shows.
  const home = await Page.findOne({ slug: "home" }).select("sections").lean();
  const usps = home?.sections?.find((s) => s.type === "feature_marquee")?.config?.items || [];

  // Reviews: approved 5-star reviews of leather pieces, with the product photo.
  const leatherIds = await Product.find({ isDeleted: { $ne: true }, status: "Published", name: { $regex: LEATHER, $not: NOVELTY } }).distinct("_id");
  const [agg] = await Review.aggregate([{ $match: { status: "Approved", isDeleted: { $ne: true } } }, { $group: { _id: null, n: { $sum: 1 }, avg: { $avg: "$rating" } } }]);
  const rows = await Review.find({
    status: "Approved", rating: 5, isDeleted: { $ne: true }, shadowBanned: { $ne: true }, productId: { $in: leatherIds },
    $expr: { $and: [{ $gt: [{ $strLenCP: { $ifNull: ["$comment", ""] } }, 60] }, { $lt: [{ $strLenCP: { $ifNull: ["$comment", ""] } }, 320] }] },
  })
    .sort({ isFeatured: -1, createdAt: -1 })
    .limit(60)
    .populate({ path: "productId", select: "name slug image images categories primaryCategory", populate: [{ path: "primaryCategory", select: "slug" }, { path: "categories", select: "slug" }] })
    .select("customerName comment productId")
    .lean();
  const reviews = rows.filter((r) => !LUKEWARM.test(r.comment)).slice(0, 10).map((r) => {
    const p = r.productId;
    return { name: shortName(r.customerName), text: r.comment.trim(), product: p?.name || "", image: p ? p.images?.[0] || p.image || "" : "", href: p ? getProductUrl(p) : "" };
  });

  const blogs = await Blog.find({ status: "Published", isDeleted: { $ne: true }, image: { $nin: [null, ""] } })
    .sort({ publishedAt: -1, createdAt: -1 })
    .limit(3)
    .select("title slug image publishedAt createdAt")
    .lean();
  const posts = blogs.map((b) => ({
    title: b.title, slug: b.slug, image: b.image,
    date: new Date(b.publishedAt || b.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
  }));

  const data = JSON.parse(JSON.stringify({
    menu,
    slides: SLIDES,
    usps,
    categories,
    newIn: [
      { label: "Men", href: "/collections/men", products: men.slice(0, 10) },
      { label: "Women", href: "/collections/women", products: women.slice(0, 10) },
    ],
    bestSellers: [{ label: "All", href: "/shop", products: byPopularity.slice(0, 10) }],
    tiles: TILES,
    // Men / Women cards: every live collection of each, most stocked first.
    shopBy: [
      { label: "Men", href: "/collections/men", count: count("men") || men.length, image: "/uploads/1783949788760-mens-leather-jackets.webp", position: "70% 30%",
        links: group("men").flatMap((g) => g.links).filter((l) => !NOVELTY.test(l.label)).sort((a, b) => b.count - a.count) },
      { label: "Women", href: "/collections/women", count: count("women") || women.length, image: "/uploads/1784202787046-women-s-leather-jackets.webp", position: "70% 30%",
        links: group("women").flatMap((g) => g.links).filter((l) => !NOVELTY.test(l.label)).sort((a, b) => b.count - a.count) },
    ],
    featured: byPopularity.slice(0, 3),
    popular: byPopularity.slice(0, 48),
    reviews,
    stats: {
      count: agg?.n || 0,
      avg: agg?.avg ? Math.round(agg.avg * 100) / 100 : 5,
      styles: all.length,
      // "32-day returns and exchanges" in the promise strip gives the returns window shown in the brand band.
      returnDays: Number(usps.map((u) => /(\d+)[- ]day/i.exec(u.text || "")?.[1]).find(Boolean)) || null,
    },
    posts,
    craftImage: "/uploads/1787919499874-how-leather-jackets-are-made.webp",
  }));

  return data;
}
