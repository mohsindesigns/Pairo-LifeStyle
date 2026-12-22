import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

// A product's own customs details (Product › Customs): saved through the products API, and used by the order's
// DHL box. Real local MongoDB, documents tagged and removed afterwards; the shared SiteConfig is only read.

dotenv.config({ path: ".env.local" });
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let session = null;
vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(session) }));
vi.mock("@/lib/audit", () => ({ logAction: vi.fn(async () => {}), redactSecrets: (v) => v }));

import Product from "@/models/Product";
import Order from "@/models/Order";

const TAG = `cus${Date.now()}`;
const oid = () => new mongoose.Types.ObjectId();
const call = (handler, init, ctx) => handler(new Request("http://localhost/x", init), ctx);
const ctxOf = (id) => ({ params: Promise.resolve({ id: String(id) }) });
const send = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const superAdmin = () => ({ user: { id: String(oid()), isStaff: true, role: { slug: "super-admin" } } });
const newProduct = (n, extra = {}) =>
  Product.create({ id: 5_000_000 + Math.floor(Math.random() * 900_000), name: `Customs ${n} ${TAG}`, slug: `customs-${n}-${TAG}`, price: 80, status: "Draft", ...extra });

describe("product customs details", () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
    session = superAdmin();
  });

  afterAll(async () => {
    await Product.deleteMany({ slug: { $regex: TAG } });
    await Order.collection.deleteMany({ orderNumber: { $regex: TAG } });
  });

  it("the editor's save stores them tidied, and refuses an HS code that isn't one", async () => {
    const { PUT } = await import("@/app/api/admin/products/route");
    const product = await newProduct("editor");

    const ok = await call(PUT, send("PUT", { id: String(product._id), customs: { hsCode: " 6201.40 ", description: "  Men's  textile jacket ", manufacturerCountry: "cn" } }));
    expect(ok.status).toBe(200);
    expect((await Product.findById(product._id).lean()).customs).toEqual({ hsCode: "6201.40", description: "Men's textile jacket", manufacturerCountry: "CN" });

    const bad = await call(PUT, send("PUT", { id: String(product._id), customs: { hsCode: "6201" } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/at least 6 digits/);
    expect((await Product.findById(product._id).lean()).customs.hsCode).toBe("6201.40"); // unchanged
  });

  it("a new product and the per-product save follow the same rule", async () => {
    const { POST } = await import("@/app/api/admin/products/route");
    const created = await call(POST, send("POST", { name: `Customs new ${TAG}`, slug: `customs-new-${TAG}`, price: 50, customs: { hsCode: "4203.10" } }));
    expect(created.status).toBe(201);
    expect((await created.json()).customs.hsCode).toBe("4203.10");
    expect((await call(POST, send("POST", { name: `Customs bad ${TAG}`, slug: `customs-bad-${TAG}`, price: 50, customs: { hsCode: "leather" } }))).status).toBe(400);

    const { PUT } = await import("@/app/api/admin/products/[id]/route");
    const product = await newProduct("single");
    const bad = await call(PUT, send("PUT", { name: product.name, customs: { hsCode: "12a456" } }), ctxOf(product._id));
    expect(bad.status).toBe(400);
  });

  it("the order's DHL box shows each line's HS code and where it comes from", async () => {
    const { GET } = await import("@/app/api/admin/orders/[id]/dhl/route");
    const own = await newProduct("own", { customs: { hsCode: "6201.40", description: "Men's textile jacket", manufacturerCountry: "CN" } });
    const none = await newProduct("none");
    const { insertedId } = await Order.collection.insertOne({
      orderNumber: `T-${TAG}`,
      status: "Processing",
      customer: { email: `buyer-${TAG}@example.invalid` },
      shippingAddress: { fullName: "Test Buyer", phone: "+44 7700 900000", street: "10 Downing Street", city: "London", zip: "SW1A 2AA", country: "United Kingdom" },
      items: [
        { productId: own._id, name: own.name, priceAtPurchase: 120, quantity: 1 },
        { productId: none._id, name: none.name, priceAtPurchase: 40, quantity: 2 },
      ],
      timeline: [],
      createdAt: new Date(),
    });

    const res = await call(GET, { method: "GET" }, ctxOf(insertedId));
    expect(res.status).toBe(200);
    const data = await res.json();
    if (data.domestic) return; // a local store set up to ship from the UK has no customs invoice to London
    expect(data.customs[0]).toMatchObject({ productId: String(own._id), hsCode: "6201.40", hsSource: "product", description: "Men's textile jacket", manufacturerCountry: "CN" });
    expect(data.customs[1]).toMatchObject({ productId: String(none._id), quantity: 2 });
    expect(["store", ""]).toContain(data.customs[1].hsSource); // the store default, or none when the store has no default
  });
});

