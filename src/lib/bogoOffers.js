// The cart's BOGO notices, server only: for each applied Buy X Get Y promotion, what the cart page and drawer show
// ("Add 1 more jacket to get the cheapest one free", the "Add your free gift" picker) and which lines are free.
// The numbers come from the promotion engine (src/lib/bogo.js via ActionExecutor); this only adds the names and the
// gift products' public data. Nothing here changes a price: a gift line is an ordinary cart line that the engine
// discounts because it is in the cart, re-priced from the database at checkout like every other line.
import Product from "@/models/Product";
import Category from "@/models/Category";
import { bogoBadge, bogoNudgeText, offWord } from "@/lib/bogo";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** Names of the products / categories / collections the rules mention: { products, categories, collections }. */
export async function loadBogoNames(configs = []) {
  const productIds = new Set();
  const groupIds = new Set();
  for (const c of configs) {
    const add = (type, list) => {
      for (const id of list || []) {
        if (!OBJECT_ID.test(String(id))) continue;
        if (type === "product") productIds.add(String(id));
        else if (type === "category" || type === "collection") groupIds.add(String(id));
      }
    };
    add(c.buyType, c.buyIds);
    add(c.getType, c.getIds);
  }
  const [products, groups] = await Promise.all([
    productIds.size ? Product.find({ _id: { $in: [...productIds] } }).select("name").lean() : [],
    groupIds.size ? Category.find({ _id: { $in: [...groupIds] } }).select("name").lean() : [],
  ]);
  const byId = (list) => Object.fromEntries(list.map((d) => [String(d._id), d.name]));
  const groupNames = byId(groups);
  return { products: byId(products), categories: groupNames, collections: groupNames };
}

/** A gift product as the cart's picker needs it (the same shape the product page adds to the cart). */
export function publicGiftProduct(p) {
  return {
    _id: String(p._id),
    id: String(p._id),
    name: p.name,
    slug: p.slug || null,
    price: Number(p.price) || 0,
    compareAtPrice: p.compareAtPrice ?? null,
    image: p.image || p.images?.[0] || null,
    images: (p.images || []).slice(0, 1),
    productType: p.productType || "simple",
    manageStock: p.manageStock !== false,
    stock: Number(p.stock) || 0,
    attributes: (p.attributes || []).map((a) => ({
      name: a.name,
      type: a.type,
      values: (a.values || []).map((v) => ({ label: v.label, value: v.value, hex: v.hex || null })),
    })),
    variantCombinations: (p.variantCombinations || []).map((v) => ({
      title: v.title, price: v.price ?? null, compareAtPrice: v.compareAtPrice ?? null, stock: v.stock ?? null, image: v.image || null,
    })),
    categories: (p.categories || []).map(String),
  };
}

/**
 * @param appliedPromotions the engine's applied promotions (resolveCartDiscounts().appliedPromotions)
 * @returns [{ promotionId, title, mode, badge, off, freeUnits, freeByLine, giftsMissing, nudge, gifts }]
 */
export async function buildBogoOffers(appliedPromotions = []) {
  const entries = [];
  for (const p of appliedPromotions || []) {
    if (p.isLegacy || !Array.isArray(p.bogo)) continue;
    for (const b of p.bogo) if (b?.config) entries.push({ p, b });
  }
  if (!entries.length) return [];

  const names = await loadBogoNames(entries.map((e) => e.b.config));
  const giftIds = [...new Set(entries
    .filter((e) => e.b.config.mode === "gift" && e.b.giftsMissing > 0)
    .flatMap((e) => e.b.config.getIds)
    .filter((id) => OBJECT_ID.test(String(id))))];
  const giftDocs = giftIds.length
    ? await Product.find({ _id: { $in: giftIds }, isDeleted: { $ne: true }, status: "Published" })
      .select("name slug price compareAtPrice image images productType manageStock stock attributes variantCombinations categories")
      .lean()
    : [];
  const inStock = (g) => !(g.manageStock !== false) || Number(g.stock) > 0;
  const gifts = new Map(giftDocs.filter(inStock).map((g) => [String(g._id), publicGiftProduct(g)]));

  const currency = await getStoreCurrency();
  return entries.map(({ p, b }) => {
    const cfg = b.config;
    return {
      promotionId: String(p.promotionId),
      title: p.title,
      mode: cfg.mode,
      badge: bogoBadge(cfg, names, currency),
      off: offWord(cfg, currency),
      freeUnits: b.freeUnits || 0,
      freeByLine: b.freeByLine || {},
      giftsMissing: cfg.mode === "gift" ? b.giftsMissing || 0 : 0,
      nudge: bogoNudgeText(cfg, b, names, currency),
      gifts: cfg.mode === "gift" && b.giftsMissing > 0 ? cfg.getIds.map((id) => gifts.get(String(id))).filter(Boolean) : [],
    };
  });
}
