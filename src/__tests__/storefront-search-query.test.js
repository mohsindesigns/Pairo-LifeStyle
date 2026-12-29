import { describe, it, expect } from "vitest";
import {
  escapeRegex,
  tokenize,
  tokenRegex,
  productTokenClause,
  scoreProduct,
  MAX_QUERY_LENGTH,
} from "@/app/api/search/searchQuery";

describe("storefront search query helpers", () => {
  it("escapes regex input so it can't be used as a pattern", () => {
    expect(escapeRegex("a.b*(c)")).toBe("a\\.b\\*\\(c\\)");
    expect(() => tokenRegex("((((")).not.toThrow();
    expect(tokenize("((( .* ")).toEqual([]);
  });

  it("lowercases, stems plurals, dedupes, drops filler words and caps length", () => {
    expect(tokenize("Jackets for MEN")).toEqual(["jacket", "men"]);
    expect(tokenize("men's jacket")).toEqual(["men", "jacket"]);
    expect(tokenize("mens jackets jacket")).toEqual(["men", "jacket"]);
    expect(tokenize("for the")).toEqual(["for", "the"]); // nothing but filler: keep it
    expect(tokenize("a b c d e f g h ii jj kk ll mm nn oo")).toHaveLength(6);
    expect(tokenize("x".repeat(500)).join("").length).toBeLessThanOrEqual(MAX_QUERY_LENGTH);
  });

  it("short words match at a word start only, so 'men' does not find 'women'", () => {
    const men = tokenRegex("men");
    expect(men.test("Men's Bomber Jacket")).toBe(true);
    expect(men.test("Women's Bomber Jacket")).toBe(false);
    expect(men.test("for MEN and women")).toBe(true);
    expect(tokenRegex("bom").test("Women's Bomber")).toBe(true); // partial words ok
  });

  it("long words match inside words and across separators", () => {
    expect(tokenRegex("leather").test("Faux-Leather coat")).toBe(true);
    expect(tokenRegex("tshirt").test("Graphic T-Shirt")).toBe(true);
    expect(tokenRegex("bomberjacket").test("Bomber Jacket")).toBe(true);
  });

  it("each word clause covers name, sku, descriptions, tags, colour and non-size options", () => {
    const re = tokenRegex("suede");
    const clause = productTokenClause(re, ["cat1"]);
    const keys = clause.$or.map((o) => Object.keys(o)[0]);
    for (const k of ["name", "sku", "variantCombinations.sku", "shortDescription", "description", "tags", "category", "color", "attributes", "categories", "primaryCategory"]) {
      expect(keys).toContain(k);
    }
    const attr = clause.$or.find((o) => o.attributes).attributes.$elemMatch;
    expect(attr.type).toEqual({ $ne: "size" });
    expect(productTokenClause(re).$or.some((o) => o.categories)).toBe(false);
  });

  it("ranks name matches above category and description-only matches", () => {
    const regexes = ["bomber"].map(tokenRegex);
    const exact = scoreProduct({ name: "Bomber" }, regexes, "bomber");
    const inName = scoreProduct({ name: "Men's Leather Bomber Jacket" }, regexes, "bomber");
    const inCategory = scoreProduct({ name: "Flight Jacket" }, regexes, "bomber", ["Men's Bomber Jackets"]);
    const elsewhere = scoreProduct({ name: "Flight Jacket" }, regexes, "bomber");
    expect(exact).toBeGreaterThan(inName);
    expect(inName).toBeGreaterThan(inCategory);
    expect(inCategory).toBeGreaterThan(elsewhere);
  });
});
