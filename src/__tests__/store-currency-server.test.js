import { describe, it, expect, vi, beforeEach } from "vitest";

// A PKR store (pairo.pk) shows rupees in an order email and in the Google Merchant feed; USD stays as it was.
// No database: the models, the store currency and the mailer are stubbed.

const sent = vi.hoisted(() => []);
const store = vi.hoisted(() => ({ currency: "PKR" }));
vi.hoisted(() => {
  process.env.EMAIL_USER = "test-user@example.invalid";
  process.env.EMAIL_PASS = "test-pass";
  process.env.EMAIL_SERVER = "smtp.example.invalid";
  process.env.MERCHANT_FEED_USERNAME = "feed-user";
  process.env.MERCHANT_FEED_PASSWORD = "feed-pass";
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
});

vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: async (m) => { sent.push(m); return { messageId: "test" }; } }) },
}));
vi.mock("@/lib/db", () => ({ default: async () => {} }));
vi.mock("@/lib/storeCurrency-server", () => ({ getStoreCurrency: async () => store.currency, clearStoreCurrencyCache: () => {} }));
vi.mock("@/lib/storefrontPricing", () => ({ getStorefrontPricing: async () => null }));
vi.mock("@/models/SiteConfig", () => {
  const chain = { select() { return chain; }, lean: async () => ({ siteName: "PAIRO", domain: "https://pairo.pk" }) };
  return { default: { findOne: () => chain } };
});
vi.mock("@/models/Product", () => {
  const product = { _id: { toString: () => "6b00000000000000000000aa" }, name: "Shearling Jacket", slug: "shearling-jacket", price: 0, status: "Published", stock: 5 };
  const chain = { populate() { return chain; }, lean: async () => [{ ...product, price: store.price }] };
  return { default: { find: () => chain } };
});

import { sendOrderConfirmation } from "@/lib/email";
import { GET as feed } from "@/app/feed.xml/route";

const order = (currency, total) => ({
  _id: "6b0000000000000000000003",
  orderNumber: "PAI-7001",
  customer: { email: "shopper@example.invalid" },
  shippingAddress: { fullName: "Test Person", street: "1 Test St", city: "Lahore", country: "PK" },
  payment: { status: "Paid" },
  financials: { total, ...(currency ? { currency } : {}) },
  items: [{ name: "Shearling Jacket", quantity: 1, priceAtPurchase: total }],
});

const feedRequest = () => new Request("https://pairo.pk/feed.xml", {
  headers: { authorization: `Basic ${Buffer.from("feed-user:feed-pass").toString("base64")}` },
});

beforeEach(() => { sent.length = 0; });

describe("store currency on the server", () => {
  it("an order saved in PKR is emailed in rupees", async () => {
    await sendOrderConfirmation(order("PKR", 39200));
    const html = sent.at(-1).html;
    expect(html).toContain("Rs 39,200");
    expect(html).not.toContain("$39");
  });

  it("an order without a saved currency is USD, exactly as before", async () => {
    await sendOrderConfirmation(order(null, 139.5));
    const html = sent.at(-1).html;
    expect(html).toContain("$139.5<");
    expect(html).not.toContain("Rs ");
  });

  it("the Merchant feed lists a PKR store's price as \"39200 PKR\"", async () => {
    store.currency = "PKR";
    store.price = 39200;
    const xml = await (await feed(feedRequest())).text();
    expect(xml).toContain("<g:price>39200 PKR</g:price>");
  });

  it("the Merchant feed keeps \"139.99 USD\" for a USD store", async () => {
    store.currency = "USD";
    store.price = 139.99;
    const xml = await (await feed(feedRequest())).text();
    expect(xml).toContain("<g:price>139.99 USD</g:price>");
  });
});
