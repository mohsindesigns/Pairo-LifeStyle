// The storefront price display (src/lib/displayPricing.js) must show what checkout charges. Pure tests: the DB models
// checkout reads are stubbed with in-memory products/coupons, and the REAL checkout pricing code
// (computeAuthoritativeCheckout, evaluateAutoDiscount, calculateEligibleSubtotal, applyDiscountCap) runs against them.
import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ products: [], discounts: [] }));

vi.mock("@/models/Product", () => ({
  default: {
    find: vi.fn(() => {
      const docs = () => Promise.resolve(db.products);
      return { select: docs, lean: docs, session: () => ({ select: docs, lean: docs }) };
    }),
  },
}));
vi.mock("@/models/Discount", () => ({
  default: {
    find: vi.fn(() => ({ session: () => ({ lean: () => Promise.resolve(db.discounts) }), lean: () => Promise.resolve(db.discounts) })),
    findOne: vi.fn((q) => Promise.resolve(db.discounts.find((d) => d.code === q.code) || null)),
    updateOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
  },
}));
vi.mock("@/lib/promotionEngine/Engine", () => ({
  default: { evaluate: vi.fn(async () => ({ appliedPromotions: [], discountTotal: 0, freeShipping: false })) },
}));
vi.mock("@/services/shipping/ShippingService", () => ({
  shippingService: { getRatesForAddress: vi.fn(async () => ({ shippingEnabled: true, rates: [] })) },
}));

import { computeAuthoritativeCheckout } from "@/lib/checkoutPricing";
import { evaluateAutoDiscount, publicAutoDiscount } from "@/lib/autoDiscount";
import {
  getDisplayPricing,
  computeAutoDiscountForCart,
  cartLineBreakdown,
  discountRows,
  allocateCents,
  guaranteedPrice,
  round2,
  saleTone,
  contrastRatio,
  DEFAULT_SALE_COLOR,
} from "@/lib/displayPricing";
import { buildStorefrontPricing } from "@/lib/storefrontPricing";

const OUTERWEAR = "64b000000000000000000c01";
const ACCESSORIES = "64b000000000000000000c02";
const pid = (n) => `64b0000000000000000000${String(n).padStart(2, "0")}`;

const product = (n, price, compareAtPrice = null, categories = [OUTERWEAR]) => ({ _id: pid(n), name: `P${n}`, price, compareAtPrice, categories, collections: [] });

const coupon = (over = {}) => ({
  _id: "64b0000000000000000000d1",
  code: "NEWYEAR",
  autoApply: true,
  autoApplyLabel: "New Year sale",
  type: "percentage",
  value: 30,
  minPurchase: 0,
  minQuantity: 0,
  isActive: true,
  isDeleted: false,
  usageCount: 0,
  usageLimit: null,
  usagePerUserLimit: null,
  maxDiscountAmount: null,
  specificProducts: [],
  specificCategories: [],
  excludeSaleItems: false,
  saleColor: "#C8102E",
  ...over,
});

const line = (p, quantity) => ({ id: p._id, _id: p._id, name: p.name, price: p.price, compareAtPrice: p.compareAtPrice, categories: p.categories, quantity });

async function checkoutDiscount(lines) {
  const res = await computeAuthoritativeCheckout({ items: lines, financials: {}, referralCode: null, checkoutEmail: null, orderUserId: null, dryRun: true });
  return res;
}

const pricingFor = (d) => buildStorefrontPricing({ autoDiscount: d, promotions: [] });

beforeEach(() => {
  db.products = [];
  db.discounts = [];
});

