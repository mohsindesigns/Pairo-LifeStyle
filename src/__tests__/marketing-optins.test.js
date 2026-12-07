import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// The "email me offers" boxes on sign-up and the contact form, and the newsletter popup: a ticked
// box (or a popup sign-up) subscribes the person in Email Marketing; anything else leaves them a lead.

vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: async () => ({ success: true }) }));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }), getClientIp: () => "203.0.113.7" }));
vi.mock("@/lib/email", () => ({ sendEmailVerification: async () => {} }));
const tasks = vi.hoisted(() => []);
vi.mock("@/lib/marketing/capture-hook", () => ({ scheduleCapture: (_label, task) => { tasks.push(task); } }));

import Customer from "@/models/Customer";
import Submission from "@/models/Submission";
import MarketingContact from "@/models/MarketingContact";

const TAG = `mo${Date.now()}`;
const mail = (k) => `${TAG}-${k}@example.com`;
const json = (url, body) => new Request(`http://localhost${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function runCaptures() {
  const capture = await import("@/lib/marketing/capture");
  while (tasks.length) await tasks.shift()(capture);
}
const contact = (email) => MarketingContact.findOne({ email }).lean();

describe("marketing opt-ins outside checkout", () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  });

  afterAll(async () => {
    const re = new RegExp(`^${TAG}-`);
    await Promise.all([Customer.deleteMany({ email: re }), Submission.deleteMany({ email: re }), MarketingContact.deleteMany({ email: re })]);
    await mongoose.connection.close();
  });

  it("sign-up with the box ticked saves the opt-in and subscribes the customer", async () => {
    const { POST } = await import("@/app/api/auth/signup/route");
    const res = await POST(json("/api/auth/signup", { name: "Ada Fox", email: mail("su-yes"), password: "longpassword1", marketingOptIn: true, turnstileToken: "t" }));
    expect(res.status).toBe(201);
    await runCaptures();
    expect((await Customer.findOne({ email: mail("su-yes") }).lean()).marketingOptIn).toBe(true);
    const c = await contact(mail("su-yes"));
    expect(c.status).toBe("subscribed");
    expect(c.consent?.method).toBe("signup_checkbox");
  });

  it("sign-up without the box is a customer lead, not subscribed", async () => {
    const { POST } = await import("@/app/api/auth/signup/route");
    const res = await POST(json("/api/auth/signup", { name: "Bo Fox", email: mail("su-no"), password: "longpassword1", turnstileToken: "t" }));
    expect(res.status).toBe(201);
    await runCaptures();
    expect((await Customer.findOne({ email: mail("su-no") }).lean()).marketingOptIn).toBe(false);
    expect((await contact(mail("su-no"))).status).toBe("not_subscribed");
  });

  it("the contact form subscribes only when the box is ticked", async () => {
    const { POST } = await import("@/app/api/contact/route");
    const msg = "I would like to know more about your custom leather jackets please.";
    for (const [k, optIn] of [["cf-yes", true], ["cf-no", false]]) {
      const res = await POST(json("/api/contact", { name: "Cy Fox", email: mail(k), subject: "Question", message: msg, marketingOptIn: optIn, turnstileToken: "t" }));
      expect(res.status).toBe(200);
    }
    await runCaptures();
    expect((await contact(mail("cf-yes"))).status).toBe("subscribed");
    expect((await contact(mail("cf-no"))).status).toBe("not_subscribed");
  });

  it("a newsletter popup sign-up subscribes the visitor with the popup as its source", async () => {
    const { POST } = await import("@/app/api/newsletter/subscribe/route");
    const res = await POST(json("/api/newsletter/subscribe", { email: mail("popup"), sourcePage: "Popup" }));
    expect(res.status).toBe(201);
    await runCaptures();
    const c = await contact(mail("popup"));
    expect(c.status).toBe("subscribed");
    expect(c.sources.find((s) => s.type === "newsletter")?.label).toBe("Newsletter form (Popup)");
  });
});
