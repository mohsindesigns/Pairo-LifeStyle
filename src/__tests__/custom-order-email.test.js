import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import dotenv from "dotenv";
import fs from "fs";
dotenv.config({ path: ".env.local" });

// Capture the emails instead of sending them: a fake SMTP login makes the mailer "configured".
const sent = vi.hoisted(() => []);
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: async (m) => { sent.push(m); return { messageId: "test" }; } }) },
}));
// Runs before the imports below (the mailer reads its settings when it loads).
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
import { sendAdminCustomOrderNotification, sendCustomOrderConfirmation } from "@/lib/email";

const order = {
  _id: "6b0000000000000000000001",
  orderNumber: "PAI-9999",
  createdAt: new Date(),
  customer: { email: "shopper@example.invalid" },
  shippingAddress: { fullName: "Test Person", phone: "+1 555 000 0000", street: "312 W 2nd St", city: "Casper", state: "WY", zip: "82601", country: "United States" },
  customerNote: "test details for order testing",
  items: [{
    name: "Dear Santa Satan Red Coat",
    customization: {
      enabled: true, leatherColor: "None", leatherType: "Sheepskin", innerLining: "None", hardwareColor: "Black",
      fur: { type: "Other", typeNote: "test", color: "Grey", placement: ["Cuffs"], density: "Heavy", removable: null },
      artwork: {
        leftChest: { url: "/uploads/1-pairolifestyle.png", name: "pairolifestyle.png" },
        rightChest: { url: "/uploads/2-New-Year-Sale.webp", name: "New Year Sale.webp" },
        leftArm: { url: "/uploads/3-logo.pdf", name: "logo.pdf" },
        rightArm: null, back: null, other: null,
      },
    },
  }],
};

beforeAll(() => { sent.length = 0; });
afterAll(async () => { await mongoose.disconnect(); });

describe("custom order emails", () => {
  it("the admin email lists every option, with None for the unchosen ones, and shows the artwork as pictures", async () => {
    await sendAdminCustomOrderNotification(order);
    const html = sent.at(-1).html;
    if (process.env.EMAIL_PREVIEW_DIR) fs.writeFileSync(`${process.env.EMAIL_PREVIEW_DIR}/admin-custom.html`, html);
    for (const label of ["Leather Color", "Leather Type", "Inner Lining", "Hardware", "Fur Type", "Fur Color", "Fur Placement", "Fur Density", "Removable Fur"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("Sheepskin");
    expect(html).toMatch(/Other[\s\S]{0,120}test/);
    expect(html).toContain('<img src="https://pairolifestyle.com/uploads/1-pairolifestyle.png?em=1"');
    expect(html).toContain('<img src="https://pairolifestyle.com/uploads/2-New-Year-Sale.webp?em=1"');
    expect(html).not.toContain('<img src="https://pairolifestyle.com/uploads/3-logo.pdf');
    expect(html).toContain(">PDF<");
    expect(html).toContain("Not uploaded: Right Arm, Back, Other Placement");
    expect(html).toContain("test details for order testing");
  });

  it("the customer email shows only what they chose, with their artwork as pictures", async () => {
    await sendCustomOrderConfirmation(order);
    const html = sent.at(-1).html;
    if (process.env.EMAIL_PREVIEW_DIR) fs.writeFileSync(`${process.env.EMAIL_PREVIEW_DIR}/customer-custom.html`, html);
    expect(html).toContain("Sheepskin");
    expect(html).not.toContain("Inner Lining");
    expect(html).toContain('<img src="https://pairolifestyle.com/uploads/1-pairolifestyle.png?em=1"');
    expect(html).not.toContain('href="/uploads/');
  });
});
