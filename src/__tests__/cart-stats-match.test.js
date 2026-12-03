import { describe, it, expect } from "vitest";
import { makeProductMatcher, variantOfItem } from "@/lib/cartStatsMatch";

// Shapes taken from real stored add_to_cart items (see src/lib/cartStatsMatch.js).
const products = [
  { _id: "a1", name: "Men’s Black Cowhide Leather Jacket", sku: "PLS-0101", variantCombinations: [{ sku: "PLS-0101-XS", title: "XS" }] },
  { _id: "b2", name: "Women's Red Wool Double-Breasted Coat with White Shearling Collar", sku: "PLS-0199" },
  { _id: "c3", name: "Keeping Up with the Clauses Mrs. Santa Claus Coat", sku: "PLS-0199" }, // duplicated: same SKU
  { _id: "d4", name: "Rocky Balboa Leather Jacket", sku: "" },
  { _id: "e5", name: "Men's Red Fleece Winter Coat with Plush Shearling Collar", sku: "PLS-0198", variantCombinations: [{ sku: "", title: "L" }] },
];
const match = makeProductMatcher(products);

describe("makeProductMatcher", () => {
  it("uses the stored productId, or an item_id that is the product id", () => {
    expect(match({ productId: "a1", item_id: "whatever" })).toBe("a1");
    expect(match({ item_id: "d4", item_name: "x" })).toBe("d4");
  });

  it("ignores a productId that no longer exists and falls back to the item", () => {
    expect(match({ productId: "gone", item_id: "PLS-0101-XS", item_name: "Men’s Black Cowhide Leather Jacket" })).toBe("a1");
  });

  it("matches a variant SKU, and a size SKU by its base SKU", () => {
    expect(match({ item_id: "PLS-0101-XS", item_name: "Men’s Black Cowhide Leather Jacket" })).toBe("a1");
    expect(match({ item_id: "PLS-0198-L", item_name: "Men's Red Fleece Winter Coat with Plush Shearling Collar" })).toBe("e5");
  });

  it("settles a SKU shared by two products with the product name the visitor saw", () => {
    expect(match({ item_id: "PLS-0199-M", item_name: "Women's Red Wool Double-Breasted Coat with White Shearling Collar" })).toBe("b2");
    expect(match({ item_id: "PLS-0199-XS", item_name: "Keeping Up with the Clauses Mrs. Santa Claus Coat" })).toBe("c3");
    expect(match({ item_id: "PLS-0199-XS", item_name: "Some renamed product" })).toBeNull();
  });

  it("matches a product without a SKU ('-2XL') by name, ignoring curly vs straight apostrophes", () => {
    expect(match({ item_id: "-2XL", item_name: "Rocky Balboa Leather Jacket" })).toBe("d4");
    expect(match({ item_id: "-XS", item_name: "Men's Black Cowhide Leather Jacket" })).toBe("a1");
  });

  it("returns null when nothing fits", () => {
    expect(match({ item_id: "NOPE-1", item_name: "Unknown" })).toBeNull();
    expect(match({})).toBeNull();
  });
});

describe("variantOfItem", () => {
  it("prefers the stored item_variant", () => {
    expect(variantOfItem({ item_variant: "XL / Black", item_id: "a1" }, products[0])).toBe("XL / Black");
  });
  it("reads the size from a size SKU or a bare '-SIZE' id", () => {
    expect(variantOfItem({ item_id: "PLS-0198-L" }, products[4])).toBe("L");
    expect(variantOfItem({ item_id: "PLS-0101-XS" }, products[0])).toBe("XS");
    expect(variantOfItem({ item_id: "-2XL" }, products[3])).toBe("2XL");
  });
  it("is empty when the item carries no size (new events without item_variant)", () => {
    expect(variantOfItem({ item_id: "a1" }, products[0])).toBe("");
  });
});
