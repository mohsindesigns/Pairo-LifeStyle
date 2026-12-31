// Email rendering for marketing (campaigns, automations, test sends, builder previews).
//
//   await renderEmail({ blocks, design, subject, preheader, settings, preview = false })
//     -> { html, text }
//
// Blocks that need the database (products, journal posts, social links) are resolved here and
// handed to the pure renderer in src/components/admin/marketing/builder/email-html.js, which the
// builder canvas also uses, so the preview is exactly what is sent. Merge tags ({{first_name}},
// {{unsubscribe_url}}, ...) are left in place for personalize() in ./merge.js, except in preview
// mode, where sample values are shown.

import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Blog from "@/models/Blog";
import SiteConfig from "@/models/SiteConfig";
import EmailTemplate from "@/models/EmailTemplate";
import { getMarketingSettings } from "./settings";
import { getStoreCurrency } from "@/lib/storeCurrency-server";
import { marketingBaseUrl } from "./tokens";
import { getProductUrl } from "@/lib/routes";
import { buildEmail, dataRequests, formatPrice } from "@/components/admin/marketing/builder/email-html";
import { normalizeBlocks, clampInt } from "@/components/admin/marketing/builder/blocks";
import { STARTER_TEMPLATES, STARTERS_VERSION } from "@/components/admin/marketing/builder/starters";

export { STARTER_TEMPLATES };

/** Absolute site URL used for every link and image in an email. */
export function emailBaseUrl() {
  return marketingBaseUrl();
}

const PUBLISHED = { status: "Published", isDeleted: { $ne: true } };
const PRODUCT_FIELDS = "name slug price compareAtPrice images image variantCombinations.price productType isFeatured createdAt";

function firstRealImage(p) {
  const list = [...(Array.isArray(p.images) ? p.images : []), p.image].filter(
    (s) => typeof s === "string" && s.trim() && !/^data:/i.test(s.trim())
  );
  return list[0] || "";
}

/** Product document -> the card data the renderer needs. Prices are shown in `currency` (the store currency). */
export function productCard(p, currency = "USD") {
  const variantPrices = (Array.isArray(p.variantCombinations) ? p.variantCombinations : [])
    .map((v) => Number(v?.price))
    .filter((n) => Number.isFinite(n) && n > 0);
  const base = Number(p.price);
  let price = Number.isFinite(base) && base > 0 ? base : null;
  let from = false;
  if (variantPrices.length) {
    const min = Math.min(...variantPrices);
    from = new Set(variantPrices).size > 1;
    price = min;
  }
  const compare = !variantPrices.length && Number(p.compareAtPrice) > Number(price) ? Number(p.compareAtPrice) : null;
  return {
    id: String(p._id),
    name: p.name || "Product",
    slug: p.slug || "",
    image: firstRealImage(p),
    price,
    compareAtPrice: compare,
    priceLabel: price != null ? `${from ? "From " : ""}${formatPrice(price, currency)}` : "",
    url: getProductUrl(p),
  };
}

