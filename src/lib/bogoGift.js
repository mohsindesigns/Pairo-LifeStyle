// Free-gift cart lines (BOGO "specific gift product"), client-safe. A gift line is an ordinary cart line in the same
// shape the product page adds (src/components/product/ClientProductActions.js), plus `giftOf` (the promotion) so the
// cart can show it as the gift and take it out again if the cart stops qualifying. The flag never sets a price: the
// server re-prices the line from the database and the promotion engine decides whether it is free.

/** The variant a choice of options points at (variant title = option labels joined by " / "), or null. */
export function giftVariant(gift, options = {}) {
  if (!gift?.variantCombinations?.length || !options || !Object.keys(options).length) return null;
  const ordered = (gift.attributes || []).map((a) => options[a.name]).filter(Boolean).join(" / ");
  return gift.variantCombinations.find((v) => v.title === ordered || v.title === Object.values(options).join(" / ")) || null;
}

/** Options to add the gift with no choice to make: {} (no attributes) or each attribute's only value; else null. */
export function giftAutoOptions(gift) {
  const attrs = (gift?.attributes || []).filter((a) => (a.values || []).length > 0);
  if (gift?.productType !== "variable" || attrs.length === 0) return {};
  if (attrs.every((a) => a.values.length === 1)) return Object.fromEntries(attrs.map((a) => [a.name, a.values[0].label]));
  return null;
}

/** Whether this choice can be added: every attribute chosen and the variant (or product) in stock. */
export function giftChoiceStatus(gift, options = {}) {
  const attrs = gift?.productType === "variable" ? (gift.attributes || []).filter((a) => (a.values || []).length > 0) : [];
  const missing = attrs.filter((a) => !options[a.name]).map((a) => a.name);
  if (missing.length) return { ok: false, missing };
  const variant = giftVariant(gift, options);
  if (gift?.manageStock !== false && variant && variant.stock !== null && variant.stock !== undefined && !(Number(variant.stock) > 0)) {
    return { ok: false, soldOut: true, missing: [] };
  }
  return { ok: true, missing: [] };
}

/** The cart line for a gift (price shown is the real one; the discount comes from the server). */
export function buildGiftCartItem(gift, options, promotionId, quantity = 1) {
  const variant = giftVariant(gift, options);
  return {
    ...gift,
    price: variant?.price !== null && variant?.price !== undefined ? variant.price : gift.price,
    compareAtPrice: variant ? (variant.compareAtPrice ?? null) : gift.compareAtPrice ?? null,
    image: variant?.image || gift.image || gift.images?.[0] || null,
    selectedOptions: options || {},
    giftOf: String(promotionId),
    quantity: Math.max(1, Math.floor(Number(quantity) || 1)),
  };
}
