import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
// The unsubscribe, click and restore links in the emails are signed with this (set on every real server).
process.env.NEXTAUTH_SECRET ||= "test-secret-for-signed-email-links";

// The signed-in staff member for the next request (null = signed out).
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 }); // the first test loads four whole route modules

let session = null;
const sent = [];

// The recovery-email settings normally live in the shared site-config document. Other test files (and a developer's
// local app) use that same document at the same time, so this file keeps them in memory instead: the validation is the
// real code, only the storage is swapped. (The real storage is covered in abandoned-cart-voucher.test.js.)
const store = vi.hoisted(() => ({ settings: null, lastRun: null }));
vi.mock("@/lib/abandonedCartSettings", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    getAbandonedCartSettings: async () => real.normalizeAbandonedCartSettings(store.settings),
    saveAbandonedCartSettings: async (settings) => { store.settings = { ...settings }; return settings; },
    recordScanResult: async (result) => { store.lastRun = { at: new Date(), ...result }; },
    getLastScan: async () => store.lastRun,
  };
});

vi.mock("next-auth", () => ({
  default: () => () => {},
  getServerSession: () => Promise.resolve(session),
}));
// Work Next defers until after the response (recording an email click) runs straight away here.
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal()), after: (fn) => (typeof fn === "function" ? fn() : fn) }));
vi.mock("@/lib/audit", () => ({ logAction: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/email", () => ({
  isSmtpConfigured: () => true,
  getFromAddress: () => '"PAIRO Lifestyle" <test@example.invalid>',
  // The reminder emails go through the marketing pipeline's raw SMTP send.
  sendMarketingTransport: vi.fn(async ({ to, subject, html }) => {
    sent.push({ email: to, subject, html });
    return { messageId: "<admin-test@example.invalid>", accepted: [to], rejected: [], response: "250 OK" };
  }),
  // Pairo's earlier follow-up (only for carts its old first email went to).
  sendAbandonedCartReminderEmail: vi.fn(async () => ({ messageId: "<legacy@example.invalid>", accepted: [], rejected: [], response: "250 OK" })),
}));

import AbandonedCart from "@/models/AbandonedCart";
import AbandonedCartEmailLog from "@/models/AbandonedCartEmailLog";
import Discount from "@/models/Discount";
import Product from "@/models/Product";
import CartReminder from "@/models/CartReminder";
import CartReminderSettings from "@/models/CartReminderSettings";
import MarketingSettings from "@/models/MarketingSettings";
import EmailMessage from "@/models/EmailMessage";
import { logAction } from "@/lib/audit";

const TAG = `adm${Date.now()}`;
// Not a reserved test domain: the mailer refuses those, and nothing is really sent (SMTP is mocked).
const emailOf = (n) => `${TAG}-${n}@pairo-mail-test.com`;
const staffId = new mongoose.Types.ObjectId().toString();
const superAdmin = { user: { id: staffId, isStaff: true, role: { slug: "super-admin" } } };
const viewOnly = { user: { id: staffId, isStaff: true, role: { slug: "support", permissions: { orders: ["view"] } } } };

