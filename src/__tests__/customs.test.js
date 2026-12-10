import { describe, it, expect } from "vitest";
import { hsCodeDigits, hsCodeError, normalizeProductCustoms, lineCustoms } from "@/lib/customs";

describe("HS codes", () => {
  it("keeps only the digits carriers want", () => {
    expect(hsCodeDigits("4203.10.00")).toBe("42031000");
    expect(hsCodeDigits(" 6201 40 ")).toBe("620140");
    expect(hsCodeDigits(undefined)).toBe("");
  });

  it("accepts an empty code and real codes, refuses letters and codes too short or too long", () => {
    expect(hsCodeError("")).toBe("");
    expect(hsCodeError("   ")).toBe("");
    expect(hsCodeError("4203.10")).toBe("");
    expect(hsCodeError("6201 40 00 10")).toBe("");
    expect(hsCodeError("4203")).toMatch(/at least 6 digits/);
    expect(hsCodeError("4203.10a")).toMatch(/only digits/);
    expect(hsCodeError("1".repeat(19))).toMatch(/at most 18 digits/);
  });
});

describe("a product's customs details", () => {
  it("are stored trimmed, with a valid country code or none", () => {
    expect(normalizeProductCustoms({ hsCode: " 4203.10 ", description: "  Men's   leather jacket ", manufacturerCountry: "pk" }))
      .toEqual({ hsCode: "4203.10", description: "Men's leather jacket", manufacturerCountry: "PK" });
    expect(normalizeProductCustoms({ manufacturerCountry: "Pakistan" }).manufacturerCountry).toBe("");
    expect(normalizeProductCustoms(null)).toEqual({ hsCode: "", description: "", manufacturerCountry: "" });
  });
});

describe("the customs details of an order line", () => {
  const store = { hsCode: "4203.10", manufacturerCountry: "PK" };
  const products = {
    a1: { hsCode: "6201.40", description: "Men's textile jacket", manufacturerCountry: "CN" },
    b2: { hsCode: "", description: "", manufacturerCountry: "" },
  };

  it("uses the product's own code, description and country", () => {
    expect(lineCustoms({ productId: "a1" }, products, store))
      .toEqual({ hsCode: "620140", hsSource: "product", description: "Men's textile jacket", manufacturerCountry: "CN" });
  });

  it("falls back to the store defaults where the product has none, or is unknown", () => {
    expect(lineCustoms({ productId: "b2" }, products, store)).toEqual({ hsCode: "420310", hsSource: "store", description: "", manufacturerCountry: "PK" });
    expect(lineCustoms({ productId: "zz" }, products, store).hsSource).toBe("store");
    expect(lineCustoms({}, undefined, store).hsCode).toBe("420310");
  });

  it("says when there is no HS code at all", () => {
    expect(lineCustoms({ productId: "b2" }, products, {})).toEqual({ hsCode: "", hsSource: "", description: "", manufacturerCountry: "PK" });
  });
});
