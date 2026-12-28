import { describe, it, expect, vi, afterAll } from "vitest";
import dotenv from "dotenv";
import fs from "fs";
dotenv.config({ path: ".env.local" });

// Capture the emails instead of sending them: a fake SMTP login makes the mailer "configured".
const sent = vi.hoisted(() => []);
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: async (m) => { sent.push(m); return { messageId: "test" }; } }) },
}));
vi.hoisted(() => {
  process.env.EMAIL_USER = "test-user@example.invalid";
  process.env.EMAIL_PASS = "test-pass";
  process.env.EMAIL_SERVER = "smtp.example.invalid";
  process.env.ADMIN_EMAIL = "admin@example.invalid";
  process.env.NEXTAUTH_URL = "https://pairolifestyle.com";
  process.env.NEXT_PUBLIC_BASE_URL = "";
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
});

import mongoose from "mongoose";
import sharp from "sharp";
import { sendOrderConfirmation, sendAdminOrderNotification } from "@/lib/email";
import { buildVendorPdf } from "@/lib/vendorPdf";

const m2mItem = {
  name: "Dear Santa Satan Red Coat",
  quantity: 1,
  priceAtPurchase: 274.99,
  madeToMeasure: {
    enabled: true, unit: "inches", notes: "Slim fit, sloped shoulders",
    measurements: { chest: "42", shoulder: "18", sleeveLength: "25", jacketLength: "28" },
    artwork: {
      leftChest: { url: "/uploads/1-logo.png", name: "logo.png" },
      back: { url: "/uploads/2-back.pdf", name: "back.pdf" },
      rightChest: null, leftArm: null, rightArm: null, other: null,
    },
  },
};
const order = {
  _id: "6b0000000000000000000002",
  orderNumber: "PAI-9998",
  createdAt: new Date(),
  customer: { email: "shopper@example.invalid" },
  shippingAddress: { fullName: "Test Person", street: "1 Test St", city: "Austin", zip: "73301", country: "US" },
  payment: { status: "Paid", method: "Card" },
  financials: { total: 274.99 },
  items: [m2mItem],
};
const preview = (name, html) => { if (process.env.EMAIL_PREVIEW_DIR) fs.writeFileSync(`${process.env.EMAIL_PREVIEW_DIR}/${name}`, html); };

afterAll(async () => { await mongoose.disconnect(); });

describe("Made to Measure artwork in emails", () => {
  it("the customer's order confirmation shows Made to Measure and their artwork pictures", async () => {
    await sendOrderConfirmation(order);
    const html = sent.at(-1).html;
    preview("m2m-customer.html", html);
    expect(html).toContain("Made to Measure");
    expect(html).toContain('<img src="https://pairolifestyle.com/uploads/1-logo.png?em=1"');
    expect(html).toContain(">PDF<");
  });

  it("the admin new-order email lists every measurement, the fitting notes and the artwork", async () => {
    await sendAdminOrderNotification(order);
    const html = sent.at(-1).html;
    preview("m2m-admin.html", html);
    expect(html).toContain("Made to Measure - Dear Santa Satan Red Coat");
    expect(html).toContain("42 in");
    expect(html).toMatch(/Neck[\s\S]{0,200}None/);
    expect(html).toContain("Slim fit, sloped shoulders");
    expect(html).toContain('<img src="https://pairolifestyle.com/uploads/1-logo.png?em=1"');
    expect(html).toContain("Not uploaded: Right Chest, Left Arm, Right Arm, Other Placement");
  });

  it("an order without Made to Measure has no Made to Measure panel", async () => {
    await sendAdminOrderNotification({ ...order, items: [{ name: "Plain Jacket", quantity: 1, priceAtPurchase: 100 }] });
    expect(sent.at(-1).html).not.toContain("Made to Measure");
  });
});

describe("Vendor PDF artwork page", () => {
  const countPages = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  const logo = () => sharp({ create: { width: 200, height: 200, channels: 3, background: "#a33" } }).jpeg().toBuffer();

  it("adds an artwork page after a Made to Measure item with uploads", async () => {
    const buf = await buildVendorPdf({
      order,
      lines: [{ item: m2mItem, imageBuf: null, artworkBufs: [], specs: [], designArtwork: [
        { label: "Left Chest", name: "logo.png", note: "", buf: await logo() },
        { label: "Back", name: "back.pdf", note: "", buf: null },
      ] }],
    });
    if (process.env.EMAIL_PREVIEW_DIR) fs.writeFileSync(`${process.env.EMAIL_PREVIEW_DIR}/m2m-vendor.pdf`, buf);
    expect(countPages(buf)).toBe(2);
  });

  it("adds a custom design page for a Customize Product item, and none for a plain item", async () => {
    const custom = { name: "Coat", quantity: 1, customization: { enabled: true, leatherType: "Sheepskin", fur: { type: "None" }, artwork: {} } };
    const withDesign = await buildVendorPdf({ order: { ...order, payment: { method: "Custom Inquiry" }, customerNote: "Details" }, lines: [{ item: custom, specs: [], designArtwork: [] }] });
    if (process.env.EMAIL_PREVIEW_DIR) fs.writeFileSync(`${process.env.EMAIL_PREVIEW_DIR}/custom-vendor.pdf`, withDesign);
    expect(countPages(withDesign)).toBe(2);
    const plain = await buildVendorPdf({ order, lines: [{ item: { name: "Plain", quantity: 1 }, specs: [] }] });
    expect(countPages(plain)).toBe(1);
  });
});
