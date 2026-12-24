// The DHL undertaking rules (src/lib/undertaking.js): pure, no database.
import { describe, it, expect } from "vitest";
import {
  normalizeMaterials,
  needsUndertaking,
  materialText,
  undertakingSettings,
  undertakingSettingsError,
  undertakingLines,
  chooseLines,
  undertakingDocument,
  cleanImageUrl,
  DEFAULT_UNDERTAKING,
} from "@/lib/undertaking";
import { normalizeProductCustoms } from "@/lib/customs";
import { buildCustomsLines } from "@/lib/dhl/payload";
import { buildUndertakingPdf } from "@/lib/undertakingPdf";

const order = {
  orderNumber: "PL-10482",
  createdAt: new Date("2026-12-22T09:08:00Z"),
  shippingAddress: { fullName: "Sarah Mitchell", city: "London", country: "United Kingdom" },
  dhl: { shipmentTrackingNumber: "4829103357", environment: "production" },
  items: [
    { productId: "a", name: "Shearling Aviator Jacket", selectedVariant: { title: "Brown / L" }, quantity: 1, priceAtPurchase: 289 },
    { productId: "b", name: "Custom Varsity Jacket", quantity: 2, refundedQuantity: 2, priceAtPurchase: 219 },
    { productId: "c", name: "Cotton Logo Hoodie", quantity: 2, priceAtPurchase: 49 },
  ],
};
const productCustoms = {
  a: { description: "Men's Polyester Jacket with Faux Fur Collar", hsCode: "6201.40", materials: [{ part: "Collar", material: "faux_fur", details: "100% polyester" }] },
  b: { description: "", materials: [{ part: "Sleeves", material: "cow_leather" }] },
  c: { description: "", materials: [{ material: "textile", details: "100% cotton" }] },
};
const store = { hsCode: "4203.10", manufacturerCountry: "PK" };

describe("materials", () => {
  it("keeps known materials only, tidied, and drops empty rows", () => {
    expect(normalizeMaterials([
      { part: "  Collar ", material: "faux_fur", details: " 100%   polyester " },
      { part: "Body", material: "mink" },
      { part: "", material: "" },
      "nope",
    ])).toEqual([{ part: "Collar", material: "faux_fur", details: "100% polyester" }]);
    expect(normalizeMaterials(undefined)).toEqual([]);
  });

  it("asks for a letter for fur, leather and the like, not for textiles", () => {
    expect(needsUndertaking([{ material: "faux_fur" }])).toBe(true);
    expect(needsUndertaking([{ material: "textile" }])).toBe(false);
    expect(needsUndertaking([])).toBe(false);
  });

  it("states a material as the letter prints it", () => {
    expect(materialText({ part: "Collar", material: "faux_fur", details: "100% polyester" })).toBe("Collar: artificial (faux) fur, 100% polyester");
    expect(materialText({ part: "", material: "textile", details: "100% cotton" })).toBe("Synthetic / textile, 100% cotton");
  });

  it("is saved with the product's customs details", () => {
    expect(normalizeProductCustoms({ hsCode: "6201.40", materials: [{ material: "wool", part: "Body" }] }).materials)
      .toEqual([{ part: "Body", material: "wool", details: "" }]);
  });
});

describe("an order's lines", () => {
  const lines = undertakingLines(order, productCustoms, store);

  it("lists the lines still being shipped, named as on the customs invoice", () => {
    expect(lines.map((l) => l.index)).toEqual([0, 2]); // line 1 was fully refunded
    const invoice = buildCustomsLines(order, { totalWeight: 2, hsCode: store.hsCode, manufacturerCountry: "PK", fallbackDescription: "Apparel", productCustoms });
    expect(lines.map((l) => l.name)).toEqual(invoice.lineItems.map((l) => l.description));
    expect(lines[0]).toMatchObject({ name: "Men's Polyester Jacket with Faux Fur Collar", storeName: "Shearling Aviator Jacket - Brown / L", hsCode: "6201.40", needed: true });
    expect(lines[1]).toMatchObject({ name: "Cotton Logo Hoodie", quantity: 2, hsCode: "4203.10", needed: false });
  });

  it("picks the lines that need a letter unless staff tick others", () => {
    expect(chooseLines(lines, undefined).map((l) => l.index)).toEqual([0]);
    expect(chooseLines(lines, "").map((l) => l.index)).toEqual([0]);
    expect(chooseLines(lines, "0,2").map((l) => l.index)).toEqual([0, 2]);
    expect(chooseLines(lines, [2, 1, "x", -1]).map((l) => l.index)).toEqual([2]); // 1 isn't being shipped
    expect(chooseLines(lines, []).map((l) => l.index)).toEqual([]);
  });
});