const isObjectId = (v) => typeof v === "string" && mongoose.Types.ObjectId.isValid(v) && /^[0-9a-f]{24}$/i.test(v);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function excerptOf(post) {
  const raw = String(post.excerpt || "").trim() || String(post.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (raw.length <= 170) return raw;
  return raw.slice(0, 170).replace(/\s+\S*$/, "") + "…";
}

async function resolveProducts(props) {
  const currency = await getStoreCurrency();
  const card = (p) => productCard(p, currency);
  const source = ["manual", "newest", "featured"].includes(props.source) ? props.source : "manual";
  const count = clampInt(props.count, 1, 12, 4);
  if (source === "manual") {
    const ids = (Array.isArray(props.productIds) ? props.productIds : []).map(String).filter(isObjectId).slice(0, 12);
    if (!ids.length) return [];
    const docs = await Product.find({ _id: { $in: ids }, ...PUBLISHED }).select(PRODUCT_FIELDS).lean();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    return ids.map((id) => byId.get(id)).filter(Boolean).map(card);
  }
  if (source === "featured") {
    const featured = await Product.find({ ...PUBLISHED, isFeatured: true }).select(PRODUCT_FIELDS).sort({ updatedAt: -1 }).limit(count).lean();
    if (featured.length >= count) return featured.map(card);
    // Not enough featured products: top up with the newest ones so the block is never half empty.
    const more = await Product.find({ ...PUBLISHED, _id: { $nin: featured.map((d) => d._id) } })
      .select(PRODUCT_FIELDS)
      .sort({ createdAt: -1 })
      .limit(count - featured.length)
      .lean();
    return [...featured, ...more].map(card);
  }
  const newest = await Product.find(PUBLISHED).select(PRODUCT_FIELDS).sort({ createdAt: -1 }).limit(count).lean();
  return newest.map(card);
}

async function resolveBlog(props) {
  const count = clampInt(props.count, 1, 6, 3);
  const category = String(props.category || "").trim();
  const filter = { status: "Published", isDeleted: { $ne: true }, publishedAt: { $lte: new Date() } };
  if (category) filter.category = { $regex: `^${escapeRegex(category)}$`, $options: "i" };
  const posts = await Blog.find(filter).select("title slug excerpt content image category publishedAt").sort({ publishedAt: -1 }).limit(count).lean();
  return posts.map((p) => ({
    id: String(p._id),
    title: p.title || "Untitled",
    excerpt: excerptOf(p),
    image: typeof p.image === "string" && !/^data:/i.test(p.image) ? p.image : "",
    category: p.category || "",
    url: `/blog/${encodeURIComponent(p.slug || String(p._id))}`,
  }));
}

async function resolveSocial() {
  const cfg = await SiteConfig.findOne({ key: "main" }).select("socialLinks").lean().catch(() => null);
  return (cfg?.socialLinks || [])
    .filter((l) => l && l.enabled && /^https?:\/\//i.test(String(l.url || "").trim()))
    .map((l) => ({ network: l.platform, url: String(l.url).trim() }));
}

/**
 * Database lookups for the blocks: { products: { [blockId]: { sig, items } }, blog: {...}, social }.
 * `options.meta` also returns { blogCategories } for the builder.
 */
export async function resolveEmailData(blocks, { meta = false } = {}) {
  await dbConnect();
  const list = normalizeBlocks(blocks);
  const requests = dataRequests(list);
  const data = { products: {}, blog: {}, social: [] };
  const needSocial = list.some((b) => b.type === "social" && !(Array.isArray(b.props?.items) && b.props.items.some((i) => i && i.url)));
  await Promise.all([
    ...requests.map(async (r) => {
      try {
        const items = r.type === "products" ? await resolveProducts(r.props) : await resolveBlog(r.props);
        data[r.type === "products" ? "products" : "blog"][r.blockId] = { sig: r.sig, items };
      } catch (err) {
        console.error(`[marketing/render] ${r.type} block ${r.blockId} could not be resolved:`, err?.message);
        data[r.type === "products" ? "products" : "blog"][r.blockId] = { sig: r.sig, items: [] };
      }
    }),
    (async () => {
      if (needSocial || meta) data.social = await resolveSocial();
    })(),
    (async () => {
      if (!meta) return;
      const cats = await Blog.distinct("category", { status: "Published", isDeleted: { $ne: true } }).catch(() => []);
      const seen = new Map();
      for (const c of cats) {
        const v = String(c || "").trim();
        if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
      }
      data.blogCategories = [...seen.values()].sort((a, b) => a.localeCompare(b));
    })(),
  ]);
  return data;
}

/**
 * Renders an email to { html, text }.
 * @param {object} o
 * @param {Array}  o.blocks     builder blocks ([{ id, type, props }]); the footer is always added
 * @param {object} o.design     { accent, background, contentBackground, font, radius }
 * @param {string} o.subject
 * @param {string} o.preheader
 * @param {object} [o.settings] MarketingSettings; loaded with getMarketingSettings() when omitted
 * @param {boolean} [o.preview] builder preview (block markers, placeholders, sample merge values)
 * @param {string} [o.baseUrl]  absolute site URL; defaults to NEXT_PUBLIC_BASE_URL / NEXTAUTH_URL
 * @param {"sample"|"raw"} [o.mergePreview] preview only: show merge tags as sample values or raw
 * @param {object} [o.data]     already resolved data (skips the database lookups)
 */
export async function renderEmail({ blocks, design, subject = "", preheader = "", settings, preview = false, baseUrl, mergePreview, data } = {}) {
  const s = settings || (await getMarketingSettings());
  const normalized = normalizeBlocks(blocks);
  const resolved = data || (await resolveEmailData(normalized));
  return buildEmail({
    blocks: normalized,
    design,
    subject,
    preheader,
    settings: s,
    data: resolved,
    preview,
    baseUrl: baseUrl || emailBaseUrl(),
    mergePreview,
    currency: await getStoreCurrency(),
  });
}

// ── Starter templates ─────────────────────────────────────────────────────────────────────────

/**
 * Makes sure every starter in STARTER_TEMPLATES exists as a read-only EmailTemplate (isStarter),
 * refreshing stored copies when STARTERS_VERSION changes. Idempotent and safe to run concurrently
 * (unique starterKey index); runs at most once per server process per version.
 */
export async function ensureStarterTemplates() {
  if (globalThis.__emailStartersEnsured === STARTERS_VERSION) return;
  await dbConnect();
  const content = (s) => ({
    name: s.name,
    description: s.description,
    subject: s.subject,
    preheader: s.preheader,
    blocks: s.blocks,
    design: s.design,
    category: "starter",
    isStarter: true,
    starterVersion: STARTERS_VERSION,
  });
  const ops = [];
  for (const s of STARTER_TEMPLATES) {
    ops.push({ updateOne: { filter: { starterKey: s.key }, update: { $setOnInsert: { starterKey: s.key, ...content(s) } }, upsert: true } });
    ops.push({
      updateOne: {
        filter: { starterKey: s.key, $or: [{ starterVersion: { $lt: STARTERS_VERSION } }, { starterVersion: { $exists: false } }] },
        update: { $set: content(s) },
      },
    });
  }
  try {
    await EmailTemplate.bulkWrite(ops, { ordered: false });
    await EmailTemplate.deleteMany({ isStarter: true, starterKey: { $nin: STARTER_TEMPLATES.map((s) => s.key) } });
  } catch (err) {
    const errors = err?.writeErrors || err?.result?.result?.writeErrors || [];
    const onlyDuplicates = err?.code === 11000 || (errors.length > 0 && errors.every((e) => (e.code ?? e.err?.code) === 11000));
    if (!onlyDuplicates) throw err;
  }
  globalThis.__emailStartersEnsured = STARTERS_VERSION;
}

/** Order of the starters in the gallery (as defined in starters.js). */
export const STARTER_ORDER = STARTER_TEMPLATES.map((s) => s.key);
