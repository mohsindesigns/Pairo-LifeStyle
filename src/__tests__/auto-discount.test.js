import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// A live automatic coupon changes every cart in the database, and test files run in parallel (each in its own
// process) against one shared database. So this file points MONGODB_URI, which the app's dbConnect() reads, at its
// own database for this process only, and drops it at the end: its coupons never reach other suites.
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  u.pathname = "/pairo_autodiscount_test";
  process.env.MONGODB_URI = u.toString();
}

// Routes/pricing are called directly: no real session, captcha, rate limit, shipping rules or Stripe.
vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(null) }));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }), getClientIp: () => "203.0.113.9" }));
vi.mock("@/services/shipping/ShippingService", () => ({
  shippingService: { getRatesForAddress: vi.fn(async () => ({ shippingEnabled: true, rates: [] })) },
}));
vi.mock("@/lib/stripe", () => ({ default: { paymentIntents: { create: vi.fn(), update: vi.fn() } } }));

import Product from "@/models/Product";
import Discount from "@/models/Discount";
import { getActiveAutoDiscount, evaluateAutoDiscount, publicAutoDiscount } from "@/lib/autoDiscount";
import { computeAuthoritativeCheckout } from "@/lib/checkoutPricing";
import { POST as validateCoupon } from "@/app/api/coupons/validate/route";

// Site-wide automatic coupon (Discount.autoApply): applied with no code typed, in the cart price check
// (/api/coupons/validate) and in the authoritative checkout pricing.
const TAG = `auto${Date.now()}`;
let product;
const line = (p, quantity) => ({ id: p._id.toString(), _id: p._id.toString(), name: p.name, price: p.price, quantity });
const validate = async (body) => {
  const res = await validateCoupon(new Request("http://localhost/api/coupons/validate", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
  return { status: res.status, data: await res.json() };
};
const makeAuto = (extra = {}) => Discount.create({
  code: `${TAG}-${Math.random().toString(36).slice(2, 7)}`.toUpperCase(), type: "percentage", value: 30,
  autoApply: true, autoApplyLabel: "New Year Sale", isActive: true, usagePerUserLimit: null,
  startDate: new Date(Date.now() - 60000), endDate: new Date(Date.now() + 7 * 864e5), ...extra,
});

describe("site-wide automatic coupon", () => {
  beforeAll(async () => {
    const dbConnect = (await import("@/lib/db")).default; // the app's own connection, now on the isolated database
    await dbConnect();
    expect(mongoose.connection.name).toBe("pairo_autodiscount_test");
    await mongoose.connection.dropDatabase(); // start clean (a crashed earlier run may have left coupons here)
    product = await Product.create({ name: `${TAG} Jacket`, slug: `${TAG}-jacket`, price: 100, status: "Published", productType: "simple", manageStock: false });
  });

  afterEach(async () => { await Discount.deleteMany({ code: new RegExp(`^${TAG}`, "i") }); });

  afterAll(async () => {
    if (mongoose.connection.name === "pairo_autodiscount_test") await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it("finds the live coupon and exposes only public fields", async () => {
    const d = await makeAuto({ minPurchase: 50 });
    const found = await getActiveAutoDiscount();
    expect(String(found._id)).toBe(String(d._id));
    expect(publicAutoDiscount(found)).toEqual(expect.objectContaining({ code: d.code, label: "New Year Sale", type: "percentage", value: 30, minPurchase: 50 }));
    expect(publicAutoDiscount(found)).not.toHaveProperty("usageCount");
  });

  it("ignores coupons that are off, not started, expired, used up or not automatic", async () => {
    await makeAuto({ isActive: false });
    await makeAuto({ startDate: new Date(Date.now() + 864e5) });
    await makeAuto({ endDate: new Date(Date.now() - 1000) });
    await makeAuto({ usageLimit: 2, usageCount: 2 });
    await makeAuto({ autoApply: false });
    expect(await getActiveAutoDiscount()).toBeNull();
  });

  it("picks the biggest percentage when several are live", async () => {
    await makeAuto({ value: 20 });
    const big = await makeAuto({ value: 30 });
    expect(String((await getActiveAutoDiscount())._id)).toBe(String(big._id));
  });

  it("computes 30% of the cart, and explains a minimum spend that isn't met", async () => {
    await makeAuto();
    const ok = await evaluateAutoDiscount({ cartSubtotal: 200, items: [line(product, 2)] });
    expect(ok).toEqual(expect.objectContaining({ applied: true, amount: 60 }));

    await Discount.deleteMany({ code: new RegExp(`^${TAG}`, "i") });
    await makeAuto({ minPurchase: 500 });
    const short = await evaluateAutoDiscount({ cartSubtotal: 200, items: [line(product, 2)] });
    expect(short.applied).toBe(false);
    expect(short.reason).toMatch(/500/);
  });

  it("the cart price check applies it with no code, and a typed code still overrides it", async () => {
    const d = await makeAuto();
    const auto = await validate({ code: "", cartSubtotal: 200, items: [line(product, 2)] });
    expect(auto.status).toBe(200);
    expect(auto.data).toEqual(expect.objectContaining({ success: true, code: d.code, isAutomatic: true, discountAmount: 60 }));
    expect(auto.data.appliedPromotions[0]).toEqual(expect.objectContaining({ title: "New Year Sale", isSitewide: true }));
    expect(auto.data.autoDiscount).toEqual(expect.objectContaining({ applied: true, amount: 60, label: "New Year Sale" }));

    const manual = await Discount.create({ code: `${TAG}-TEN`.toUpperCase(), type: "percentage", value: 10, isActive: true, usagePerUserLimit: null });
    const typed = await validate({ code: manual.code, cartSubtotal: 200, items: [line(product, 2)] });
    expect(typed.data).toEqual(expect.objectContaining({ success: true, code: manual.code, discountAmount: 20 }));
  });

  it("the cart price check reports the missing spend when the cart is below the minimum", async () => {
    await makeAuto({ minPurchase: 500 });
    const res = await validate({ code: "", cartSubtotal: 200, items: [line(product, 2)] });
    expect(res.data.discountAmount || 0).toBe(0);
    expect(res.data.autoDiscount).toEqual(expect.objectContaining({ applied: false, minPurchase: 500 }));
  });

  it("checkout pricing applies it when the order arrives with no code, and records the code", async () => {
    const d = await makeAuto();
    const pricing = await computeAuthoritativeCheckout({
      items: [line(product, 2)], financials: {}, checkoutEmail: `${TAG}@example.test`, orderUserId: null, dryRun: true,
    });
    expect(pricing.finalDiscountTotal).toBe(60);
    expect(pricing.appliedPromoCode).toBe(d.code);
    expect(pricing.finalAppliedPromotions[0]).toEqual(expect.objectContaining({ code: d.code, title: "New Year Sale" }));
  });

  it("checkout pricing charges full price when no automatic coupon is live", async () => {
    const pricing = await computeAuthoritativeCheckout({
      items: [line(product, 2)], financials: {}, checkoutEmail: `${TAG}@example.test`, orderUserId: null, dryRun: true,
    });
    expect(pricing.finalDiscountTotal).toBe(0);
    expect(pricing.appliedPromoCode).toBeNull();
  });
});
