import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// How promotions and a coupon combine (src/lib/discountStacking.js), and that the cart price check
// (/api/coupons/validate), checkout pricing and the storefront display all agree, and that a used-up promotion or
// coupon is left out of the order (with a message) instead of failing it.
//
// Automatic coupons and promotions change every cart in a database, and test files run in parallel against one
// shared database, so this file points MONGODB_URI (read by the app's dbConnect()) at its own database and drops it.
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  u.pathname = "/pairo_stacking_test";
  process.env.MONGODB_URI = u.toString();
}

vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(null) }));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }), getClientIp: () => "203.0.113.9" }));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: async () => ({ success: true }) }));
vi.mock("@/services/shipping/ShippingService", () => ({
  shippingService: { getRatesForAddress: vi.fn(async () => ({ shippingEnabled: false, rates: [] })) },
}));
vi.mock("@/lib/stripe", () => ({ default: { paymentIntents: { create: vi.fn(), update: vi.fn() } } }));
vi.mock("@/lib/marketing/capture-hook", () => ({ scheduleCapture: () => {} }));

import { stackDiscounts, toCouponRules, skippedOfferMessage } from "@/lib/discountStacking";
import Product from "@/models/Product";
import Discount from "@/models/Discount";
import Promotion from "@/models/Promotion";
import Order from "@/models/Order";
import PromotionCustomerUsage from "@/models/PromotionCustomerUsage";
import { computeAuthoritativeCheckout, PriceChangedError } from "@/lib/checkoutPricing";
import { POST as validateCoupon } from "@/app/api/coupons/validate/route";
import { getDisplayPricing } from "@/lib/displayPricing";
import { buildStorefrontPricing } from "@/lib/storefrontPricing";

// ---------------------------------------------------------------- pure rules

const L = (price, quantity, over = {}) => ({ price, quantity, compareAtPrice: null, productIds: [`p${price}`], categoryIds: ["c1"], ...over });
const coupon = (over = {}) => toCouponRules({ type: "percentage", value: 30, minPurchase: 0, minQuantity: 0, maxDiscountAmount: null, specificProducts: [], specificCategories: [], excludeSaleItems: false, combineWithPromotions: false, ...over });
const promo = (lineDiscounts, over = {}) => ({ id: "promo1", title: "Promo", discountAmount: lineDiscounts.reduce((s, x) => s + x, 0), lineDiscounts, combineWithCoupons: false, ...over });

