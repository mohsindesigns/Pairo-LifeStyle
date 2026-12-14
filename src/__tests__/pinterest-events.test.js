import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import crypto from "crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

let session = null;
vi.mock("next-auth", () => ({ getServerSession: async () => session, default: () => {} }));
vi.mock("@/app/api/auth/[...nextauth]/route", () => ({ authOptions: {} }));

import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import Category from "@/models/Category";
import Customer from "@/models/Customer";
import { parseMatch, serializeMatch } from "@/lib/pinterestCookies";
import { pinterestRequestContext, sendPinterestPurchaseEvent } from "@/lib/pinterestCapi";
import { POST as matchPOST } from "@/app/api/pinterest/match/route";
import { POST as eventPOST } from "@/app/api/pinterest/event/route";

// Pinterest Add to Cart / Checkout started: the server copy carries the shopper's hashed details, the same external id as
// the browser tag and the product's brand and category, and nothing is sent for a shopper who declined cookies.
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/147.0 Safari/537.36";
const XID = "3f0c1f0e-5a53-4c0e-9c38-2f6d3a6a1b11";
const tag = `pin-${Date.now()}`;

const request = (path, body, cookies = {}) => new NextRequest(`https://pairolifestyle.com${path}`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json", "user-agent": UA, "x-real-ip": "203.0.113.9",
    cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "),
  },
  body: JSON.stringify(body),
});

let product, category, customer, posted;

beforeAll(async () => {
  await dbConnect();
  category = await Category.create({ name: `Shearling Jackets ${tag}`, slug: `shearling-${tag}` });
  product = await Product.create({ name: `Aviator ${tag}`, slug: `aviator-${tag}`, sku: `SKU-${tag}`, price: 249.99, status: "Published", primaryCategory: category._id, categories: [category._id] });
  customer = await Customer.create({ name: "Mary Ann Smith", email: `mary-${tag}@example.com`, password: "x-not-used-1", phone: "+1 415 555 1234", addresses: [{ city: "San Francisco", state: "California", zipCode: "94105", country: "United States", isDefault: true }] });
});

afterAll(async () => {
  await Product.deleteOne({ _id: product?._id });
  await Category.deleteOne({ _id: category?._id });
  await Customer.deleteOne({ _id: customer?._id });
  await mongoose.disconnect();
});

