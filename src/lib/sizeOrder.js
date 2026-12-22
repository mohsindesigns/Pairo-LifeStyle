// Display order for apparel sizes. Products often store their sizes in the order the admin typed
// them ("2 XL, 3 XL, Large, Medium, Small, XS"); shoppers expect smallest to largest.
const RANK = {
  xxs: 0, "2xs": 0, xs: 1, s: 2, small: 2, m: 3, medium: 3, l: 4, large: 4,
  xl: 5, xxl: 6, "2xl": 6, xxxl: 7, "3xl": 7, "4xl": 8, "5xl": 9, "6xl": 10,
};

function rankOf(label) {
  const key = String(label ?? "").toLowerCase().replace(/[\s-]+/g, "");
  if (key in RANK) return RANK[key];
  const num = parseFloat(key);
  if (Number.isFinite(num)) return 100 + num; // numeric sizes (36, 38...) after letter sizes, in order
  return 1000; // "Custom" and anything unknown keep their place at the end
}

/** Sorts size values smallest to largest. Unknown labels keep their relative order at the end. */
export function sortSizeValues(values, getLabel = (v) => v?.label ?? v?.value ?? v) {
  if (!Array.isArray(values)) return values;
  return values
    .map((v, i) => ({ v, i, r: rankOf(getLabel(v)) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.v);
}

/** Returns attributes with any "Size" attribute's values sorted for display. */
export function withSortedSizes(attributes) {
  if (!Array.isArray(attributes)) return attributes;
  return attributes.map((a) =>
    a && /size/i.test(a.name || "") && Array.isArray(a.values) ? { ...a, values: sortSizeValues(a.values) } : a
  );
}
