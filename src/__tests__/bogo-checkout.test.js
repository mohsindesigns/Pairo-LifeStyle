import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// Automatic promotions change every cart in the database, so this file uses its own database (dropped at the end).
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  u.pathname = "/pairo_bogo_checkout_test";
  process.env.MONGODB_URI = u.toString();
}

vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(null) }));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }), getClientIp: () => "203.0.113.9" }));
vi.mock("@/services/shipping/ShippingService", () => ({
  shippingService: { getRatesForAddress: vi.fn(async () => ({ shippingEnabled: true, rates: [] })) },
}));
vi.mock("@/lib/stripe", () => ({ default: { paymentIntents: { create: vi.fn(), update: vi.fn() } } }));

import Product from "@/models/Product";
import Category from "@/models/Category";
import Promotion from "@/models/Promotion";
import Discount from "@/models/Discount";
import { computeAuthoritativeCheckout } from "@/lib/checkoutPricing";
import { buildStorefrontPricing } from "@/lib/storefrontPricing";
import { loadBogoNames } from "@/lib/bogoOffers";
import { normalizeBogoConfig } from "@/lib/bogo";
import { cartLineBreakdown, discountRows } from "@/lib/displayPricing";
import { POST as validateCoupon } from "@/app/api/coupons/validate/route";

// The same cart priced three ways must agree: the cart price check (/api/coupons/validate, what the cart, drawer and
// checkout show), the authoritative checkout pricing (what the COD order and the card PaymentIntent charge), and the
// display split of the server's numbers (discount rows and per-line notes).
const TAG = `bogo${Date.now()}`;
let jackets;
let A, B, C, cap, sizedCap;
const line = (p, quantity = 1, extra = {}) => ({ id: p._id.toString(), _id: p._id.toString(), name: p.name, price: p.price, quantity, ...extra });
const validate = async (items, code = "") => {
  const res = await validateCoupon(new Request("http://localhost/api/coupons/validate", { method: "POST", body: JSON.stringify({ code, items }), headers: { "content-type": "application/json" } }));
  return { status: res.status, data: await res.json() };
};
const checkout = (items, promoCode = null) => computeAuthoritativeCheckout({
  items, financials: { promoCode }, checkoutEmail: `${TAG}@example.test`, orderUserId: null, dryRun: true,
});
const makePromo = (bxgyConfig, extra = {}) => Promotion.create({
  title: `${TAG} Buy 2 get 1 free`, isAutomatic: true, adminStatus: "Active", priority: 10,
  usageLimits: { maxTotalUses: null, maxUsesPerCustomer: null },
  actions: [{ type: "bxgy", bxgyConfig }], ...extra,
});
const anyJackets = (extra = {}) => ({
  getMode: "any", buyType: "category", buyTargetIds: [String(jackets._id)], buyQty: 2,
  getType: "category", getTargetIds: [String(jackets._id)], getQty: 1, discountType: "free", ...extra,
});
const giftCap = (giftId, extra = {}) => ({
  getMode: "gift", buyType: "category", buyTargetIds: [String(jackets._id)], buyQty: 2,
  getType: "product", getTargetIds: [String(giftId)], getQty: 1, discountType: "free", ...extra,
});

/** Validate and checkout agree on the discount, and the display rows add up to it. */
async function priced(items, code = null) {
  const v = await validate(items, code || "");
  const c = await checkout(items, code);
  expect(v.status).toBe(200);
  expect(c.finalDiscountTotal).toBe(v.data.discountAmount);
  const rows = discountRows(v.data, v.data.discountAmount);
  expect(Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100).toBe(v.data.discountAmount);
  return { v: v.data, c, lines: cartLineBreakdown(items, v.data, null) };
}

