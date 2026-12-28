import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

// The captcha and emails are not under test here.
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/email", () => ({
  sendCustomOrderConfirmation: vi.fn(async () => {}),
  sendAdminCustomOrderNotification: vi.fn(async () => {}),
  sendCustomJacketConfirmation: vi.fn(async () => {}),
  sendCustomJacketAdminNotification: vi.fn(async () => {}),
}));
vi.mock("@/lib/marketing/capture-hook", () => ({ scheduleCapture: vi.fn() }));
vi.mock("@/lib/geoIp", () => ({
  resolveIpLocation: vi.fn(async (ip) => ({ city: "Austin", state: "Texas", county: "Travis County", country: "United States", countryCode: "US", postal: "73301", lat: 30.27, lon: -97.74, mapsUrl: "https://www.google.com/maps?q=30.27,-97.74", isp: "Test ISP", timezone: "America/Chicago", ip })),
}));

import dbConnect from "@/lib/db";
import mongoose from "mongoose";
import Order from "@/models/Order";
import CustomJacketInquiry from "@/models/CustomJacketInquiry";
import Product from "@/models/Product";
import { POST as customizationPOST } from "@/app/api/customization-requests/route";
import { POST as jacketPOST } from "@/app/api/custom-jacket/inquiry/route";
import { isBlockedVisitorCountry, blockedVisitorResponse } from "@/lib/geoBlock";

const EMAIL = "required-fields-test@example.invalid";
let ipSeq = 0;
const post = (handler, url, body) =>
  handler(new Request(`http://localhost${url}`, {
    method: "POST",
    // A fresh IP per call so the per-IP rate limit never interferes.
    headers: { "Content-Type": "application/json", "x-forwarded-for": `198.51.100.${(ipSeq++ % 250) + 1}` },
    body: JSON.stringify(body),
  }));

const ADDRESS = { street: "12 Test Street", city: "Austin", state: "", zip: "73301", country: "United States" };
const customization = (over = {}) => ({
  customer: { name: "Test Person", email: EMAIL, phone: "+1 555 000 0000" },
  address: ADDRESS,
  product: { name: "Custom Jacket", price: 300 },
  customizations: {},
  additionalNotes: "Black leather, silver zips and a removable hood.",
  ...over,
});
const jacket = (over = {}) => ({
  firstName: "Test", lastName: "Person", email: EMAIL, phone: "+1 555 000 0000",
  country: "United States", city: "Austin", address: "12 Test Street, TX 73301",
  jacketType: "Biker Jacket", preferredLeather: "Nappa Leather",
  additionalNotes: "Black leather, silver zips and a removable hood.",
  turnstileToken: "x",
  ...over,
});

const PRODUCT_ID = new mongoose.Types.ObjectId();
beforeAll(async () => {
  await dbConnect();
  await Product.collection.insertOne({ _id: PRODUCT_ID, name: "Test Custom Coat", slug: `test-custom-coat-${PRODUCT_ID}`, sku: "PLS-TEST-01", price: 199, images: ["/x.jpg"], status: "published" });
});
afterAll(async () => {
  await Product.collection.deleteOne({ _id: PRODUCT_ID });
  await Order.deleteMany({ "customer.email": EMAIL });
  await CustomJacketInquiry.deleteMany({ email: EMAIL });
  await mongoose.disconnect();
});

describe("Customize Product inquiry needs an address and customization details", () => {
  it("refuses a request without a street address", async () => {
    const res = await post(customizationPOST, "/api/customization-requests", customization({ address: { ...ADDRESS, street: "" } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/street address/i);
  });

  it("refuses a request without any address", async () => {
    const res = await post(customizationPOST, "/api/customization-requests", customization({ address: undefined }));
    expect(res.status).toBe(400);
  });

  it("refuses a request missing the city, postal code or country", async () => {
    for (const key of ["city", "zip", "country"]) {
      const res = await post(customizationPOST, "/api/customization-requests", customization({ address: { ...ADDRESS, [key]: "  " } }));
      expect(res.status, key).toBe(400);
    }
  });

  it("refuses a request without customization details", async () => {
    for (const notes of [undefined, "", "   ", "short"]) {
      const res = await post(customizationPOST, "/api/customization-requests", customization({ additionalNotes: notes }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/customization/i);
    }
  });

  it("saves the address on the order and the details as the customer note", async () => {
    const res = await post(customizationPOST, "/api/customization-requests", customization());
    expect(res.status).toBe(201);
    const { orderNumber } = await res.json();
    const order = await Order.findOne({ orderNumber }).lean();
    expect(order.shippingAddress).toMatchObject({ street: "12 Test Street", city: "Austin", zip: "73301", country: "United States" });
    expect(order.customerNote).toBe("Black leather, silver zips and a removable hood.");
  });

  it("saves the product's SKU, name and price from the product, and the shopper's IP and its location", async () => {
    const res = await post(customizationPOST, "/api/customization-requests", customization({ product: { id: String(PRODUCT_ID), name: "Typed name", price: 1 } }));
    expect(res.status).toBe(201);
    const { orderNumber } = await res.json();
    const order = await Order.findOne({ orderNumber }).lean();
    expect(order.items[0]).toMatchObject({ sku: "PLS-TEST-01", name: "Test Custom Coat", priceAtPurchase: 199 });
    expect(order.financials.total).toBe(199);
    expect(order.customer.ipAddress).toMatch(/^198\.51\.100\./);
    expect(order.customer.ipLocation).toMatchObject({ city: "Austin", state: "Texas", country: "United States", isp: "Test ISP", timezone: "America/Chicago" });
  });
});

describe("Custom Jacket inquiry needs an address and customization details", () => {
  it("refuses an inquiry without an address", async () => {
    const res = await post(jacketPOST, "/api/custom-jacket/inquiry", jacket({ address: "" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/address/i);
  });

  it("refuses an inquiry without country or city", async () => {
    expect((await post(jacketPOST, "/api/custom-jacket/inquiry", jacket({ country: "" }))).status).toBe(400);
    expect((await post(jacketPOST, "/api/custom-jacket/inquiry", jacket({ city: "" }))).status).toBe(400);
  });

  it("refuses an inquiry without customization details", async () => {
    const res = await post(jacketPOST, "/api/custom-jacket/inquiry", jacket({ additionalNotes: "" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/customization/i);
  });

  it("saves the address with the inquiry", async () => {
    const res = await post(jacketPOST, "/api/custom-jacket/inquiry", jacket());
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const saved = await CustomJacketInquiry.findById(id).lean();
    expect(saved.address).toBe("12 Test Street, TX 73301");
    expect(saved.ipLocation).toMatchObject({ city: "Austin", state: "Texas", country: "United States", lat: 30.27 });
  });
});

describe("Visitor country block", () => {
  it("blocks India and Israel only", () => {
    expect(isBlockedVisitorCountry("IN")).toBe(true);
    expect(isBlockedVisitorCountry("il")).toBe(true);
    for (const c of ["US", "GB", "PK", "AE", "XX", "T1", "", null, undefined]) expect(isBlockedVisitorCountry(c)).toBe(false);
  });

  it("answers 403 with a page that is never cached", async () => {
    const res = blockedVisitorResponse();
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(await res.text()).toMatch(/not available in your/i);
  });
});
