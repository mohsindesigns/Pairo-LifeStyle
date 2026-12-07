import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// The checkout's "email me about new arrivals and offers" box: saved on the order, and only a
// ticked box subscribes the buyer in Email Marketing.

vi.mock("@/services/shipping/ShippingService", () => ({
  shippingService: { getRatesForAddress: vi.fn(async () => ({ shippingEnabled: false, rates: [] })) },
}));
vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(null) }));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: async () => ({ success: true }) }));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }), getClientIp: () => "203.0.113.9" }));
vi.mock("@/lib/stripe", () => ({ default: { paymentIntents: { create: vi.fn(), update: vi.fn() } } }));
// Run the after-response marketing work here, where the test can wait for it.
const tasks = vi.hoisted(() => []);
vi.mock("@/lib/marketing/capture-hook", () => ({
  scheduleCapture: (_label, task) => { tasks.push(task); },
}));

import Product from "@/models/Product";
import Order from "@/models/Order";
import MarketingContact from "@/models/MarketingContact";

const TAG = `optin${Date.now()}`;
const ADDRESS = { fullName: "Opt Tester", street: "1 Test Street", city: "Austin", country: "United States", countryCode: "US", zip: "73301", phone: "5550100" };

describe("checkout marketing opt-in", () => {
  let jacket;
  const keys = [];
  const emails = [`${TAG}-yes@example.com`, `${TAG}-no@example.com`];

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
    jacket = await Product.create({ id: 8_000_000 + Math.floor(Math.random() * 900_000), name: `Opt-in Jacket ${TAG}`, slug: `optin-jacket-${TAG}`, price: 100, manageStock: true, stock: 10, status: "Published" });
  });

  afterAll(async () => {
    await Order.deleteMany({ idempotencyKey: { $in: keys } });
    await Product.deleteMany({ slug: { $regex: TAG } });
    await MarketingContact.deleteMany({ email: { $in: emails } });
    await mongoose.connection.close();
  });

  async function placeOrder(email, marketingOptIn) {
    const { POST } = await import("@/app/api/checkout/route");
    const idempotencyKey = `${TAG}-${keys.length}`;
    keys.push(idempotencyKey);
    tasks.length = 0;
    const body = {
      turnstileToken: "test",
      idempotencyKey,
      customerEmail: email,
      shippingAddress: ADDRESS,
      financials: {},
      items: [{ id: jacket._id.toString(), name: jacket.name, price: jacket.price, quantity: 1 }],
      ...(marketingOptIn === undefined ? {} : { marketingOptIn }),
    };
    const res = await POST(new Request("http://localhost/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    const data = await res.json();
    expect(res.status, data.error).toBe(200);
    const capture = await import("@/lib/marketing/capture");
    for (const task of tasks) await task(capture);
    return Order.findOne({ idempotencyKey }).lean();
  }

  it("a ticked box is saved on the order and subscribes the buyer", async () => {
    const order = await placeOrder(emails[0], true);
    expect(order.marketingOptIn).toBe(true);
    const contact = await MarketingContact.findOne({ email: emails[0] }).lean();
    expect(contact.status).toBe("subscribed");
    expect(contact.consent?.method).toBe("checkout_checkbox");
  });

  it("an unticked box (or anything but true) records a buyer who is not subscribed", async () => {
    const order = await placeOrder(emails[1], "yes");
    expect(order.marketingOptIn).toBe(false);
    const contact = await MarketingContact.findOne({ email: emails[1] }).lean();
    expect(contact.status).toBe("not_subscribed");
    expect(contact.sources.map((s) => s.type)).toContain("order");
  });
});
