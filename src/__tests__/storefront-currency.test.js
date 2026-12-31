// Storefront money in the store currency: pairolifestyle.com (USD) must read exactly as before, pairo.pk (PKR) reads
// "Rs 39,200". Pure tests, no database.
import { describe, it, expect } from "vitest";
import { getDisplayPricing, offText, typedAmount, fixedAmount, localeAmount } from "@/lib/displayPricing";
import { buildStorefrontPricing, publicPromotion } from "@/lib/storefrontPricing";
import { publicSaleCountdown } from "@/lib/saleCountdown";
import { shippingRowText, shippingNoteText } from "@/lib/useShippingEstimate";
import { localizeGiftBudgets, SECTION_DEFAULTS } from "@/lib/section-defaults";

const OUTERWEAR = "64b000000000000000000c01";
const product = (price, compareAtPrice = null) => ({ _id: "64b000000000000000000001", name: "P", price, compareAtPrice, categories: [OUTERWEAR], collections: [] });
const coupon = (over = {}) => ({
  _id: "64b0000000000000000000d1", code: "NEWYEAR", autoApply: true, autoApplyLabel: "New Year sale", type: "percentage", value: 30,
  minPurchase: 0, minQuantity: 0, isActive: true, isDeleted: false, usageCount: 0, usageLimit: null, usagePerUserLimit: null,
  maxDiscountAmount: null, specificProducts: [], specificCategories: [], excludeSaleItems: false, saleColor: "#C8102E", ...over,
});
const promo = (action, over = {}) => ({
  _id: "64b0000000000000000000e1", title: "Outerwear week", priority: 0, stackable: false, exclusive: false, conditions: {},
  actions: [action], usageLimits: { maxTotalUses: null, currentTotalUses: 0, maxUsesPerCustomer: null }, ...over,
});

describe("amount helpers", () => {
  it("USD reads exactly like the old template strings", () => {
    expect(typedAmount(25, "USD")).toBe("$25");
    expect(typedAmount(24.5, "USD")).toBe("$24.5");
    expect(fixedAmount(1234.5, "USD")).toBe(`$${(1234.5).toFixed(2)}`);
    expect(fixedAmount(25, "USD")).toBe("$25.00");
    expect(localeAmount(1250, "USD")).toBe(`$${(1250).toLocaleString()}`);
    expect(offText("fixed", 20)).toBe("$20 off");
  });

  it("PKR is whole rupees with separators", () => {
    expect(typedAmount(7000, "PKR")).toBe("Rs 7,000");
    expect(fixedAmount(39200.4, "PKR")).toBe("Rs 39,200");
    expect(localeAmount(39200, "PKR")).toBe("Rs 39,200");
    expect(offText("fixed", 5600, "PKR")).toBe("Rs 5,600 off");
  });
});

describe("getDisplayPricing notes in the store currency", () => {
  it("a fixed automatic coupon note: USD unchanged, PKR in rupees (from the snapshot or the option)", () => {
    const usd = buildStorefrontPricing({ autoDiscount: coupon({ type: "fixed", value: 20 }), promotions: [] });
    expect(usd.currency).toBe("USD");
    expect(getDisplayPricing(product(250), usd).notes).toEqual(["New Year sale: $20 off your order"]);

    const pkr = buildStorefrontPricing({ autoDiscount: coupon({ type: "fixed", value: 5600 }), promotions: [], currency: "pkr" });
    expect(pkr.currency).toBe("PKR");
    expect(getDisplayPricing(product(70000), pkr).notes).toEqual(["New Year sale: Rs 5,600 off your order"]);
    expect(getDisplayPricing(product(70000), usd, { currency: "PKR" }).notes).toEqual(["New Year sale: Rs 20 off your order"]);
  });

  it("minimum spend and caps", () => {
    const pkr = buildStorefrontPricing({ autoDiscount: coupon({ minPurchase: 56000, maxDiscountAmount: 14000 }), promotions: [], currency: "PKR" });
    expect(getDisplayPricing(product(70000), pkr).notes).toEqual(["New Year sale: 30% off orders over Rs 56,000, up to Rs 14,000 off"]);
  });
});

describe("promotion badges in the store currency", () => {
  it("fixed amount, fixed price and quantity tiers", () => {
    const fixed = { type: "fixed_discount", target: "category", targetIds: [OUTERWEAR], value: 25 };
    expect(publicPromotion(promo(fixed)).badge).toBe("$25 off");
    expect(publicPromotion(promo({ ...fixed, value: 7000 }), null, "PKR").badge).toBe("Rs 7,000 off");
    const now = { type: "fixed_product_price", target: "product", targetIds: [OUTERWEAR], value: 199 };
    expect(publicPromotion(promo(now)).badge).toBe("now $199");
    expect(publicPromotion(promo({ ...now, value: 55720 }), null, "PKR").badge).toBe("now Rs 55,720");
    const tier = { type: "quantity_tier", target: "cart", quantityTiers: [{ quantity: 2, priceType: "fixed_discount", value: 10 }] };
    expect(publicPromotion(promo(tier)).badge).toBe("Buy 2+, save $10");
    expect(publicPromotion(promo({ ...tier, quantityTiers: [{ quantity: 2, priceType: "fixed_discount", value: 2800 }] }), null, "PKR").badge).toBe("Buy 2+, save Rs 2,800");
  });
});

describe("countdown banner and shipping texts", () => {
  const cd = { _id: "64b000000000000000000001", code: "X", type: "fixed", value: 20, endDate: new Date("2027-02-01T00:00:00Z"), countdown: { enabled: true } };
  it("countdown fixed amount", () => {
    expect(publicSaleCountdown(cd).off).toBe("$20");
    expect(publicSaleCountdown({ ...cd, value: 5600 }, "PKR").off).toBe("Rs 5,600");
  });
  it("shipping row and note", () => {
    const s = { freeShippingOver: 200, cheapestRate: 15, allFree: false };
    expect(shippingRowText(s, 0)).toBe("Free over $200");
    expect(shippingNoteText({ ...s, freeShippingOver: 0 })).toBe("Shipping from $15, calculated at checkout");
    expect(shippingRowText({ ...s, freeShippingOver: 56000 }, 0, "PKR")).toBe("Free over Rs 56,000");
    expect(shippingNoteText({ ...s, freeShippingOver: 0, cheapestRate: 4200 }, "PKR")).toBe("Shipping from Rs 4,200, calculated at checkout");
  });
});

describe("corporate gifting budget options", () => {
  const defaults = SECTION_DEFAULTS.corporate_gifting_form.budgets.map((b) => b.label);
  it("the default USD list stays as it is in USD, becomes rupees (x280) in PKR", () => {
    expect(defaults).toEqual(["Under $50", "$50 to $100", "$100 to $200", "$200+", "Flexible"]);
    expect(localizeGiftBudgets(defaults, "USD")).toEqual(defaults);
    expect(localizeGiftBudgets(defaults, "PKR")).toEqual(["Under Rs 14,000", "Rs 14,000 to Rs 28,000", "Rs 28,000 to Rs 56,000", "Rs 56,000+", "Flexible"]);
  });
  it("options the admin wrote are left alone", () => {
    const own = ["Under Rs 10,000", "Flexible"];
    expect(localizeGiftBudgets(own, "PKR")).toBe(own);
  });
});