beforeEach(() => {
  session = null;
  posted = [];
  vi.stubEnv("PINTEREST_ACCESS_TOKEN", "pina_test");
  vi.stubEnv("PINTEREST_AD_ACCOUNT_ID", "123");
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    posted.push(JSON.parse(init.body).data[0]);
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const addToCart = (over = {}) => ({
  event: "add_to_cart", eventId: "evt_1700000000_abcd1234", value: 249.99, currency: "USD", path: "/shop/aviator?k=secret",
  items: [{ id: String(product._id), name: "x", price: 249.99, quantity: 1 }], ...over,
});

describe("server copy of cart events", () => {
  it("add to cart carries hashed details, external id, click id, brand and category", async () => {
    const match = { em: sha("buyer@example.com"), ph: sha("14155551234") };
    const res = await eventPOST(request("/api/pinterest/event", addToCart(), { pairo_xid: XID, pairo_match: serializeMatch(match), _epik: "dj0yJnU9abc" }));
    expect(res.status).toBe(200);
    expect(posted).toHaveLength(1);
    const e = posted[0];
    expect(e).toMatchObject({ event_name: "add_to_cart", event_id: "evt_1700000000_abcd1234", action_source: "web" });
    expect(e.event_source_url).not.toContain("secret");
    expect(e.user_data).toEqual({
      em: [match.em], ph: [match.ph], external_id: [sha(XID)],
      client_ip_address: "203.0.113.9", client_user_agent: UA, click_id: "dj0yJnU9abc",
    });
    expect(e.custom_data).toMatchObject({
      currency: "USD", value: "249.99", num_items: 1,
      content_ids: [String(product._id)], content_category: category.name,
      contents: [{ id: String(product._id), item_name: product.name, item_category: category.name, item_price: "249.99", quantity: 1 }],
    });
    expect(e.custom_data.contents[0].item_brand).toBeTruthy();
  });

  it("leaves out details the shopper never gave", async () => {
    await eventPOST(request("/api/pinterest/event", addToCart({ event: "begin_checkout" }), { pairo_xid: XID }));
    expect(posted[0].event_name).toBe("initiate_checkout");
    expect(Object.keys(posted[0].user_data).sort()).toEqual(["client_ip_address", "client_user_agent", "external_id"]);
  });

  it("sends nothing when cookies were declined, or for made-up events and products", async () => {
    await eventPOST(request("/api/pinterest/event", addToCart(), { pairo_xid: XID, pairo_cookie_consent: "declined" }));
    expect((await eventPOST(request("/api/pinterest/event", addToCart({ event: "checkout" })))).status).toBe(400);
    expect((await eventPOST(request("/api/pinterest/event", addToCart({ event: "constructor" })))).status).toBe(400);
    expect((await eventPOST(request("/api/pinterest/event", addToCart({ items: [{ id: "aaaaaaaaaaaaaaaaaaaaaaaa", price: 1, quantity: 1 }] })))).status).toBe(400);
    expect(posted).toHaveLength(0);
  });
});

describe("remembering the shopper", () => {
  const cookies = (res) => ({ xid: res.cookies.get("pairo_xid")?.value, match: parseMatch(res.cookies.get("pairo_match")?.value) });

  it("keeps a guest's details only as hashes, under the id they already have", async () => {
    const res = await matchPOST(request("/api/pinterest/match", { contact: { email: "  Buyer@Example.COM ", phone: "(415) 555-1234", firstName: "Mary", country: "US", state: "California", city: "" } }, { pairo_xid: XID }));
    const { xid, match } = cookies(res);
    expect(xid).toBe(XID);
    expect(match).toEqual({ em: sha("buyer@example.com"), ph: sha("14155551234"), fn: sha("mary"), st: sha("ca"), country: sha("us") });
    expect(res.headers.get("set-cookie")).not.toMatch(/example\.com|5551234/i);
  });

  it("uses a signed-in customer's account id and details", async () => {
    session = { user: { id: String(customer._id) } };
    const { xid, match } = cookies(await matchPOST(request("/api/pinterest/match", {}, { pairo_xid: XID })));
    expect(xid).toBe(String(customer._id));
    expect(match).toMatchObject({ em: sha(customer.email), ph: sha("14155551234"), fn: sha("mary"), ln: sha("ann smith"), ct: sha("sanfrancisco"), st: sha("ca"), zp: sha("94105"), country: sha("us") });
  });

  it("never mixes two people on one device, ignores a bad email, and forgets everything after a decline", async () => {
    const known = { pairo_xid: XID, pairo_match: serializeMatch({ em: sha("first@example.com"), fn: sha("first") }) };
    expect(cookies(await matchPOST(request("/api/pinterest/match", { contact: { email: "second@example.com" } }, known))).match).toEqual({ em: sha("second@example.com") });
    expect(cookies(await matchPOST(request("/api/pinterest/match", { contact: { email: "not-an-email" } }, known))).match).toEqual({ em: sha("first@example.com"), fn: sha("first") });
    const declined = await matchPOST(request("/api/pinterest/match", { contact: { email: "second@example.com" } }, { ...known, pairo_cookie_consent: "declined" }));
    expect(cookies(declined)).toEqual({ xid: "", match: {} });
  });
});

describe("purchase", () => {
  const order = () => ({
    orderNumber: "PAI-9001", customer: { email: "buyer@example.com" }, shippingAddress: { fullName: "Mary Smith", country: "US" },
    items: [{ productId: product._id, sku: "ANY-SKU", name: "Aviator", priceAtPurchase: 249.99, quantity: 2 }], financials: { total: 499.98, currency: "USD" },
  });

  it("uses the same external id and the catalog's product ids", async () => {
    const context = pinterestRequestContext(request("/api/checkout", {}, { pairo_xid: XID, _epik: "dj0yJnU9abc" }));
    await sendPinterestPurchaseEvent(order(), { ...context, clientIp: "203.0.113.9", clientUserAgent: UA });
    expect(posted[0]).toMatchObject({ event_name: "checkout", event_id: "checkout_PAI-9001" });
    expect(posted[0].user_data).toMatchObject({ external_id: [sha(XID)], em: [sha("buyer@example.com")], click_id: "dj0yJnU9abc" });
    expect(posted[0].custom_data).toMatchObject({ content_ids: [String(product._id)], num_items: 2, order_id: "PAI-9001", value: "499.98", content_category: category.name });
  });

  it("is not sent for a buyer who declined cookies", async () => {
    await sendPinterestPurchaseEvent(order(), pinterestRequestContext(request("/api/checkout", {}, { pairo_cookie_consent: "declined" })));
    expect(posted).toHaveLength(0);
  });
});