describe("the letter", () => {
  const settings = undertakingSettings({ signatories: [{ name: "Mohsin A.", title: "Shipping Manager" }] });
  const lines = chooseLines(undertakingLines(order, productCustoms, store), "0,2");

  it("comes from Farman Traders at Tariq Road by default", () => {
    expect(settings.letterhead.companyName).toBe("Farman Traders");
    expect(settings.letterhead.address).toBe("5th Floor Z House, Gohar Rabi Center, Tariq Road, Karachi");
    expect(settings.enabled).toBe(true);
    expect(settings.useSignatureImages).toBe(false);
  });

  it("prints a point per material found, then the general points", () => {
    const letter = undertakingDocument({ order, lines, settings, signatory: settings.signatories[0], now: new Date("2026-12-24T10:00:00Z") });
    expect(letter.intro).toMatch(/^We, Farman Traders, the shipper/);
    expect(letter.points[0]).toBe(DEFAULT_UNDERTAKING.materialClauses.faux_fur);
    expect(letter.points.slice(1)).toEqual(DEFAULT_UNDERTAKING.generalPoints);
    expect(letter.items[0]).toEqual({ name: "Men's Polyester Jacket with Faux Fur Collar", hsCode: "6201.40", quantity: 1, declared: "Collar: artificial (faux) fur, 100% polyester" });
    expect(letter.waybill).toBe("4829103357");
    expect(letter.reference).toBe("UND-PL-10482");
    expect(letter.date).toBe("24 December 2026");
    expect(letter.signatory).toEqual({ name: "Mohsin A.", title: "Shipping Manager" });
  });

  it("never puts a test label's waybill on a letter to DHL", () => {
    const letter = undertakingDocument({ order: { ...order, dhl: { shipmentTrackingNumber: "123", environment: "test" } }, lines, settings });
    expect(letter.waybill).toBe("");
    expect(letter.signatory).toBeNull();
  });

  it("makes a PDF", async () => {
    const letter = undertakingDocument({ order, lines, settings, signatory: null });
    const pdf = await buildUndertakingPdf(letter, {});
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("settings", () => {
  it("keeps only safe image addresses", () => {
    expect(cleanImageUrl("/uploads/stamp-1.png")).toBe("/uploads/stamp-1.png");
    expect(cleanImageUrl("https://res.cloudinary.com/x/image/upload/sig.png")).toBe("https://res.cloudinary.com/x/image/upload/sig.png");
    expect(cleanImageUrl("http://example.com/a.png")).toBe("");
    expect(cleanImageUrl("javascript:alert(1)")).toBe("");
    expect(cleanImageUrl("/uploads/../secret")).toBe("");
  });

  it("says what is wrong instead of dropping what staff typed", () => {
    expect(undertakingSettingsError(null)).toMatch(/wrong format/);
    expect(undertakingSettingsError({ letterhead: { companyName: " " } })).toMatch(/company name/);
    expect(undertakingSettingsError({ letterhead: { email: "nope" } })).toMatch(/valid email/);
    expect(undertakingSettingsError({ stampUrl: "http://10.0.0.1/x.png" })).toMatch(/media library/);
    expect(undertakingSettingsError({ signatories: [{ name: "", title: "Manager" }] })).toMatch(/needs a name/);
    expect(undertakingSettingsError({ letterhead: { companyName: "Farman Traders" }, signatories: [{ name: "A" }] })).toBe("");
  });

  it("drops unknown fields and fills defaults", () => {
    const s = undertakingSettings({ evil: 1, letterhead: { companyName: "X", logoUrl: "http://bad" }, generalPoints: [] });
    expect(s).not.toHaveProperty("evil");
    expect(s.letterhead.logoUrl).toBe("");
    expect(s.generalPoints).toEqual([]);
    expect(s.materialClauses.cow_leather).toBe(DEFAULT_UNDERTAKING.materialClauses.cow_leather);
  });
});