describe("stacking rules (pure)", () => {
  it("not allowed: the coupon skips promoted lines and still applies to the others", () => {
    const r = stackDiscounts({ lines: [L(250, 3), L(100, 1)], promotions: [promo([250, 0])], coupon: coupon() });
    expect(r.promotionTotal).toBe(250);
    expect(r.couponAmount).toBe(30); // 30% of the $100 line only
    expect(r.lines.map((l) => l.couponBlocked)).toEqual([true, false]);
    expect(r.discountTotal).toBe(280);
  });

  it("allowed on both sides: promotion first, then the coupon's percentage of what is left of the line", () => {
    const r = stackDiscounts({ lines: [L(250, 3), L(100, 1)], promotions: [promo([250, 0], { combineWithCoupons: true })], coupon: coupon({ combineWithPromotions: true }) });
    expect(r.couponAmount).toBe(180); // 30% of (750 - 250) + 30% of 100
    expect(r.lines.map((l) => l.couponDiscount)).toEqual([150, 30]);
    expect(r.discountTotal).toBe(430);
  });

  it("both settings must be true for stacking on a line", () => {
    const couponOnly = stackDiscounts({ lines: [L(100, 1)], promotions: [promo([20])], coupon: coupon({ combineWithPromotions: true }) });
    const promoOnly = stackDiscounts({ lines: [L(100, 1)], promotions: [promo([20], { combineWithCoupons: true })], coupon: coupon() });
    expect(couponOnly.coupon).toMatchObject({ applied: false, reason: "not_combinable" });
    expect(promoOnly.coupon).toMatchObject({ applied: false, reason: "not_combinable" });
  });

  it("fixed-amount coupon: off the remaining eligible subtotal after promotions (allowed) or the unpromoted lines (not allowed)", () => {
    const lines = [L(100, 1), L(50, 1)];
    const allowed = stackDiscounts({ lines, promotions: [promo([90, 0], { combineWithCoupons: true })], coupon: coupon({ type: "fixed", value: 40, combineWithPromotions: true }) });
    expect(allowed.couponAmount).toBe(40);
    expect(allowed.lines.map((l) => l.couponBase)).toEqual([10, 50]);
    const notAllowed = stackDiscounts({ lines, promotions: [promo([90, 0])], coupon: coupon({ type: "fixed", value: 80 }) });
    expect(notAllowed.couponAmount).toBe(50); // never more than the unpromoted $50
  });

  it("a BOGO line counts as promoted as a whole, even though only one unit was free", () => {
    const r = stackDiscounts({ lines: [L(250, 3)], promotions: [promo([250])], coupon: coupon() });
    expect(r.coupon).toMatchObject({ applied: false, reason: "not_combinable" });
  });

  it("excludeSaleItems still applies on top of a promotion", () => {
    const sale = { compareAtPrice: 300 };
    const r = stackDiscounts({ lines: [L(250, 1, sale), L(100, 1)], promotions: [promo([25, 10], { combineWithCoupons: true })], coupon: coupon({ excludeSaleItems: true, combineWithPromotions: true }) });
    expect(r.lines.map((l) => l.couponCovers)).toEqual([false, true]);
    expect(r.couponAmount).toBe(27); // 30% of (100 - 10)
  });

  it("the cap applies to the stacked amount", () => {
    const r = stackDiscounts({ lines: [L(1000, 1)], promotions: [promo([100], { combineWithCoupons: true })], coupon: coupon({ maxDiscountAmount: 50, combineWithPromotions: true }) });
    expect(r.couponAmount).toBe(50);
  });

  it("minimum spend is measured after promotions", () => {
    const lines = [L(250, 1), L(100, 1)];
    const r = stackDiscounts({ lines, promotions: [promo([100, 0])], coupon: coupon({ minPurchase: 300 }) });
    expect(r.afterPromotions).toBe(250);
    expect(r.coupon).toMatchObject({ applied: false, reason: "min_purchase" });
    expect(stackDiscounts({ lines, promotions: [], coupon: coupon({ minPurchase: 300 }) }).coupon.applied).toBe(true);
  });

  it("a line never loses more than its total, whatever the promotions add up to", () => {
    const r = stackDiscounts({ lines: [L(50, 1)], promotions: [promo([40]), promo([40], { id: "promo2" })], coupon: null });
    expect(r.promotions.map((p) => p.discountAmount)).toEqual([40, 10]);
    expect(r.discountTotal).toBe(50);
  });

  it("messages", () => {
    expect(skippedOfferMessage("Buy 2 get 1 free", "limit_reached")).toBe("‘Buy 2 get 1 free’ has reached its usage limit and isn’t applied to this order.");
    expect(skippedOfferMessage("Buy 2 get 1 free", "already_used")).toBe("You’ve already used ‘Buy 2 get 1 free’ — it’s not applied to this order.");
  });
});

// ---------------------------------------------------------------- the real cart check, checkout and display

const TAG = `stack${Date.now()}`;
const CAT = new mongoose.Types.ObjectId();
const OTHER_CAT = new mongoose.Types.ObjectId();
let jacket; // $250, regular $300, in CAT
let cap; // $100, in OTHER_CAT
const ADDRESS = { fullName: "Stack Tester", street: "1 Test Street", city: "Austin", country: "United States", countryCode: "US", zip: "73301", phone: "5550100" };
const line = (p, quantity) => ({ id: p._id.toString(), _id: p._id.toString(), name: p.name, price: p.price, compareAtPrice: p.compareAtPrice, categories: p.categories.map(String), quantity });

