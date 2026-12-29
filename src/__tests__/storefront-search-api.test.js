// Storefront search GET /api/search. Integration test: needs MongoDB (MONGODB_URI, a test database,
// never the live one). Every product it makes carries a unique made-up word, and is removed afterwards.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import { GET } from "@/app/api/search/route";

const RUN = `qz${Date.now().toString(36)}`;
let ip = 0;
const search = async (q) => {
  ip += 1;
  const req = new Request(`http://localhost/api/search?q=${encodeURIComponent(q)}`, {
    headers: { "x-real-ip": `10.9.8.${ip}` },
  });
  const res = await GET(req);
  return { status: res.status, body: await res.json() };
};
const names = (body) => body.products.map((p) => p.name);

beforeAll(async () => {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo";
  if (!/127\.0\.0\.1|localhost/.test(uri)) throw new Error("Refusing to run against a non-local database");
  await dbConnect();
  const base = { price: 100, status: "Published" };
  await Product.create([
    { ...base, name: `Men's ${RUN} Bomber Jacket`, sku: `SKU-${RUN}-1` },
    { ...base, name: `Women's ${RUN} Bomber Jacket` },
    { ...base, name: `${RUN} Classic Coat`, description: "<p>Soft <strong>lambskin</strong> leather</p>" },
    { ...base, name: `${RUN} Plain Vest`, shortDescription: "Quilted polyester lining", color: "Burgundy" },
    {
      ...base,
      name: `${RUN} Option Jacket`,
      attributes: [
        { name: "Colour", type: "color", values: [{ label: "Tan Brown", value: "tan" }] },
        { name: "Size", type: "size", values: [{ label: "XXXL", value: "XXXL" }] },
      ],
    },
    { ...base, name: `${RUN} Draft Jacket`, status: "Draft" },
    { ...base, name: `${RUN} Trashed Jacket`, isDeleted: true },
  ]);
});

afterAll(async () => {
  await Product.deleteMany({ name: new RegExp(RUN) });
});

describe("GET /api/search", () => {
  it("'men' does not return women's products, and filler words are ignored", async () => {
    const { body } = await search(`${RUN} jackets for men`);
    expect(names(body)).toEqual([`Men's ${RUN} Bomber Jacket`]);
  });

  it("matches description, short description, colour, sku and colour options", async () => {
    expect(names((await search(`${RUN} lambskin`)).body)).toEqual([`${RUN} Classic Coat`]);
    expect(names((await search(`${RUN} polyester`)).body)).toEqual([`${RUN} Plain Vest`]);
    expect(names((await search(`${RUN} burgundy`)).body)).toEqual([`${RUN} Plain Vest`]);
    expect(names((await search(`sku-${RUN}-1`)).body)).toEqual([`Men's ${RUN} Bomber Jacket`]);
    expect(names((await search(`${RUN} tan brown`)).body)).toEqual([`${RUN} Option Jacket`]);
    expect(names((await search(`${RUN} xxxl`)).body)).toEqual([]); // sizes don't count
  });

  it("never returns draft or trashed products, and returns only card fields", async () => {
    const { body } = await search(`${RUN} jacket`);
    expect(names(body)).not.toContain(`${RUN} Draft Jacket`);
    expect(names(body)).not.toContain(`${RUN} Trashed Jacket`);
    expect(body.products.length).toBe(3);
    for (const p of body.products) {
      expect(Object.keys(p).sort()).toEqual(["_id", "categoryName", "compareAtPrice", "image", "name", "price", "slug"]);
    }
  });

  it("treats regex characters as text and caps the query", async () => {
    const { status, body } = await search(`${RUN} (.*`);
    expect(status).toBe(200);
    expect(body.products.length).toBeGreaterThan(0);
    expect((await search("x".repeat(5000))).status).toBe(200);
  });
});