const url = (path) => `http://localhost${path}`;
const call = (handler, path, init, ctx) => handler(new Request(url(path), init), ctx);
const json = (res) => res.json();
const put = (body) => ({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

let product = null;
const makeCart = async (name, email, { idleMinutes = 5, extra = {} } = {}) => {
  const cart = await AbandonedCart.create({
    sessionKey: `${TAG}-${email}`,
    items: [{ productId: product._id, name: "Test Jacket", price: 100, quantity: 2 }],
    cartSubtotal: 200,
    cartTotal: 200,
    contact: { email, firstName: name.split(" ")[0] },
    shippingAddress: { fullName: name },
    ...extra,
  });
  await AbandonedCart.collection.updateOne({ _id: cart._id }, { $set: { updatedAt: new Date(Date.now() - idleMinutes * 60 * 1000) } });
  return cart;
};

describe("admin API: abandoned-cart recovery emails", () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
    product = await Product.create({ name: `${TAG} Test Jacket`, price: 100, status: "Published", stock: 50, images: ["/uploads/test jacket.png"] });
    // Start like a store that has never opened the reminder emails: the starter emails are created on first use,
    // and sending is live (SMTP is set up and Pairo's earlier emails were on).
    await Promise.all([CartReminder.deleteMany({}), CartReminderSettings.deleteMany({}), MarketingSettings.deleteMany({})]);
  });

  afterAll(async () => {
    const carts = await AbandonedCart.find({ sessionKey: { $regex: TAG } }).select("_id").lean();
    await AbandonedCartEmailLog.deleteMany({ $or: [{ email: { $regex: TAG } }, { cartId: { $in: carts.map((c) => c._id) } }] });
    await Discount.deleteMany({ specificCustomerEmails: { $regex: TAG } });
    await EmailMessage.deleteMany({ to: { $regex: TAG } });
    await AbandonedCart.deleteMany({ sessionKey: { $regex: TAG } });
    await Product.deleteMany({ name: { $regex: TAG } });
    await mongoose.connection.close();
  });

  it("every route needs a signed-in staff member", async () => {
    session = null;
    const list = await import("@/app/api/admin/abandoned-carts/emails/route");
    const settings = await import("@/app/api/admin/abandoned-carts/reminders/settings/route");
    const send = await import("@/app/api/admin/abandoned-carts/[id]/send/route");
    const scan = await import("@/app/api/admin/abandoned-carts/scan/route");
    const id = new mongoose.Types.ObjectId().toString();
    expect((await call(list.GET, "/api/admin/abandoned-carts/emails")).status).toBe(401);
    expect((await call(settings.GET, "/api/admin/abandoned-carts/reminders/settings")).status).toBe(401);
    expect((await call(settings.PUT, "/api/admin/abandoned-carts/reminders/settings", put({}))).status).toBe(401);
    expect((await call(send.POST, `/api/admin/abandoned-carts/${id}/send`, { method: "POST" }, { params: Promise.resolve({ id }) })).status).toBe(401);
    expect((await call(scan.POST, "/api/admin/abandoned-carts/scan", { method: "POST" })).status).toBe(401);
  });

  it("view-only staff can read the activity but cannot change settings, send, or scan", async () => {
    session = viewOnly;
    const list = await import("@/app/api/admin/abandoned-carts/emails/route");
    const settings = await import("@/app/api/admin/abandoned-carts/reminders/settings/route");
    const send = await import("@/app/api/admin/abandoned-carts/[id]/send/route");
    const scan = await import("@/app/api/admin/abandoned-carts/scan/route");
    const id = new mongoose.Types.ObjectId().toString();
    expect((await call(list.GET, `/api/admin/abandoned-carts/emails?search=${TAG}`)).status).toBe(200);
    expect((await call(settings.GET, "/api/admin/abandoned-carts/reminders/settings")).status).toBe(200);
    expect((await call(settings.PUT, "/api/admin/abandoned-carts/reminders/settings", put({ enabled: true }))).status).toBe(403);
    expect((await call(send.POST, `/api/admin/abandoned-carts/${id}/send`, { method: "POST" }, { params: Promise.resolve({ id }) })).status).toBe(403);
    expect((await call(scan.POST, "/api/admin/abandoned-carts/scan", { method: "POST" })).status).toBe(403);

    session = { user: { id: staffId, isStaff: true, role: { slug: "support", permissions: { products: ["view"] } } } };
    expect((await call(list.GET, "/api/admin/abandoned-carts/emails")).status).toBe(403);
  });

  it("lists the activity, adds emails sent before tracking existed exactly once, and reports status", async () => {
    session = superAdmin;
    vi.resetModules(); // the backfill runs once per server process: start this test like the first request after a deploy
    const legacyEmail = emailOf("legacy");
    const legacy = await makeCart("Lena Legacy", legacyEmail, { extra: { recoveryEmail: { sent: true, sentAt: new Date(Date.now() - 3 * 3600e3), voucherCode: "OLD15" } } });
    const waitingEmail = emailOf("waiting");
    await makeCart("Wendy Waiting", waitingEmail, { idleMinutes: 10 });
    await AbandonedCartEmailLog.create({ cartId: new mongoose.Types.ObjectId(), email: emailOf("tracked"), status: "sent", voucherCode: "TRACK15", voucherKind: "personal", cartTotal: 50, itemCount: 1 });

    await (await import("@/lib/cartReminders/settings")).ensureSeeded();
    let mod = await import("@/app/api/admin/abandoned-carts/emails/route");
    let res = await call(mod.GET, `/api/admin/abandoned-carts/emails?search=${TAG}&limit=100`);
    expect(res.status).toBe(200);
    let body = await json(res);
    expect(body.success).toBe(true);

    const legacyRow = body.items.find((r) => r.email === legacyEmail);
    expect(legacyRow).toMatchObject({ status: "sent", voucherCode: "OLD15", reason: "logged-before-activity-tracking", cartTotal: 200, itemCount: 2, firstName: "Lena" });
    expect(new Date(legacyRow.createdAt).getTime()).toBe(new Date(legacy.recoveryEmail.sentAt).getTime());
    expect(body.items.find((r) => r.email === emailOf("tracked"))).toMatchObject({ voucherCode: "TRACK15", voucherKind: "personal" });
    expect(body.pagination).toMatchObject({ total: body.items.length, currentPage: 1 });
    expect(body.counts.sent).toBeGreaterThanOrEqual(2);
    expect(body.counts.all).toBeGreaterThanOrEqual(body.counts.sent);
    expect(typeof body.sentLast24h).toBe("number");

    expect(body.status).toMatchObject({ smtpConfigured: true, deliveryMode: "live", enabled: true, idleMinutes: 30, checkIntervalMinutes: 5 });
    expect(body.status.sendFrom).toContain("PAIRO Lifestyle");
    // The waiting cart gets the first starter email next; the cart Pairo's earlier email went to is not in the sequence.
    expect(body.waiting.find((w) => w.email === waitingEmail)).toMatchObject({ idleMinutes: expect.any(Number), cartTotal: 200, itemCount: 2, nextEmail: "Your cart is waiting, with 15% off", sentCount: 0 });
    expect(body.waiting.find((w) => w.email === legacyEmail)).toBeUndefined();

    // A fresh server process must not add the same legacy email twice.
    vi.resetModules();
    mod = await import("@/app/api/admin/abandoned-carts/emails/route");
    res = await call(mod.GET, `/api/admin/abandoned-carts/emails?search=${TAG}&limit=100`);
    body = await json(res);
    expect(body.items.filter((r) => r.email === legacyEmail)).toHaveLength(1);
    expect(await AbandonedCartEmailLog.countDocuments({ cartId: legacy._id })).toBe(1);
  });

  it("filters by result and searches by email, code or error, newest first and paged", async () => {
    session = superAdmin;
    const now = Date.now();
    const rows = [
      { email: emailOf("f1"), status: "failed", reason: "send-error", error: "550 mailbox full", createdAt: new Date(now - 1000) },
      { email: emailOf("g1"), status: "gave-up", reason: "send-error", error: "550 gone", createdAt: new Date(now - 2000) },
      { email: emailOf("s1"), status: "skipped", reason: "order-exists", createdAt: new Date(now - 3000) },
      { email: emailOf("ok1"), status: "sent", voucherCode: `${TAG}CODE`.toUpperCase(), createdAt: new Date(now - 4000) },
    ].map((r) => ({ cartId: new mongoose.Types.ObjectId(), ...r }));
    await AbandonedCartEmailLog.insertMany(rows);

    const { GET } = await import("@/app/api/admin/abandoned-carts/emails/route");
    const get = async (qs) => json(await call(GET, `/api/admin/abandoned-carts/emails?${qs}`));

    const failed = await get(`status=failed&search=${TAG}`);
    expect(failed.items.map((r) => r.email)).toEqual([emailOf("f1")]);
    expect((await get(`status=gave-up&search=${TAG}`)).items.map((r) => r.status)).toEqual(["gave-up"]);
    expect((await get(`status=skipped&search=${TAG}`)).items.map((r) => r.reason)).toEqual(["order-exists"]);

    expect((await get(`search=${TAG}CODE`)).items.map((r) => r.email)).toEqual([emailOf("ok1")]); // by voucher code (case-insensitive)
    expect((await get(`search=${encodeURIComponent("mailbox full")}`)).items.map((r) => r.email)).toContain(emailOf("f1")); // by error text

    // Newest first, and the paging counts add up.
    const page1 = await get(`status=all&search=${TAG}-&limit=2&page=1`);
    expect(page1.items).toHaveLength(2);
    expect(page1.pagination.pages).toBeGreaterThanOrEqual(2);
    const created = page1.items.map((r) => new Date(r.createdAt).getTime());
    expect(created[0]).toBeGreaterThanOrEqual(created[1]);

    // Regex characters in the search box are searched for literally, never interpreted.
    const odd = await get(`search=${encodeURIComponent(".*")}`);
    expect(odd.items.every((r) => [r.email, r.voucherCode, r.firstName, r.error, r.messageId].some((v) => String(v || "").includes(".*")))).toBe(true);
  });

  it("exports the matching activity as a spreadsheet-safe CSV", async () => {
    session = superAdmin;
    await AbandonedCartEmailLog.create({
      cartId: new mongoose.Types.ObjectId(), email: emailOf("csv"), firstName: "Cy, \"CSV\"", status: "failed",
      reason: "send-error", error: '=HYPERLINK("http://evil.invalid","click")', attempt: 2, cartTotal: 75.5, itemNames: ["Jacket", "Hat"],
    });
    const { GET } = await import("@/app/api/admin/abandoned-carts/emails/route");
    const res = await call(GET, `/api/admin/abandoned-carts/emails?format=csv&search=${TAG}-csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="abandoned-cart-emails-\d{4}-\d{2}-\d{2}\.csv"/);

    const text = await res.text();
    const [head, ...lines] = text.replace(/^﻿/, "").split("\r\n");
    expect(head).toBe("Date (UTC),Email,Name,Reminder email,Status,Reason,Trigger,Attempt,Voucher,Voucher type,Discount,Cart total,Items,Subject,Test mode,Message ID,Mail server response,Error");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(emailOf("csv"));
    expect(lines[0]).toContain('"Cy, ""CSV"""'); // RFC 4180 quoting
    expect(lines[0]).toContain("Jacket | Hat");
    expect(lines[0]).toContain("75.5");
    expect(lines[0]).toContain("'=HYPERLINK("); // a spreadsheet must never run the cell as a formula
    expect(lines[0]).not.toMatch(/(^|,)"?=HYPERLINK/);
  });

  it("validates and saves the settings, including how emails are sent", async () => {
    session = superAdmin;
    const { GET, PUT } = await import("@/app/api/admin/abandoned-carts/reminders/settings/route");
    const path = "/api/admin/abandoned-carts/reminders/settings";

    // First run carries over Pairo's earlier settings (on, 30 minutes, 72 hours = 3 days).
    expect(await json(await call(GET, path))).toMatchObject({ settings: { enabled: true, idleMinutes: 30, stopAfterDays: 3 }, sender: { deliveryMode: "live" } });

    for (const bad of [
      { idleMinutes: 2 },
      { idleMinutes: 30.5 },
      { stopAfterDays: 0 },
      { frequency: { count: 0, days: 7 } },
      { audience: "nobody" },
      { exclude: ["not an address"] },
      { sender: { fromEmail: "not-an-email" } },
    ]) {
      const res = await call(PUT, path, put(bad));
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect((await json(res)).error).toBeTruthy();
    }

    logAction.mockClear();
    const ok = await call(PUT, path, put({
      enabled: false, idleMinutes: 45, stopAfterDays: 2, audience: "everyone", frequency: { count: 2, days: 10 }, exclude: ["@Example.org", "vip@shop.test"],
      sender: { fromName: "PAIRO", replyTo: "help@shop.test", physicalAddress: "1 Main St", deliveryMode: "sandbox" },
    }));
    expect(ok.status).toBe(200);
    expect(await json(ok)).toMatchObject({
      settings: { enabled: false, idleMinutes: 45, stopAfterDays: 2, frequency: { count: 2, days: 10 }, exclude: ["@example.org", "vip@shop.test"] },
      sender: { fromName: "PAIRO", replyTo: "help@shop.test", physicalAddress: "1 Main St", deliveryMode: "sandbox" },
    });
    expect(logAction).toHaveBeenCalledTimes(1);
    expect(logAction.mock.calls[0][2]).toBe("UPDATE_CART_REMINDER_SETTINGS");

    // Back to the defaults the next tests expect.
    expect((await call(PUT, path, put({ enabled: true, idleMinutes: 30, stopAfterDays: 3, frequency: { count: 5, days: 7 }, exclude: [], sender: { deliveryMode: "live" } }))).status).toBe(200);
  });

  it("Check now respects the on/off switch", async () => {
    session = superAdmin;
    const { PUT } = await import("@/app/api/admin/abandoned-carts/reminders/settings/route");
    const { POST } = await import("@/app/api/admin/abandoned-carts/scan/route");
    const email = emailOf("check");
    await makeCart("Cleo Check", email, { idleMinutes: 45 });
    await call(PUT, "/api/admin/abandoned-carts/reminders/settings", put({ enabled: false }));
    sent.length = 0;
    let res = await call(POST, "/api/admin/abandoned-carts/scan", { method: "POST" });
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ success: true, scanned: 0, sent: 0, disabled: true });
    expect(sent).toHaveLength(0);

    // Switched on: the cart left 45 minutes ago gets the first starter email (sent right after the 30-minute quiet time).
    await call(PUT, "/api/admin/abandoned-carts/reminders/settings", put({ enabled: true }));
    res = await call(POST, "/api/admin/abandoned-carts/scan", { method: "POST" });
    expect(await json(res)).toMatchObject({ success: true, disabled: false });
    const mine = sent.filter((m) => m.email === email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toBe("Your cart is waiting, with 15% off for you");
    expect(mine[0].html).toMatch(/CLEO15/);
    // Links are wrapped in click tracking; the button leads to Pairo's cross-device restore link.
    const hrefs = (mine[0].html.match(/href="[^"]*"/g) || []).map((h) => h.slice(6, -1).replace(/&amp;/g, "&"));
    const button = hrefs.find((h) => h.includes("/api/marketing/c/"));
    expect(new URL(button).searchParams.get("u")).toMatch(/\/checkout\?recover=[a-f0-9]{48}&utm_source=email/);

    // Clicking it: the tracked link redirects to the restore link, which rebuilds the cart with the personal code.
    const click = await import("@/app/api/marketing/c/[token]/route");
    const clickUrl = new URL(button);
    const token = clickUrl.pathname.split("/").pop();
    const redirect = await click.GET(new Request(`http://localhost${clickUrl.pathname}${clickUrl.search}`), { params: Promise.resolve({ token }) });
    const target = new URL(redirect.headers.get("location"));
    expect(target.pathname).toBe("/checkout");
    const recover = await import("@/app/api/checkout/recover/route");
    const restored = await json(await recover.GET(new Request(`http://localhost/api/checkout/recover?token=${target.searchParams.get("recover")}`)));
    expect(restored).toMatchObject({ success: true, voucherCode: "CLEO15" });
    expect(restored.items).toHaveLength(1);
    expect(restored.items[0]).toMatchObject({ name: `${TAG} Test Jacket`, quantity: 2 });
    expect(mine[0].html).toMatch(/\/api\/marketing\/unsubscribe\?t=|\/api\/marketing\/c\//); // unsubscribe / tracked links

    // Running again sends nothing new: each reminder goes to a cart once.
    sent.length = 0;
    await call(POST, "/api/admin/abandoned-carts/scan", { method: "POST" });
    expect(sent.filter((m) => m.email === email)).toHaveLength(0);
  });

  it("Send now sends the cart's next reminder, logs who pressed the button, and explains refusals", async () => {
    session = superAdmin;
    const { POST } = await import("@/app/api/admin/abandoned-carts/[id]/send/route");
    const send = (id) => call(POST, `/api/admin/abandoned-carts/${id}/send`, { method: "POST" }, { params: Promise.resolve({ id }) });

    expect((await send("not-an-id")).status).toBe(404);
    expect((await send(new mongoose.Types.ObjectId().toString())).status).toBe(404);

    const email = emailOf("now");
    const cart = await makeCart("Nina Now", email, { idleMinutes: 2 });
    sent.length = 0;
    let res = await send(cart._id.toString());
    expect(res.status).toBe(200);
    let body = await json(res);
    expect(body).toMatchObject({ success: true, result: { result: "sent", reminderName: "Your cart is waiting, with 15% off" } });
    expect(body.result.code).toMatch(/^NINA15[A-Z0-9]*$/); // Pairo-style personal code
    expect(sent).toHaveLength(1);
    expect(sent[0].email).toBe(email);
    expect(sent[0].html).toMatch(/<img src="https?:\/\/[^"/]+\/uploads\/test%20jacket\.png\?em=1"/); // a photo an inbox can open
    const code = body.result.code;
    expect(await Discount.findOne({ code }).lean()).toMatchObject({ type: "percentage", value: 15, usageLimit: 1, specificCustomerEmails: [email], source: "abandoned-cart" });

    const log = await AbandonedCartEmailLog.findOne({ cartId: cart._id }).lean();
    expect(log).toMatchObject({ status: "sent", trigger: "manual", voucherCode: code, reminderName: "Your cart is waiting, with 15% off" });
    expect(String(log.triggeredBy)).toBe(staffId);

    // The next press sends the 24-hour email at once, with the same code.
    res = await send(cart._id.toString());
    body = await json(res);
    expect(body).toMatchObject({ success: true, result: { result: "sent", reminderName: "Still thinking it over? (24 hours later)", code } });

    // Every active email has gone to this cart.
    res = await send(cart._id.toString());
    expect(res.status).toBe(409);
    expect((await json(res)).error).toMatch(/already gone to this cart/i);

    // Staff can pick an active email themselves, even one that already went: same code, no second one.
    const { GET } = await import("@/app/api/admin/abandoned-carts/[id]/send/route");
    const ctx = { params: Promise.resolve({ id: cart._id.toString() }) };
    const sendPicked = (id, reminderId) => call(POST, `/api/admin/abandoned-carts/${id}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reminderId }) }, { params: Promise.resolve({ id }) });
    const list = await json(await call(GET, `/api/admin/abandoned-carts/${cart._id}/send`, undefined, ctx));
    expect(list).toMatchObject({ success: true, to: email, deliveryMode: "live" });
    expect(list.emails.length).toBeGreaterThanOrEqual(2);
    expect(list.emails.slice(0, 2).map((e) => [e.status, e.fits])).toEqual([["sent", true], ["sent", true]]);
    sent.length = 0;
    const again = await json(await sendPicked(cart._id.toString(), list.emails[0].id));
    expect(again).toMatchObject({ success: true, result: { result: "sent", reminderName: "Your cart is waiting, with 15% off", code } });
    expect(sent.map((m) => m.email)).toEqual([email]);
    expect(await Discount.countDocuments({ specificCustomerEmails: email })).toBe(1);
    const entries = (await AbandonedCart.findById(cart._id).lean()).reminders;
    expect(entries.map((r) => r.status)).toEqual(["sent", "sent"]); // still one entry per email

    // Out of order works too; an email that is off, or that this cart doesn't qualify for, is refused.
    const jumper = await makeCart("Jo Jumper", emailOf("jump"), { idleMinutes: 2 });
    expect(await json(await sendPicked(jumper._id.toString(), list.emails[1].id))).toMatchObject({ success: true, result: { reminderName: list.emails[1].name } });
    const off = await CartReminder.create({ name: `${TAG} off`, subject: "x", active: false, blocks: [] });
    const big = await CartReminder.create({ name: `${TAG} big`, subject: "x", active: true, delay: { value: 9, unit: "days" }, blocks: [], cartTotal: { op: "at_least", amount: 100000 } });
    sent.length = 0;
    const offRes = await sendPicked(jumper._id.toString(), off._id.toString());
    expect([offRes.status, (await json(offRes)).error]).toEqual([409, expect.stringMatching(/no longer active/i)]);
    const bigRes = await sendPicked(jumper._id.toString(), big._id.toString());
    expect([bigRes.status, (await json(bigRes)).error]).toEqual([409, expect.stringMatching(/conditions/i)]);
    expect((await sendPicked(jumper._id.toString(), "nope")).status).toBe(400);
    expect(sent).toHaveLength(0);
    // An email without a code of its own shows the price checkout gives now: the site-wide sale, while it runs.
    const plain = await CartReminder.create({ name: `${TAG} plain`, subject: "x", active: true, delay: { value: 9, unit: "days" }, contentMode: "html", html: "{{cart_items}}{{unsubscribe_link}}" });
    const sale = await Discount.create({ code: `${TAG}SALE`.toUpperCase(), type: "percentage", value: 30, isActive: true, autoApply: true, autoApplyLabel: "New Year Sale", startDate: new Date(Date.now() - 60_000), endDate: new Date(Date.now() + 3_600_000) });
    const shopper = await makeCart("Sally Sale", emailOf("sale"), { idleMinutes: 2 });
    expect((await sendPicked(shopper._id.toString(), plain._id.toString())).status).toBe(200);
    const saleText = sent.pop().html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(saleText).toContain("Subtotal $200.00 New Year Sale (30% off) -$60.00 Your price $140.00");
    await Discount.deleteOne({ _id: sale._id });
    expect((await sendPicked(shopper._id.toString(), plain._id.toString())).status).toBe(200);
    expect(sent.pop().html).not.toMatch(/Your price|New Year Sale/);
    await CartReminder.deleteOne({ _id: plain._id });

    // A picked email whose coupon is gone sends nothing and leaves no trace: the automatic emails carry on.
    const dead = await CartReminder.create({ name: `${TAG} dead`, subject: "x", active: true, delay: { value: 9, unit: "days" }, blocks: [], discount: { mode: "coupon", couponId: new mongoose.Types.ObjectId() } });
    const fresh = await makeCart("Cora Coupon", emailOf("coupon"), { idleMinutes: 2 });
    const deadRes = await sendPicked(fresh._id.toString(), dead._id.toString());
    expect([deadRes.status, (await json(deadRes)).error]).toEqual([409, expect.stringMatching(/coupon/i)]);
    const untouched = await AbandonedCart.findById(fresh._id).lean();
    expect([untouched.reminders.length, untouched.sequenceStartedAt, untouched.reminderTo]).toEqual([0, undefined, undefined]);
    expect(sent).toHaveLength(0);
    // Two presses at once send one email.
    const both = await Promise.all([1, 2].map(() => sendPicked(cart._id.toString(), list.emails[0].id)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(sent.filter((m) => m.email === email)).toHaveLength(1);
    await CartReminder.deleteMany({ _id: { $in: [off._id, big._id, dead._id] } });

    // A mail server refusing the email is reported with its message.
    const { sendMarketingTransport } = await import("@/lib/email");
    sendMarketingTransport.mockImplementationOnce(async () => {
      const err = new Error("554 message rejected");
      err.responseCode = 554;
      throw err;
    });
    const other = await makeCart("Fay Fail", emailOf("fail"), { idleMinutes: 2 });
    const failed = await send(other._id.toString());
    expect(failed.status).toBe(502);
    expect((await json(failed)).error).toContain("554 message rejected");

    // A cart with nothing left that can be bought (sold out) is not emailed.
    const soldOut = await Product.create({ name: `${TAG} Sold Out Jacket`, price: 90, status: "Published", stock: 0 });
    const empty = await makeCart("Sol Soldout", emailOf("soldout"), { idleMinutes: 2 });
    await AbandonedCart.collection.updateOne({ _id: empty._id }, { $set: { items: [{ productId: soldOut._id, name: "Sold Out Jacket", price: 90, quantity: 1 }] } });
    const emptyRes = await send(empty._id.toString());
    expect(emptyRes.status).toBe(409);
    expect((await json(emptyRes)).error).toMatch(/nothing left in this cart/i);

    // Someone who already ordered is never emailed.
    const third = await makeCart("Olga Ordered", emailOf("ordered"), { idleMinutes: 2 });
    await AbandonedCart.collection.updateOne({ _id: third._id }, { $set: { status: "recovered" } });
    const recovered = await send(third._id.toString());
    expect(recovered.status).toBe(409);
    expect((await json(recovered)).error).toMatch(/already placed an order/i);
  });
});
