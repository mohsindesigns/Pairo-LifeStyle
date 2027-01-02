import { describe, it, expect, beforeAll, afterAll } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";
import Product from "@/models/Product";
import Review from "@/models/Review";
import {
  splitSearchWords,
  buildReviewSearchFilter,
  resolveReviewSearchFilter,
  wordRegex,
  MAX_SEARCH_LENGTH,
} from "@/lib/reviewSearch";

dotenv.config({ path: ".env.local" });

describe("review search: words", () => {
  it("trims, lower-cases, splits, de-duplicates and strips a leading #", () => {
    expect(splitSearchWords("  Black   JACKET black #PL-1001 ")).toEqual(["black", "jacket", "pl-1001"]);
    expect(splitSearchWords("   ")).toEqual([]);
    expect(splitSearchWords(undefined)).toEqual([]);
  });

  it("caps the length and treats regex characters literally", () => {
    expect(splitSearchWords("a".repeat(500))[0].length).toBe(MAX_SEARCH_LENGTH);
    const filter = buildReviewSearchFilter(["(.*)"]);
    expect(filter.$and[0].$or[0].customerName.test("(.*)")).toBe(true);
    expect(filter.$and[0].$or[0].customerName.test("anything")).toBe(false);
  });

  it("maps ratings and statuses", () => {
    const [rating] = buildReviewSearchFilter(["5stars"]).$and;
    expect(rating.$or).toContainEqual({ rating: 5 });
    const [status] = buildReviewSearchFilter(["appro"]).$and;
    expect(status.$or).toContainEqual({ status: { $in: ["Approved"] } });
    expect(buildReviewSearchFilter([])).toBeNull();
  });
});

describe("review search: apostrophes and dashes", () => {
  it("ignores apostrophe style and a missing apostrophe", () => {
    for (const typed of ["men's", "men’s", "mens", "MENS"]) {
      expect(wordRegex(typed).test("Men’s RAF B3 Shearling")).toBe(true);
      expect(wordRegex(typed).test("Men's Brown Shearling")).toBe(true);
    }
    expect(wordRegex("assassin's").test("Assassin’s Creed Jacob Frye")).toBe(true);
    expect(wordRegex("mens").test("Women’s Coat")).toBe(true); // "men" inside "women", like before
    expect(wordRegex("menx").test("Men’s")).toBe(false);
  });

  it("matches any dash and stays literal", () => {
    expect(wordRegex("t-shirt").test("Logo T–Shirt")).toBe(true);
    expect(wordRegex("(.*)").test("anything")).toBe(false);
    expect(wordRegex("'").test("it's")).toBe(true);
  });
});

describe("review search: database", () => {
  const tag = `rsrch${Date.now()}`;
  let product;
  let other;
  let curly;
  const reviews = [];

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    product = await Product.create({ name: `Quilted ${tag} Bomber`, slug: `${tag}-bomber`, sku: `SKU-${tag}`, price: 100 });
    other = await Product.create({ name: `Plain ${tag} Tee`, slug: `${tag}-tee`, price: 20 });
    curly = await Product.create({ name: `Men’s ${tag} RAF Shearling`, slug: `${tag}-raf`, price: 300 });
    reviews.push(
      await Review.create({ productId: product._id, orderId: new mongoose.Types.ObjectId(), rating: 5, customerName: "Ana", customerEmail: `ana@${tag}.test`, comment: "Lovely stitching" }),
      await Review.create({ productId: other._id, orderId: new mongoose.Types.ObjectId(), rating: 2, customerName: "Ben", customerEmail: `ben@${tag}.test`, title: "Shrank in the wash", status: "Approved" }),
      await Review.create({ productId: curly._id, orderId: new mongoose.Types.ObjectId(), rating: 4, customerName: "Cai", customerEmail: `cai@${tag}.test`, comment: "Warm" })
    );
  });

  afterAll(async () => {
    await Review.deleteMany({ _id: { $in: reviews.map((r) => r._id) } });
    await Product.deleteMany({ _id: { $in: [product._id, other._id, curly._id] } });
    await mongoose.connection.close();
  });

  const find = async (search) => {
    const filter = await resolveReviewSearchFilter(search);
    const rows = await Review.find({ $and: [{ customerEmail: new RegExp(tag) }, filter] }).lean();
    return rows.map((r) => r.customerName).sort();
  };

  it("finds reviews by product name, slug and SKU", async () => {
    expect(await find(`quilted ${tag}`)).toEqual(["Ana"]);
    expect(await find(`${tag}-tee`)).toEqual(["Ben"]);
    expect(await find(`sku-${tag}`)).toEqual(["Ana"]);
    expect(await find(tag)).toEqual(["Ana", "Ben", "Cai"]);
  });

  it("finds a product named with a curly apostrophe when a straight one (or none) is typed", async () => {
    expect(await find(`men's ${tag} raf`)).toEqual(["Cai"]);
    expect(await find(`mens ${tag} shearling`)).toEqual(["Cai"]);
    expect(await find(`men’s ${tag}`)).toEqual(["Cai"]);
  });

  it("finds reviews by text, email, rating and status, every word must match", async () => {
    expect(await find("STITCHING")).toEqual(["Ana"]);
    expect(await find("shrank wash")).toEqual(["Ben"]);
    expect(await find(`ben@${tag}`)).toEqual(["Ben"]);
    expect(await find(`${tag} 5stars`)).toEqual(["Ana"]);
    expect(await find(`${tag} 2★`)).toEqual(["Ben"]);
    expect(await find(`${tag} approved`)).toEqual(["Ben"]);
    expect(await find("stitching shrank")).toEqual([]);
  });
});