const validate = async (body) => {
  const res = await validateCoupon(new Request("http://localhost/api/coupons/validate", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  return { status: res.status, data: await res.json() };
};
const price = (items, over = {}) => computeAuthoritativeCheckout({ items, financials: {}, checkoutEmail: `${TAG}@example.test`, orderUserId: null, dryRun: true, ...over });

const makeCoupon = (extra = {}) => Discount.create({
  code: `${TAG}-${Math.random().toString(36).slice(2, 7)}`.toUpperCase(), type: "percentage", value: 30,
  autoApply: true, autoApplyLabel: "New Year sale", isActive: true, usagePerUserLimit: null,
  startDate: new Date(Date.now() - 60000), endDate: new Date(Date.now() + 7 * 864e5), ...extra,
});
const makeBogo = (extra = {}) => Promotion.create({
  title: "Buy 2 get 1 free", isAutomatic: true, adminStatus: "Active", priority: 1,
  actions: [{ type: "bxgy", bxgyConfig: { buyType: "category", buyTargetIds: [String(CAT)], buyQty: 2, getType: "category", getTargetIds: [String(CAT)], getQty: 1, discountType: "free" } }],
  usageLimits: { maxTotalUses: null, maxUsesPerCustomer: null }, ...extra,
});

describe("validate, checkout and display agree", () => {
  beforeAll(async () => {
    const dbConnect = (await import("@/lib/db")).default;
    await dbConnect();
    expect(mongoose.connection.name).toBe("pairo_stacking_test");
    await mongoose.connection.dropDatabase();
    jacket = await Product.create({ name: `${TAG} Jacket`, slug: `${TAG}-jacket`, price: 250, compareAtPrice: 300, categories: [CAT], status: "Published", productType: "simple", manageStock: false });
    cap = await Product.create({ name: `${TAG} Cap`, slug: `${TAG}-cap`, price: 100, categories: [OTHER_CAT], status: "Published", productType: "simple", manageStock: false });
  });

  afterEach(async () => {
    await Discount.deleteMany({});
    await Promotion.deleteMany({});
    await Order.deleteMany({});
    await PromotionCustomerUsage.deleteMany({});
  });

  afterAll(async () => {
    if (mongoose.connection.name === "pairo_stacking_test") await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  const cart = () => [line(jacket, 3), line(cap, 1)];

  it("combine off: BOGO on the jackets, the 30% coupon only on the cap, the same in the cart and at checkout", async () => {
    const c = await makeCoupon();
    await makeBogo();
    const v = await validate({ code: "", items: cart() });
    expect(v.status).toBe(200);
    expect(v.data.discountAmount).toBe(280);
    expect(v.data.code).toBe(c.code);
    expect(v.data.appliedPromotions.map((p) => [p.title, p.discountAmount])).toEqual([["Buy 2 get 1 free", 250], ["New Year sale", 30]]);
    expect(v.data.lineBreakdown.map((l) => l.discount)).toEqual([250, 30]);
    const co = await price(cart());
    expect(co.finalDiscountTotal).toBe(280);
    expect(co.authoritativeTotal).toBe(850 - 280);
    expect(co.appliedPromoCode).toBe(c.code);
  });

  it("combine on (both sides): the coupon takes 30% of what is left of the jackets after the free one", async () => {
    await makeCoupon({ combineWithPromotions: true });
    await makeBogo({ combineWithCoupons: true });
    const v = await validate({ code: "", items: cart() });
    expect(v.data.discountAmount).toBe(430); // 250 free + 30% of 500 + 30% of 100
    const co = await price(cart());
    expect(co.finalDiscountTotal).toBe(430);
  });

  it("a typed coupon code follows the same rule", async () => {
    const typed = await Discount.create({ code: `${TAG}-TEN`.toUpperCase(), type: "percentage", value: 10, isActive: true, usagePerUserLimit: null });
    await makeBogo();
    const v = await validate({ code: typed.code, items: cart() });
    expect(v.data).toMatchObject({ success: true, code: typed.code, isAutomatic: false, discountAmount: 260 });
    const co = await price(cart(), { financials: { promoCode: typed.code } });
    expect(co.finalDiscountTotal).toBe(260);
    // On promoted lines only, it can't be combined: the shopper is told when applying it.
    const onlyJackets = await validate({ code: typed.code, items: [line(jacket, 3)] });
    expect(onlyJackets.status).toBe(400);
    expect(onlyJackets.data.error).toMatch(/can.t be combined/);
  });

  it("a typed code used up before checkout: refused when applied, left out at checkout (the sale still applies)", async () => {
    const typed = await Discount.create({ code: `${TAG}-GONE`.toUpperCase(), type: "percentage", value: 50, isActive: true, usagePerUserLimit: null, usageLimit: 1, usageCount: 1 });
    await makeCoupon();
    const v = await validate({ code: typed.code, items: [line(cap, 1)] });
    expect(v.status).toBe(400);
    expect(v.data.error).toMatch(/usage limit/);
    const co = await price([line(cap, 1)], { financials: { promoCode: typed.code } });
    expect(co.finalDiscountTotal).toBe(30); // the automatic 30% instead
    expect(co.discountNotices.map((n) => n.message)).toEqual([`The code ${typed.code} is no longer available, so it isn’t applied to this order.`]);
    expect(co.appliedPromoCode).not.toBe(typed.code);
  });

  it("the storefront shows the stacked price when both apply unconditionally, and checkout charges it", async () => {
    const c = await makeCoupon({ combineWithPromotions: true });
    const p = await Promotion.create({ title: "Outerwear 20%", isAutomatic: true, adminStatus: "Active", combineWithCoupons: true, actions: [{ type: "percentage_discount", target: "category", targetIds: [String(CAT)], value: 20 }], usageLimits: { maxTotalUses: null, maxUsesPerCustomer: null } });
    const pricing = buildStorefrontPricing({ autoDiscount: c.toObject(), promotions: [p.toObject()] });
    const shown = getDisplayPricing({ _id: jacket._id.toString(), price: 250, compareAtPrice: 300, categories: [String(CAT)] }, pricing);
    expect(shown.final).toBe(140); // 250 → 200 → 140
    const v = await validate({ code: "", items: [line(jacket, 1)] });
    const co = await price([line(jacket, 1)]);
    expect(250 - v.data.discountAmount).toBe(shown.final);
    expect(co.authoritativeTotal).toBe(shown.final);
    // Without combining, the product shows the promotion's price only, and checkout agrees.
    await Discount.updateOne({ _id: c._id }, { combineWithPromotions: false });
    const off = getDisplayPricing({ _id: jacket._id.toString(), price: 250, compareAtPrice: 300, categories: [String(CAT)] }, buildStorefrontPricing({ autoDiscount: { ...c.toObject(), combineWithPromotions: false }, promotions: [p.toObject()] }));
    expect(off.final).toBe(200);
    expect((await price([line(jacket, 1)])).authoritativeTotal).toBe(200);
  });

  it("a promotion at its total usage limit is skipped with a message, and the order goes ahead", async () => {
    await makeCoupon();
    await makeBogo({ usageLimits: { maxTotalUses: 5, currentTotalUses: 5, maxUsesPerCustomer: null } });
    const v = await validate({ code: "", items: cart() });
    expect(v.data.discountAmount).toBe(255); // the coupon on everything: 30% of 850
    expect(v.data.notices.map((n) => n.message)).toEqual(["‘Buy 2 get 1 free’ has reached its usage limit and isn’t applied to this order."]);
    const co = await price(cart());
    expect(co.finalDiscountTotal).toBe(255);
    expect(co.discountNotices).toHaveLength(1);
  });

  it("a returning customer over the per-customer limit: skipped with a message, no error", async () => {
    await makeCoupon();
    const bogo = await makeBogo({ usageLimits: { maxTotalUses: null, maxUsesPerCustomer: 1 } });
    const email = `${TAG}-returning@example.test`;
    await Order.create({ orderNumber: `${TAG}-1`, status: "Delivered", customer: { email }, items: [], financials: { subtotal: 750, total: 500, appliedPromotions: [{ promotionId: bogo._id, title: bogo.title, discountAmount: 250 }] } });
    const v = await validate({ code: "", items: cart(), email });
    expect(v.data.notices.map((n) => n.message)).toEqual(["You’ve already used ‘Buy 2 get 1 free’ — it’s not applied to this order."]);
    expect(v.data.discountAmount).toBe(255);
    const co = await price(cart(), { checkoutEmail: email });
    expect(co.finalDiscountTotal).toBe(255);
    // A first-time shopper still gets it.
    expect((await validate({ code: "", items: cart(), email: `${TAG}-new@example.test` })).data.discountAmount).toBe(280);
  });

  it("the automatic coupon at its usage limit: skipped with a message instead of an error", async () => {
    await makeCoupon({ usageLimit: 3, usageCount: 3 });
    await makeBogo();
    const v = await validate({ code: "", items: cart() });
    expect(v.data.discountAmount).toBe(250);
    expect(v.data.notices.map((n) => n.message)).toEqual(["‘New Year sale’ has reached its usage limit and isn’t applied to this order."]);
    const co = await price(cart());
    expect(co.finalDiscountTotal).toBe(250);
  });

  it("a discount used up after the cart was priced: checkout asks to confirm the new total, never charges it silently", async () => {
    await makeCoupon();
    const bogo = await makeBogo({ usageLimits: { maxTotalUses: 1, currentTotalUses: 0, maxUsesPerCustomer: null } });
    const shown = (await validate({ code: "", items: cart() })).data.discountAmount; // 280
    await Promotion.updateOne({ _id: bogo._id }, { "usageLimits.currentTotalUses": 1 }); // someone else took the last one
    const err = await price(cart(), { financials: { discountTotal: shown }, priceCheck: true }).catch((e) => e);
    expect(err).toBeInstanceOf(PriceChangedError);
    expect(err.message).toMatch(/has reached its usage limit/);
    expect(err.total).toBe(850 - 255);
    // Confirmed with the new total: goes through.
    const ok = await price(cart(), { financials: { discountTotal: 255 }, priceCheck: true });
    expect(ok.authoritativeTotal).toBe(595);
  });

  it("a limit hit at commit time (a race) is not oversold: the order stops with the new total", async () => {
    await makeCoupon();
    await makeBogo({ usageLimits: { maxTotalUses: 1, currentTotalUses: 0, maxUsesPerCustomer: null } });
    const spy = vi.spyOn(Promotion, "findOneAndUpdate").mockImplementationOnce(() => Promise.resolve(null)); // the other order won
    const { POST } = await import("@/app/api/checkout/route");
    const body = (discountTotal, key) => ({
      turnstileToken: "t", idempotencyKey: `${TAG}-${key}`, customerEmail: `${TAG}-race@example.test`, shippingAddress: ADDRESS,
      financials: { discountTotal }, items: cart(),
    });
    const res = await POST(new Request("http://localhost/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(280, "a")) }));
    const data = await res.json();
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect(data).toMatchObject({ priceChanged: true });
    expect(data.error).toMatch(/Buy 2 get 1 free/);
    expect(await Order.countDocuments({ idempotencyKey: `${TAG}-a` })).toBe(0);
    // Nothing was counted for the order that didn't happen.
    expect((await Discount.findOne({})).usageCount).toBe(0);

    // A real order: the promotion's last use is taken, the next shopper gets the coupon on everything and a message.
    const placed = await POST(new Request("http://localhost/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(280, "b")) }));
    expect(placed.status).toBe(200);
    const order = await Order.findOne({ idempotencyKey: `${TAG}-b` }).lean();
    expect(order.financials.total).toBe(570);
    expect(order.financials.appliedPromotions.map((p) => p.title)).toEqual(["Buy 2 get 1 free", "New Year sale"]);
    const next = await validate({ code: "", items: cart() });
    expect(next.data.discountAmount).toBe(255);
    expect(next.data.notices).toHaveLength(1);
  });
});
