// Pure helpers for the storefront search (/api/search). No DB access, so they are unit tested directly.

export const MAX_QUERY_LENGTH = 60;
const MAX_TOKENS = 6;
const MAX_TOKEN_LENGTH = 30;
// Tokens shorter than this must match at the start of a word, so "men" doesn't match "women".
// Longer ones may match inside a word ("skin" stays prefix-only, "leather" finds "faux-leather" / "pleather").
const ANYWHERE_MIN_LENGTH = 5;

// Filler words shoppers type ("jackets for men") that never appear as a useful match.
const STOPWORDS = new Set(["for", "the", "and", "with", "of", "in", "on", "an", "to", "by", "my", "from", "at", "or"]);

export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// lowercase, punctuation/hyphens -> spaces, collapsed
export const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9À-￿]+/g, " ")
    .trim();

// "jackets" -> "jacket", "boxes" -> "box", "mens" -> "men", but leave "glass"/"bus"-like words (ss) alone.
export function stem(token) {
  if (token.length > 4 && /(ses|xes|zes|ches|shes)$/.test(token)) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

export function tokenize(raw) {
  const q = String(raw || "").slice(0, MAX_QUERY_LENGTH);
  const seen = new Set();
  const all = [];
  for (const t of normalize(q).split(" ")) {
    if (t.length < 2) continue;
    const s = stem(t.slice(0, MAX_TOKEN_LENGTH));
    if (seen.has(s)) continue;
    seen.add(s);
    all.push(s);
  }
  // Drop filler words, unless that would leave nothing to search for.
  const meaningful = all.filter((t) => !STOPWORDS.has(t));
  return (meaningful.length ? meaningful : all).slice(0, MAX_TOKENS);
}

// Regex for one token. Separators are tolerated between characters, so "tshirt" matches "t-shirt" and
// "bomberjacket" matches "bomber jacket". Short tokens are anchored to a word start.
export function tokenRegex(token) {
  const body = Array.from(token).map(escapeRegex).join("[\\s\\-_]*");
  const source = token.length >= ANYWHERE_MIN_LENGTH ? body : `(?<![a-z0-9])${body}`;
  return new RegExp(source, "i");
}

// Product filter for one token: it must appear in at least one searchable field.
// Size options are left out on purpose (almost every product has S/M/L/XL, so they'd match everything).
export function productTokenClause(re, matchingCategoryIds = []) {
  const or = [
    { name: re },
    { sku: re },
    { "variantCombinations.sku": re },
    { shortDescription: re },
    { description: re },
    { overview: re },
    { tags: re },
    { "seo.keywords": re },
    { category: re },
    { color: re },
    {
      attributes: {
        $elemMatch: {
          type: { $ne: "size" },
          name: { $not: /size/i },
          $or: [{ "values.label": re }, { "values.value": re }],
        },
      },
    },
    { "specifications.value": re },
  ];
  if (matchingCategoryIds.length) {
    or.push({ categories: { $in: matchingCategoryIds } }, { primaryCategory: { $in: matchingCategoryIds } });
  }
  return { $or: or };
}

// Only products a shopper may see.
export const VISIBLE_PRODUCT = { status: "Published", isDeleted: { $ne: true } };

// Higher = better. Name matches beat category matches beat matches elsewhere (description, colour, tags...).
export function scoreProduct(product, regexes, rawQ, categoryNames = []) {
  const nq = normalize(rawQ);
  const nqJoined = nq.replace(/ /g, "");
  const nn = normalize(product.name);
  const nnJoined = nn.replace(/ /g, "");
  let score = 20;
  if (nn === nq || nnJoined === nqJoined) score = 100;
  else if (nn.startsWith(nq) || nnJoined.startsWith(nqJoined)) score = 80;
  else if (regexes.every((re) => re.test(product.name || ""))) score = 60;
  else {
    const haystack = [product.name, product.category, ...categoryNames].join(" ");
    if (regexes.every((re) => re.test(haystack))) score = 40;
    else score += regexes.filter((re) => re.test(product.name || "")).length * 5;
  }
  if (product.isFeatured) score += 1;
  return score;
}