describe("BOGO: cart check, checkout and display agree", () => {
  beforeAll(async () => {
    const dbConnect = (await import("@/lib/db")).default;
    await dbConnect();
    expect(mongoose.connection.name).toBe("pairo_bogo_checkout_test");
    await mongoose.connection.dropDatabase();
    jackets = await Category.create({ name: "Jackets", slug: `${TAG}-jackets` });
    const mk = (name, price, extra = {}) => Product.create({ name, slug: `${TAG}-${name.toLowerCase().replace(/\s+/g, "-")}`, price, status: "Published", productType: "simple", manageStock: false, ...extra });
    A = await mk("Jacket A", 300, { categories: [jackets._id] });
    B = await mk("Jacket B", 250, { categories: [jackets._id] });
    C = await mk("Jacket C", 200, { categories: [jackets._id] });
    cap = await mk("Cap", 40);
    sizedCap = await mk("Sized Cap", 40, {
      productType: "variable",
      attributes: [{ name: "Size", type: "size", values: [{ label: "S", value: "S" }, { label: "M", value: "M" }] }],
      variantCombinations: [{ title: "S", price: 40, stock: 5 }, { title: "M", price: 40, stock: 5 }],
    });
  });

  afterEach(async () => {
    await Promotion.deleteMany({ title: new RegExp(`^${TAG}`) });
    await Discount.deleteMany({ code: new RegExp(`^${TAG}`, "i") });
  });

  afterAll(async () => {
    if (mongoose.connection.name === "pairo_bogo_checkout_test") await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it("any item: 2 jackets get nothing and a nudge; 3 get the cheapest free, on its own line", async () => {
    const promo = await makePromo(anyJackets());
    const two = await priced([line(A), line(B)]);
    expect(two.v.discountAmount).toBe(0);
    expect(two.v.bogoOffers[0]).toEqual(expect.objectContaining({ promotionId: String(promo._id), nudge: "Add 1 more jacket to get the cheapest one free", freeUnits: 0 }));

    const three = await priced([line(A), line(B), line(C)]);
    expect(three.v.discountAmount).toBe(200);
    expect(three.c.authoritativeTotal).toBe(550);
    expect(three.lines[2]).toEqual(expect.objectContaining({ discount: 200, final: 0, labels: [promo.title] }));
    expect(three.lines[0].discount).toBe(0);
    expect(discountRows(three.v, three.v.discountAmount)[0].label).toBe(promo.title);
  });

  it("any item: worth up to $150, and repeat with 6 jackets", async () => {
    await makePromo(anyJackets({ maxFreeValue: 150 }));
    const capped = await priced([line(A), line(B), line(C)]);
    expect(capped.v.discountAmount).toBe(150);
    expect(capped.c.authoritativeTotal).toBe(600);
    await Promotion.deleteMany({ title: new RegExp(`^${TAG}`) });

    await makePromo(anyJackets());
    const six = await priced([line(A, 2), line(B, 2), line(C, 2)]);
    expect(six.v.discountAmount).toBe(400);
    await Promotion.deleteMany({ title: new RegExp(`^${TAG}`) });

    await makePromo(anyJackets({ repeat: false }));
    expect((await priced([line(A, 2), line(B, 2), line(C, 2)])).v.discountAmount).toBe(200);
  });

  it("gift: earned gift is offered with its sizes; in the cart it is free; the client price is never trusted", async () => {
    const promo = await makePromo(giftCap(sizedCap._id));
    const earned = await priced([line(A), line(B)]);
    expect(earned.v.discountAmount).toBe(0);
    expect(earned.v.bogoOffers[0]).toEqual(expect.objectContaining({ mode: "gift", giftsMissing: 1 }));
    expect(earned.v.bogoOffers[0].gifts[0]).toEqual(expect.objectContaining({ name: "Sized Cap", productType: "variable" }));
    expect(earned.v.bogoOffers[0].gifts[0].attributes[0].values.map((v) => v.label)).toEqual(["S", "M"]);

    // The browser says the gift costs $0: the server re-prices it at $40 and takes the $40 off.
    const gift = line(sizedCap, 1, { price: 0, selectedOptions: { Size: "M" }, giftOf: String(promo._id) });
    const withGift = await priced([line(A), line(B), gift]);
    expect(withGift.c.authoritativeSubtotal).toBe(590);
    expect(withGift.v.discountAmount).toBe(40);
    expect(withGift.c.authoritativeTotal).toBe(550);
    expect(withGift.v.bogoOffers[0]).toEqual(expect.objectContaining({ giftsMissing: 0, freeByLine: { 2: 1 } }));

    // Buy requirement no longer met: the gift is charged at its price.
    const lost = await priced([line(A), gift]);
    expect(lost.v.discountAmount).toBe(0);
    expect(lost.c.authoritativeTotal).toBe(340);
    expect(lost.v.bogoOffers[0].freeByLine).toEqual({});
  });

  it("gift line counts as promoted for a coupon that doesn't combine with promotions", async () => {
    await makePromo(giftCap(cap._id));
    const coupon = await Discount.create({ code: `${TAG}TEN`.toUpperCase(), type: "percentage", value: 10, isActive: true, usagePerUserLimit: null, combineWithPromotions: false });
    const res = await priced([line(A), line(B), line(cap, 1, { giftOf: "x" })], coupon.code);
    // $40 gift free; 10% of the two jackets ($550) = $55; the gift line is left alone by the coupon.
    expect(res.v.discountAmount).toBe(95);
    expect(res.c.authoritativeTotal).toBe(590 - 95);
  });

  it("existing (legacy) BOGO without the new fields keeps its meaning, except the overlap fix", async () => {
    // Saved before getMode/repeat existed: raw insert, so the schema defaults don't fill them in.
    await Promotion.collection.insertOne({
      title: `${TAG} legacy`, isAutomatic: true, adminStatus: "Active", priority: 10, conditions: {},
      usageLimits: { maxTotalUses: null, maxUsesPerCustomer: null },
      actions: [{ type: "bxgy", target: "cart", bxgyConfig: { buyType: "category", buyTargetIds: [String(jackets._id)], buyQty: 2, getType: "category", getTargetIds: [String(jackets._id)], getQty: 1, discountType: "free", discountValue: 100, mustBeSameProduct: false, useCheapest: true } }],
    });
    expect((await priced([line(A), line(B)])).v.discountAmount).toBe(0);
    expect((await priced([line(A, 2), line(B, 2), line(C, 2)])).v.discountAmount).toBe(400);
  });

  it("storefront badge is worded from the rule", async () => {
    const promo = await makePromo(giftCap(cap._id));
    const names = await loadBogoNames([normalizeBogoConfig(promo.actions[0].bxgyConfig)]);
    const pricing = buildStorefrontPricing({ promotions: [promo.toObject()], names });
    expect(pricing.promotions[0]).toEqual(expect.objectContaining({ kind: "badge", badge: "Buy 2 jackets, get a free Cap" }));
    const any = buildStorefrontPricing({ promotions: [(await makePromo(anyJackets())).toObject()], names });
    expect(any.promotions[0].badge).toBe("Buy 2, get 1 free");
  });
});