describe("getDisplayPricing: the product price shoppers see", () => {
  it("regular $300, sale $250, 30% automatic sale: $175 with both prices struck and a named badge", () => {
    const p = getDisplayPricing(product(1, 250, 300), pricingFor(coupon()));
    expect(p).toMatchObject({ regular: 300, sale: 250, final: 175, onSale: true, promoApplied: true, promoPercent: 30, percentOff: 42 });
    expect(p.discountLabel).toBe("New Year sale −30%");
    expect(p.notes).toEqual([]);
    expect(guaranteedPrice(product(1, 250, 300), pricingFor(coupon()))).toBe(175);
  });

  it("no sale at all: just the price", () => {
    const p = getDisplayPricing(product(1, 250, 300), null);
    expect(p).toMatchObject({ regular: 300, sale: 250, final: 250, promoApplied: false, discountLabel: null, percentOff: 17 });
  });

  it("excludeSaleItems: a marked-down item keeps its sale price, a full-price item gets the sale", () => {
    const pricing = pricingFor(coupon({ excludeSaleItems: true }));
    expect(getDisplayPricing(product(1, 250, 300), pricing)).toMatchObject({ final: 250, promoApplied: false, notes: [] });
    expect(getDisplayPricing(product(2, 300), pricing)).toMatchObject({ final: 210, promoApplied: true });
  });

  it("specific products / categories: only eligible products show the sale", () => {
    const byCat = pricingFor(coupon({ specificCategories: [ACCESSORIES] }));
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), byCat).promoApplied).toBe(false);
    expect(getDisplayPricing(product(2, 100, null, [{ _id: ACCESSORIES, name: "Acc" }]), byCat).final).toBe(70);
    const byProduct = pricingFor(coupon({ specificProducts: [pid(3)] }));
    expect(getDisplayPricing(product(3, 100), byProduct).final).toBe(70);
    expect(getDisplayPricing(product(4, 100), byProduct).promoApplied).toBe(false);
  });

  it("cart-level conditions never show a reduced price, only a note", () => {
    const cases = [
      [{ minPurchase: 200 }, "New Year sale: Extra 30% off orders over $200"],
      [{ minQuantity: 2 }, "New Year sale: Extra 30% off orders of 2+ items"],
      [{ firstOrderOnly: true }, "New Year sale: Extra 30% off your first order"],
      [{ userRegistrationRequired: true }, "New Year sale: Extra 30% off when signed in"],
      [{ newsletterSubscribedOnly: true }, "New Year sale: Extra 30% off for newsletter subscribers"],
      [{ specificCustomerEmails: ["a@b.co"] }, "New Year sale: Extra 30% off for selected customers"],
      [{ firstOrderOnly: true, minPurchase: 200 }, "New Year sale: Extra 30% off your first order over $200"],
    ];
    for (const [over, note] of cases) {
      const p = getDisplayPricing(product(1, 250, 300), pricingFor(coupon(over)));
      expect(p.final).toBe(250);
      expect(p.promoApplied).toBe(false);
      expect(p.notes).toEqual([note]);
      expect(guaranteedPrice(product(1, 250, 300), pricingFor(coupon(over)))).toBe(250);
    }
    // Not on sale: no "Extra".
    expect(getDisplayPricing(product(2, 300), pricingFor(coupon({ firstOrderOnly: true }))).notes).toEqual(["New Year sale: 30% off your first order"]);
  });

  it("a cap: reduced price only while one unit stays under it, else 'up to $X off'", () => {
    const pricing = pricingFor(coupon({ maxDiscountAmount: 50 }));
    expect(getDisplayPricing(product(1, 100), pricing)).toMatchObject({ final: 70, promoApplied: true, fineprint: ["Up to $50 off per order"] });
    const big = getDisplayPricing(product(2, 250, 300), pricing);
    expect(big).toMatchObject({ final: 250, promoApplied: false });
    expect(big.notes).toEqual(["New Year sale: Extra 30% off, up to $50 off"]);
  });

  it("a fixed-amount automatic coupon is a note, never subtracted from the product", () => {
    const p = getDisplayPricing(product(1, 250, 300), pricingFor(coupon({ type: "fixed", value: 20 })));
    expect(p).toMatchObject({ final: 250, promoApplied: false });
    expect(p.notes).toEqual(["New Year sale: $20 off your order"]);
  });

  it("dates are honoured on the client clock: a sale that ended (or hasn't started) is not shown", () => {
    const pricing = pricingFor(coupon({ startDate: "2026-12-01T00:00:00Z", endDate: "2026-12-31T23:59:59Z" }));
    expect(getDisplayPricing(product(1, 100), pricing, { now: Date.parse("2026-12-15T00:00:00Z") }).final).toBe(70);
    expect(getDisplayPricing(product(1, 100), pricing, { now: Date.parse("2027-01-01T00:00:01Z") }).final).toBe(100);
    expect(getDisplayPricing(product(1, 100), pricing, { now: Date.parse("2026-11-30T00:00:00Z") }).final).toBe(100);
  });

  it("a per-customer limit still shows the price, with the limit in small print, and keeps it out of structured data", () => {
    const pricing = pricingFor(coupon({ usagePerUserLimit: 1 }));
    const p = getDisplayPricing(product(1, 100), pricing);
    expect(p).toMatchObject({ final: 70, universal: false, fineprint: ["Limit 1 order per customer"] });
    expect(guaranteedPrice(product(1, 100), pricing)).toBe(100);
  });

  it("publicAutoDiscount carries the storefront fields but no usage counts or customer emails", () => {
    const pub = publicAutoDiscount(coupon({ usageCount: 7, specificCustomerEmails: ["secret@x.co"], redeemedFingerprints: ["abc"] }));
    expect(pub).toMatchObject({ excludeSaleItems: false, customersOnly: true, productIds: [], categoryIds: [], saleColor: "#C8102E" });
    const json = JSON.stringify(pub);
    expect(json).not.toContain("secret@x.co");
    expect(json).not.toContain("usageCount");
    expect(json).not.toContain("abc");
  });
});