describe("saving only a product's HS code (the order's DHL box)", () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
    session = superAdmin();
  });
  afterAll(async () => {
    await Product.deleteMany({ slug: { $regex: TAG } });
  });

  it("sets the HS code and leaves the rest of the customs details alone", async () => {
    const { PATCH } = await import("@/app/api/admin/products/[id]/hs-code/route");
    const product = await newProduct("patch", { customs: { hsCode: "", description: "Men's leather jacket", manufacturerCountry: "PK" } });

    const ok = await call(PATCH, send("PATCH", { hsCode: " 4203.10 " }), ctxOf(product._id));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ hsCode: "4203.10", description: "Men's leather jacket" });
    expect((await Product.findById(product._id).lean()).customs).toEqual({ hsCode: "4203.10", description: "Men's leather jacket", manufacturerCountry: "PK" });

    const bad = await call(PATCH, send("PATCH", { hsCode: "4203" }), ctxOf(product._id));
    expect(bad.status).toBe(400);
    expect((await Product.findById(product._id).lean()).customs.hsCode).toBe("4203.10");

    // Empty clears it (the store default applies again).
    expect((await call(PATCH, send("PATCH", { hsCode: "" }), ctxOf(product._id))).status).toBe(200);
    expect((await Product.findById(product._id).lean()).customs.hsCode).toBe("");
  });

  it("sets the customs description, alone or with the HS code", async () => {
    const { PATCH } = await import("@/app/api/admin/products/[id]/hs-code/route");
    const product = await newProduct("desc", { customs: { hsCode: "4203.10", description: "", manufacturerCountry: "PK" } });
    const stored = async () => (await Product.findById(product._id).lean()).customs;

    const alone = await call(PATCH, send("PATCH", { description: "  Men's  leather jacket " }), ctxOf(product._id));
    expect(alone.status).toBe(200);
    expect(await stored()).toEqual({ hsCode: "4203.10", description: "Men's leather jacket", manufacturerCountry: "PK" });

    const both = await call(PATCH, send("PATCH", { hsCode: "6201.40", description: "Men's textile jacket" }), ctxOf(product._id));
    expect(await both.json()).toEqual({ hsCode: "6201.40", description: "Men's textile jacket" });
    expect(await stored()).toEqual({ hsCode: "6201.40", description: "Men's textile jacket", manufacturerCountry: "PK" });

    // A bad code saves neither, and an empty request is refused.
    expect((await call(PATCH, send("PATCH", { hsCode: "12", description: "Other" }), ctxOf(product._id))).status).toBe(400);
    expect((await call(PATCH, send("PATCH", {}), ctxOf(product._id))).status).toBe(400);
    expect((await stored()).description).toBe("Men's textile jacket");
  });

  it("needs products.edit, and a product that exists", async () => {
    const { PATCH } = await import("@/app/api/admin/products/[id]/hs-code/route");
    const product = await newProduct("perm");
    session = { user: { id: String(oid()), isStaff: true, role: { slug: "viewer", permissions: ["products.view"] } } };
    expect((await call(PATCH, send("PATCH", { hsCode: "4203.10" }), ctxOf(product._id))).status).toBe(403);
    session = superAdmin();
    expect((await call(PATCH, send("PATCH", { hsCode: "4203.10" }), ctxOf(oid()))).status).toBe(404);
    expect((await Product.findById(product._id).lean()).customs?.hsCode || "").toBe("");
  });
});
