// Search for the admin Reviews tab (GET /api/admin/reviews?search=...).
//
// The typed text is trimmed, capped and split into words. Every word has to
// match somewhere on the review: the reviewer's name or email, the review title
// or text, a staff reply, the status, the rating ("5", "5 stars"), the product
// it is about (name, slug, SKU, variant SKU / title) or the order number.
// Matching is case-insensitive and literal, except that apostrophe style
// (’ / ' / none) and dash style are ignored (see wordRegex).

import Product from "@/models/Product";
import Order from "@/models/Order";

export const MAX_SEARCH_LENGTH = 100;
const MAX_WORDS = 8;
// How many products / orders one word may pull in (keeps the $in list bounded).
const MAX_LOOKUP_IDS = 500;

const STATUSES = ["Pending", "Approved", "Rejected", "Spam"];

export function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Product names are typed with curly apostrophes ("Men’s") or straight ones
// ("Men's"), and people often leave the apostrophe out ("mens"). Dashes vary too.
const APOSTROPHES = "['’‘`´]";
const DASH_CHARS = new Set(["-", "–", "—"]);

/**
 * Case-insensitive regex for one typed word that ignores apostrophe style:
 * "men's", "men’s" and "mens" all match "Men’s" and "Men's". Any dash matches
 * any dash. Everything else is matched literally.
 */
export function wordRegex(word) {
  const bare = String(word).replace(/['’‘`´]/g, "");
  if (!bare) return new RegExp(escapeRegex(word), "i");
  const parts = [...bare].map((ch) => (DASH_CHARS.has(ch) ? "[-–—]" : escapeRegex(ch)));
  return new RegExp(parts.join(`${APOSTROPHES}?`), "i");
}

/** "  Black   Jacket #PL-1001 " -> ["black", "jacket", "pl-1001"] (lower-cased, de-duplicated). */
export function splitSearchWords(search) {
  if (typeof search !== "string") return [];
  const text = search.trim().slice(0, MAX_SEARCH_LENGTH);
  if (!text) return [];
  const words = text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^#+/, "")) // "#1001" -> "1001" (order numbers)
    .filter(Boolean);
  return [...new Set(words)].slice(0, MAX_WORDS);
}

/**
 * The Mongo condition for ONE word. `productIds` / `orderIds` are the ids of the
 * products / orders whose own fields matched that word.
 */
export function buildWordCondition(word, { productIds = [], orderIds = [] } = {}) {
  const rx = wordRegex(word);
  const or = [
    { customerName: rx },
    { customerEmail: rx },
    { title: rx },
    { comment: rx },
    { "replies.comment": rx },
    { "replies.staffName": rx },
  ];

  const statuses = STATUSES.filter((s) => s.toLowerCase().includes(word));
  if (statuses.length) or.push({ status: { $in: statuses } });

  // "5", "5star", "5*" -> rating 5
  const ratingMatch = word.match(/^([1-5])(\*|★|stars?)?$/);
  if (ratingMatch) or.push({ rating: Number(ratingMatch[1]) });

  if ("featured".startsWith(word) && word.length >= 4) or.push({ isFeatured: true });
  if ("verified".startsWith(word) && word.length >= 4) or.push({ verifiedPurchase: true });

  if (productIds.length) or.push({ productId: { $in: productIds } });
  if (orderIds.length) or.push({ orderId: { $in: orderIds } });

  return { $or: or };
}

/** Pure: combine per-word conditions (every word must match). */
export function buildReviewSearchFilter(words, lookups = []) {
  if (!words.length) return null;
  return { $and: words.map((w, i) => buildWordCondition(w, lookups[i])) };
}

/**
 * Builds the search filter, looking up matching products and orders for each
 * word. Returns null when there is nothing to search for.
 */
export async function resolveReviewSearchFilter(search) {
  const words = splitSearchWords(search);
  if (!words.length) return null;

  const lookups = await Promise.all(
    words.map(async (word) => {
      const rx = wordRegex(word);
      const [products, orders] = await Promise.all([
        Product.find({
          $or: [
            { name: rx },
            { slug: rx },
            { sku: rx },
            { "variantCombinations.sku": rx },
            { "variantCombinations.title": rx },
          ],
        })
          .select("_id")
          .limit(MAX_LOOKUP_IDS)
          .lean(),
        Order.find({ orderNumber: rx }).select("_id").limit(MAX_LOOKUP_IDS).lean(),
      ]);
      return {
        productIds: products.map((p) => p._id),
        orderIds: orders.map((o) => o._id),
      };
    })
  );

  return buildReviewSearchFilter(words, lookups);
}