describe("display math equals what checkout charges (real computeAuthoritativeCheckout, stubbed DB)", () => {
  const carts = {
    "whole-dollar prices, sale + full price + quantities": () => [line(product(1, 250, 300), 1), line(product(2, 120), 2), line(product(3, 45, 60, [ACCESSORIES]), 3)],
    "cent prices": () => [line(product(1, 33.33), 3), line(product(2, 99.99, 120), 1), line(product(3, 0.05), 7)],
  };
  const coupons = {
    "30% storewide": coupon(),
    "30%, sale items excluded": coupon({ excludeSaleItems: true }),
    "30% on accessories only": coupon({ specificCategories: [ACCESSORIES] }),
    "30% capped at $50": coupon({ maxDiscountAmount: 50 }),
    "15% storewide": coupon({ value: 15 }),
  };

  for (const [cartName, makeCart] of Object.entries(carts)) {
    for (const [couponName, c] of Object.entries(coupons)) {
      it(`${cartName} / ${couponName}`, async () => {
        const lines = makeCart();
        db.products = lines.map((l) => ({ _id: l.id, name: l.name, price: l.price, compareAtPrice: l.compareAtPrice, categories: l.categories }));
        db.discounts = [c];

        const server = await checkoutDiscount(lines);
        const auto = await evaluateAutoDiscount({ cartSubtotal: server.authoritativeSubtotal, items: lines });
        const pricing = pricingFor(c);

        // 1. The cart-level helper reproduces the server amount to the cent.
        const helper = computeAutoDiscountForCart(pricing.autoDiscount, lines);
        expect(helper.amount).toBe(auto.applied ? auto.amount : 0);
        expect(helper.amount).toBe(round2(server.finalDiscountTotal));

        // 2. The cart's Discount rows and per-line notes add up to exactly that amount.
        if (!auto.applied) {
          expect(server.finalDiscountTotal).toBe(0);
          return;
        }
        const appliedPromo = { appliedPromotions: [{ code: c.code, title: "New Year sale", type: c.type, value: c.value, discountAmount: auto.amount, isSitewide: true }] };
        const rows = discountRows(appliedPromo, auto.amount);
        expect(rows).toEqual([expect.objectContaining({ label: "New Year sale (−30%)".replace("30", String(c.value)), amount: auto.amount, isSitewide: true })]);
        const perLine = cartLineBreakdown(lines, appliedPromo, pricing);
        expect(round2(perLine.reduce((s, l) => s + l.discount, 0))).toBe(auto.amount);
        // Lines the coupon doesn't cover get no share.
        perLine.forEach((l, i) => {
          if (!(computeAutoDiscountForCart({ ...pricing.autoDiscount, maxDiscountAmount: null }, [lines[i]]).eligibleSubtotal > 0)) expect(l.discount).toBe(0);
        });

        // 3. The product-level prices: where a reduced price is shown, its per-item savings add up to what
        //    checkout takes (no cap involved and every unit discount a whole number of cents, as with dollar prices).
        const shown = lines.map((l) => getDisplayPricing(l, pricing));
        const shownSavings = round2(shown.reduce((s, p, i) => s + (p.sale - p.final) * lines[i].quantity, 0));
        const exactCents = lines.every((l) => Number.isInteger(round2(l.price * c.value) ));
        if (c.maxDiscountAmount === null && exactCents) expect(shownSavings).toBe(round2(server.finalDiscountTotal));
        // Otherwise, without a cap (a cap is per order and shown as "Up to $X off per order"), the shown savings stay
        // within half a cent per unit of what checkout takes: the product page prices one unit, rounded to cents.
        const units = lines.reduce((s, l) => s + l.quantity, 0);
        if (c.maxDiscountAmount === null) expect(Math.abs(shownSavings - server.finalDiscountTotal)).toBeLessThanOrEqual(0.005 * units + 1e-9);
      });
    }
  }

  it("the per-unit price of a single item equals the checkout total for that item alone", async () => {
    for (const price of [250, 99.99, 33.33, 0.05, 1234.56]) {
      const l = line(product(1, price), 1);
      db.products = [{ _id: l.id, name: "x", price, compareAtPrice: null, categories: l.categories }];
      db.discounts = [coupon()];
      const server = await checkoutDiscount([l]);
      const shown = getDisplayPricing(l, pricingFor(coupon()));
      // What the card charges in cents (create-payment-intent rounds the total once).
      expect(shown.final).toBe(Math.round(server.authoritativeTotal * 100) / 100);
    }
  });
});

