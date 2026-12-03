// Pure helpers (no DB) that tie a stored analytics item back to a product, for the admin "Added to cart" stats.
//
// Analytics items carry the item_id the storefront sent. Since 2026-11-30 that is the product's database id, which
// the collector resolves into item.productId. Older events sent a SKU instead, often the size SKU ("PLS-0198-L"), or
// just "-2XL" for a product with no SKU, and those were stored with no productId. SKUs are not unique either
// (duplicated products keep theirs), so a SKU match is settled by the product name the visitor saw.

const norm = (s) => String(s || "").toLowerCase().replace(/[‘’“”]/g, "'").replace(/\s+/g, " ").trim();

/**
 * @param {Array<{_id, name, sku, variantCombinations?: Array<{sku, title}>}>} products
 * @returns {(item: {productId?, item_id?, item_name?}) => string|null} product id, or null when nothing matches
 */
export function makeProductMatcher(products = []) {
  const byId = new Map();
  const bySku = new Map();   // product SKU and every variant SKU -> [productId]
  const byName = new Map();  // normalised name -> [productId]
  const add = (map, key, id) => { if (!key) return; const list = map.get(key) || []; if (!list.includes(id)) list.push(id); map.set(key, list); };

  for (const p of products) {
    const id = String(p._id);
    byId.set(id, p);
    add(bySku, String(p.sku || "").trim(), id);
    for (const v of p.variantCombinations || []) add(bySku, String(v?.sku || "").trim(), id);
    add(byName, norm(p.name), id);
  }

  const pickByName = (ids, name) => {
    if (!ids?.length) return null;
    if (ids.length === 1) return ids[0];
    const n = norm(name);
    return ids.find((id) => norm(byId.get(id)?.name) === n) || null;
  };

  return function matchProduct(item = {}) {
    const pid = String(item.productId || "");
    if (pid && byId.has(pid)) return pid;
    const itemId = String(item.item_id || "").trim();
    if (itemId && byId.has(itemId)) return itemId;

    // Exact SKU (product or variant), then the base SKU of a size SKU ("PLS-0198-L" -> "PLS-0198").
    const exact = pickByName(bySku.get(itemId), item.item_name);
    if (exact) return exact;
    const dash = itemId.lastIndexOf("-");
    if (dash > 0) {
      const base = pickByName(bySku.get(itemId.slice(0, dash)), item.item_name);
      if (base) return base;
    }
    // No usable SKU ("-2XL" for a product without one): the product name the visitor saw.
    const named = byName.get(norm(item.item_name));
    return named?.length === 1 ? named[0] : null;
  };
}

/** The size / variant of an add: the stored item_variant, else the size part of a size SKU ("PLS-0198-L" -> "L"). */
export function variantOfItem(item = {}, product = null) {
  if (item.item_variant) return String(item.item_variant);
  const itemId = String(item.item_id || "");
  const base = String(product?.sku || "");
  if (base && itemId.startsWith(base + "-")) return itemId.slice(base.length + 1);
  const variant = (product?.variantCombinations || []).find((v) => v?.sku && v.sku === itemId);
  if (variant?.title) return String(variant.title);
  if (itemId.startsWith("-") && itemId.length > 1) return itemId.slice(1);
  return "";
}