describe("cart helpers", () => {
  it("allocateCents always adds up to the amount", () => {
    expect(allocateCents(10, [1, 1, 1])).toEqual([3.34, 3.33, 3.33]);
    expect(allocateCents(29.997, [99.99, 0])).toEqual([30, 0]);
    expect(allocateCents(0, [1, 2])).toEqual([0, 0]);
    const parts = allocateCents(75.01, [250, 120, 45, 33.33]);
    expect(round2(parts.reduce((s, x) => s + x, 0))).toBe(75.01);
  });

  it("several applied promotions: one row each, adding up to the server total", () => {
    const rows = discountRows({ appliedPromotions: [
      { promotionId: "a", title: "Winter", type: "percentage_discount", value: 10, discountAmount: 12.345 },
      { promotionId: "b", title: "Bundle", type: "bundle", discountAmount: 5 },
    ] }, 17.35);
    expect(rows.map((r) => r.label)).toEqual(["Winter (−10%)", "Bundle"]);
    expect(round2(rows.reduce((s, r) => s + r.amount, 0))).toBe(17.35);
  });
});

describe("automatic promotions in the snapshot", () => {
  const promo = (over = {}) => ({
    _id: "64b0000000000000000000e1", title: "Outerwear week", priority: 0, stackable: false, exclusive: false,
    conditions: {}, actions: [{ type: "percentage_discount", target: "category", targetIds: [OUTERWEAR], value: 20 }],
    usageLimits: { maxTotalUses: null, currentTotalUses: 0, maxUsesPerCustomer: null }, ...over,
  });

  it("an unconditional automatic promotion that doesn't combine: the coupon is left off its products only", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo()] });
    expect(s.autoDiscount).toEqual(expect.objectContaining({ code: "NEWYEAR", combineWithPromotions: false }));
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s)).toMatchObject({ final: 80, discountLabel: "Outerwear week −20%" });
    // A product the promotion doesn't touch still gets the coupon (checkout applies it line by line).
    expect(getDisplayPricing(product(2, 100, null, [ACCESSORIES]), s)).toMatchObject({ final: 70, discountLabel: "New Year sale −30%" });
  });

  it("both sides allow combining: the stacked price (coupon on what is left after the promotion)", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon({ combineWithPromotions: true }), promotions: [promo({ combineWithCoupons: true })] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s)).toMatchObject({ final: 56, discountLabel: "Outerwear week −20% + New Year sale −30%" });
    // Only one side allowing it is not enough.
    const coupOnly = buildStorefrontPricing({ autoDiscount: coupon({ combineWithPromotions: true }), promotions: [promo()] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), coupOnly).final).toBe(80);
    const promoOnly = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo({ combineWithCoupons: true })] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), promoOnly).final).toBe(80);
  });

  it("a conditional automatic promotion: the coupon becomes a note on its products, the promotion a note", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo({ conditions: { operator: "AND", rules: [{ field: "subtotal", op: ">=", value: 500 }] } })] });
    const p = getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s);
    expect(p.final).toBe(100);
    expect(p.notes).toEqual(["Outerwear week: 20% off on qualifying orders", "New Year sale: 30% off (unless another offer on this item applies)"]);
    expect(getDisplayPricing(product(2, 100, null, [ACCESSORIES]), s).final).toBe(70);
    // When the two combine, whether the promotion applies or not, the coupon is sure: its price is shown.
    const both = buildStorefrontPricing({ autoDiscount: coupon({ combineWithPromotions: true }), promotions: [promo({ combineWithCoupons: true, conditions: { operator: "AND", rules: [{ field: "subtotal", op: ">=", value: 500 }] } })] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), both).final).toBe(70);
  });

  it("a BOGO promotion that doesn't combine makes the coupon a note on its products", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo({ actions: [{ type: "bxgy", bxgyConfig: { buyType: "category", buyTargetIds: [OUTERWEAR], buyQty: 2, getType: "category", getTargetIds: [OUTERWEAR], getQty: 1, discountType: "free" } }] })] });
    const p = getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s);
    expect(p).toMatchObject({ final: 100, badges: ["Buy 2, get 1 free"] });
    expect(p.notes).toEqual(["New Year sale: 30% off (unless another offer on this item applies)"]);
  });

  it("free shipping never stops the coupon", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo({ actions: [{ type: "free_shipping", target: "shipping" }] })] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s).final).toBe(70);
  });

  it("BOGO / tier / bundle rules give a badge only, never a changed price", () => {
    const s = buildStorefrontPricing({ promotions: [promo({ actions: [{ type: "bxgy", bxgyConfig: { buyType: "category", buyTargetIds: [OUTERWEAR], buyQty: 2, getType: "category", getTargetIds: [OUTERWEAR], getQty: 1, discountType: "free" } }] })] });
    const p = getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s);
    expect(p).toMatchObject({ final: 100, promoApplied: false, badges: ["Buy 2, get 1 free"] });
  });

  it("a promotion that a higher-priority, non-stackable one can block is not shown as a price", () => {
    const s = buildStorefrontPricing({ promotions: [promo(), promo({ _id: "64b0000000000000000000e2", title: "VIP", priority: 5, conditions: { field: "customer_type", op: "==", value: "returning" } })] });
    expect(getDisplayPricing(product(1, 100, null, [OUTERWEAR]), s).final).toBe(100);
  });

  it("a promotion at its total usage limit isn't advertised", () => {
    const s = buildStorefrontPricing({ autoDiscount: coupon(), promotions: [promo({ usageLimits: { maxTotalUses: 5, currentTotalUses: 5 } })] });
    expect(s.promotions).toEqual([]);
    expect(s.autoDiscount).not.toBeNull();
  });
});

describe("sale colour", () => {
  it("the default red passes 4.5:1 on white and is used as is", () => {
    const t = saleTone(DEFAULT_SALE_COLOR);
    expect(contrastRatio(DEFAULT_SALE_COLOR, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(t).toMatchObject({ text: "#c8102e", pillBg: "#c8102e", pillText: "#ffffff", adjusted: false });
  });

  it("a light colour: the price uses a darkened shade, the badge stays readable", () => {
    for (const c of ["#FFD400", "#FF6B6B", "#7DD3FC", "#cccccc", "#ffffff"]) {
      const t = saleTone(c);
      expect(t.adjusted).toBe(true);
      expect(contrastRatio(t.text, "#ffffff")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.pillBg, t.pillText)).toBeGreaterThanOrEqual(4.5);
    }
    // Yellow keeps its colour on the badge, with dark text.
    expect(saleTone("#FFD400")).toMatchObject({ pillBg: "#ffd400", pillText: "#111111" });
  });

  it("an invalid value falls back to the default", () => {
    expect(saleTone("red").color).toBe("#c8102e");
    expect(saleTone(undefined).color).toBe("#c8102e");
  });
});
