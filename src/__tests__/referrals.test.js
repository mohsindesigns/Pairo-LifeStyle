import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// The referral scan acts on every order in the database, so this file runs on its own database (dropped at the end).
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  if (!["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("referrals.test.js only runs against a local MongoDB");
  u.pathname = "/pairo_referrals_test";
  process.env.MONGODB_URI = u.toString();
}

// Only the actual sending is replaced; the real email builders are used.
const mailer = vi.hoisted(() => ({ invites: [], rewards: [], fail: false, smtp: true }));
vi.mock("@/lib/email", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    isSmtpConfigured: () => mailer.smtp,
    sendReferralInviteEmail: vi.fn(async (to, opts) => {
      if (mailer.fail) throw new Error("550 mailbox unavailable");
      const built = real.buildReferralInviteEmail(opts);
      mailer.invites.push({ to, ...opts, built });
      return { messageId: `<inv-${mailer.invites.length}@example.invalid>`, subject: built.subject };
    }),
    sendReferralRewardEmail: vi.fn(async (to, opts) => {
      if (mailer.fail) throw new Error("550 mailbox unavailable");
      const built = real.buildReferralRewardEmail(opts);
      mailer.rewards.push({ to, ...opts, built });
      return { messageId: `<rwd-${mailer.rewards.length}@example.invalid>`, subject: built.subject };
    }),
  };
});

import Order from "@/models/Order";
import Product from "@/models/Product";
import Discount from "@/models/Discount";
import ReferralSettings from "@/models/ReferralSettings";
import ReferralInvite from "@/models/ReferralInvite";
import ReferralConversion from "@/models/ReferralConversion";
import { buildReferralInviteEmail, buildReferralRewardEmail } from "@/lib/email";
import { validateLegacyDiscount } from "@/lib/couponValidator";
import { resolveCartDiscounts } from "@/lib/cartDiscounts";
import {
  generateReferralCode, cleanReferralSettings, saveReferralSettings, getReferralSettings, runReferralScan,
  sendInviteForEmail, recordReferralOrder, deliveredAtOf, conversionDecision, setReferralCodeActive, referralOverview,
  sendTestInviteEmail, CODE_ALPHABET,
} from "@/lib/referrals/service";

const DAY = 864e5;
const T0 = new Date(Date.now() - 60 * DAY); // when the program was switched on
const at = (days) => new Date(T0.getTime() + days * DAY);
let seq = 0;
let product;

const makeOrder = async (email, { deliveredDay = null, status = deliveredDay !== null ? "Delivered" : "Pending", ...extra } = {}) => {
  const createdAt = deliveredDay !== null ? at(deliveredDay - 5) : new Date();
  const timeline = [{ status: "Pending", message: "placed", timestamp: createdAt, source: "System" }];
  if (deliveredDay !== null) {
    timeline.push({ status: "Shipped", message: "shipped", timestamp: at(deliveredDay - 2), source: "Admin" });
    timeline.push({ status: "Delivered", message: "delivered", timestamp: at(deliveredDay), source: "Admin" });
    timeline.push({ status: "Delivered", message: "note", timestamp: at(deliveredDay + 1), source: "Admin", staffOnly: true });
  }
  const doc = {
    orderNumber: `RT-${++seq}`, status, isDeleted: false, createdAt, updatedAt: deliveredDay !== null ? at(deliveredDay + 1) : new Date(),
    items: [{ productId: new mongoose.Types.ObjectId(), name: "Jacket", quantity: 1, priceAtPurchase: 100 }],
    shippingAddress: { fullName: "Dana <b>Smith</b>" }, customer: { email, isGuest: true },
    financials: { subtotal: 100, total: 100, promoCode: null }, payment: { method: "Card", status: "Paid" }, timeline, ...extra,
  };
  const r = await Order.collection.insertOne(doc);
  return { ...doc, _id: r.insertedId };
};
const enable = async (extra = {}) => {
  await saveReferralSettings({ enabled: true, ...extra });
  await ReferralSettings.updateOne({ key: "main" }, { $set: { startFrom: T0 } });
};
const line = (p, quantity = 1) => ({ id: p._id.toString(), _id: p._id.toString(), name: p.name, price: p.price, quantity });

describe("refer a friend", () => {
  beforeAll(async () => {
    const dbConnect = (await import("@/lib/db")).default;
    await dbConnect();
    expect(mongoose.connection.name).toBe("pairo_referrals_test");
    await mongoose.connection.dropDatabase();
    await Promise.all([Discount, ReferralSettings, ReferralInvite, ReferralConversion, Order].map((m) => m.syncIndexes()));
    product = await Product.create({ name: "Ref Jacket", slug: "ref-jacket", price: 100, status: "Published", productType: "simple", manageStock: false });
  });
  afterAll(async () => {
    if (mongoose.connection.name === "pairo_referrals_test") await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });
  beforeEach(async () => {
    mailer.invites.length = 0; mailer.rewards.length = 0; mailer.fail = false; mailer.smtp = true;
    await Promise.all([Order, Discount, ReferralSettings, ReferralInvite, ReferralConversion].map((m) => m.deleteMany({})));
  });

  describe("codes", () => {
    it("REF- plus 6 characters from the readable alphabet, random via crypto (never Math.random)", () => {
      const spy = vi.spyOn(Math, "random");
      const codes = Array.from({ length: 300 }, () => generateReferralCode());
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
      for (const c of codes) expect(c).toMatch(new RegExp(`^REF-[${CODE_ALPHABET}]{6}$`));
      expect(new Set(codes).size).toBe(codes.length);
      expect(CODE_ALPHABET).not.toMatch(/[01IO]/);
    });
  });

  describe("settings", () => {
    it("rejects bad values and unknown fields; ignores read-only fields", () => {
      const { errors } = cleanReferralSettings({
        friendPercent: 95, referrerPercent: 0, delayDays: 1.5, rewardValidDays: -1, rewardWhen: "shipped",
        enabled: "yes", emailBody: "", emailSubject: "x".repeat(201), isAdmin: true,
      });
      expect(errors).toHaveLength(9);
      expect(errors.join(" ")).toMatch(/Unknown setting: isAdmin/);
      const ok = cleanReferralSettings({ friendPercent: "25", delayDays: 7, rewardValidDays: 0, rewardWhen: "paid", startFrom: "2020-01-01", _id: "x", updatedAt: "y", emailBody: "  Hi {firstName}  " });
      expect(ok.errors).toEqual([]);
      expect(ok.value).toEqual({ friendPercent: 25, delayDays: 7, rewardValidDays: 0, rewardWhen: "paid", emailBody: "Hi {firstName}" });
      expect(cleanReferralSettings(null).errors).toHaveLength(1);
    });

    it("save throws a 400 with the errors; startFrom is set the first time it is switched on, and kept", async () => {
      await expect(saveReferralSettings({ friendPercent: 100 })).rejects.toMatchObject({ status: 400 });
      const before = await getReferralSettings();
      expect(before).toMatchObject({ enabled: false, startFrom: null, delayDays: 14, friendPercent: 30, referrerPercent: 30, rewardWhen: "delivered", rewardValidDays: 90 });
      const on = await saveReferralSettings({ enabled: true }, { id: String(new mongoose.Types.ObjectId()), name: "Owner" });
      expect(on.startFrom).toBeInstanceOf(Date);
      expect(on.updatedBy).toEqual({ name: "Owner" });
      await saveReferralSettings({ enabled: false });
      const again = await saveReferralSettings({ enabled: true });
      expect(again.startFrom.getTime()).toBe(on.startFrom.getTime());
    });
  });

  describe("invites", () => {
    it("delivered time is the start of the last Delivered run in the timeline", async () => {
      const o = await makeOrder("a@example.invalid", { deliveredDay: 3 });
      expect(deliveredAtOf(o).getTime()).toBe(at(3).getTime());
      expect(deliveredAtOf({ updatedAt: at(9), timeline: [] }).getTime()).toBe(at(9).getTime());
    });

    it("only after delayDays, only for orders delivered after startFrom, once per email ever", async () => {
      await enable();
      await makeOrder("Due@Example.invalid", { deliveredDay: 2 });
      await makeOrder("due@example.invalid", { deliveredDay: 4 }); // same customer, second order
      await makeOrder("old@example.invalid", { deliveredDay: -3 }); // delivered before the program started
      await makeOrder("shipped@example.invalid", { status: "Shipped" });
      await makeOrder("trashed@example.invalid", { deliveredDay: 2, isDeleted: true });
      await makeOrder("refunded@example.invalid", { deliveredDay: 2, payment: { status: "Refunded" } });

      expect((await runReferralScan(at(10))).invitesSent).toBe(0); // 8 days after delivery: too early
      const r = await runReferralScan(at(17));
      expect(r.invitesSent).toBe(1);
      expect(mailer.invites.map((m) => m.to)).toEqual(["due@example.invalid"]);
      const invite = await ReferralInvite.findOne({ referrerEmail: "due@example.invalid" }).lean();
      expect(invite).toMatchObject({ status: "sent", firstName: "Dana" });
      const code = await Discount.findById(invite.discountId).lean();
      expect(code).toMatchObject({
        code: invite.code, source: "referral", type: "percentage", value: 30, usagePerUserLimit: 1, firstOrderOnly: true,
        stripeSyncStatus: "unsupported", referrerEmail: "due@example.invalid", isActive: true,
      });
      expect(code.usageLimit ?? null).toBeNull();
      expect(code.specificCustomerEmails).toEqual([]);

      // later scans and later orders never send a second invite
      await makeOrder("due@example.invalid", { deliveredDay: 20 });
      await Promise.all([runReferralScan(at(40)), runReferralScan(at(40))]);
      expect(mailer.invites).toHaveLength(1);
      expect(await Discount.countDocuments({ source: "referral" })).toBe(1);
      expect(await ReferralInvite.countDocuments()).toBe(1);

      // send-now without force skips; resend reuses the same code
      expect(await sendInviteForEmail("DUE@example.invalid")).toEqual({ status: "skipped", reason: "already-sent" });
      expect(await sendInviteForEmail("due@example.invalid", { force: true })).toEqual({ status: "sent", code: invite.code });
      expect(mailer.invites[1].code).toBe(invite.code);
      expect(await sendInviteForEmail("nobody@example.invalid")).toEqual({ status: "skipped", reason: "no-delivered-order" });
    });

    it("nothing is sent while switched off or without email; a failed send is recorded and retried later", async () => {
      await makeOrder("c@example.invalid", { deliveredDay: 1 });
      await ReferralSettings.create({ key: "main", enabled: false, startFrom: T0 });
      expect((await runReferralScan(at(30))).invitesSent).toBe(0);
      await ReferralSettings.updateOne({ key: "main" }, { $set: { enabled: true } });
      mailer.smtp = false;
      expect((await runReferralScan(at(30))).invitesSent).toBe(0);
      expect(await ReferralInvite.countDocuments()).toBe(0);

      mailer.smtp = true; mailer.fail = true;
      expect((await runReferralScan(at(30))).invitesFailed).toBe(1);
      expect(await ReferralInvite.findOne().lean()).toMatchObject({ status: "failed", attempts: 1, error: expect.stringMatching(/550/) });
      mailer.fail = false;
      await ReferralInvite.updateOne({}, { $set: { lastAttemptAt: new Date(Date.now() - 7 * 3600e3) } });
      expect((await runReferralScan(new Date())).invitesSent).toBe(1);
      expect(await ReferralInvite.findOne().lean()).toMatchObject({ status: "sent", attempts: 2 });
    });
  });

  describe("using the code", () => {
    const referralCode = async (extra = {}) => Discount.create({
      code: generateReferralCode(), type: "percentage", value: 30, usagePerUserLimit: 1, firstOrderOnly: true, isActive: true,
      source: "referral", referrerEmail: "owner@example.invalid", stripeSyncStatus: "unsupported", ...extra,
    });
    const check = (d, email, userId = null) => validateLegacyDiscount(d, { cartSubtotal: 100, items: [], email, userId });

    it("the referrer can't use their own code; a friend can, once; only new customers; not while switched off", async () => {
      await enable();
      const ownerId = new mongoose.Types.ObjectId();
      const d = await referralCode({ referrerCustomerId: ownerId });
      expect(await check(d, "OWNER@example.invalid")).toMatchObject({ valid: false, reason: "own_referral", error: "You can't use your own referral code." });
      expect(await check(d, "other@example.invalid", String(ownerId))).toMatchObject({ valid: false, reason: "own_referral" });
      expect(await check(d, "friend@example.invalid")).toEqual({ valid: true });

      await makeOrder("friend@example.invalid", { status: "Processing", financials: { total: 70, promoCode: d.code } });
      const again = await check(d, "friend@example.invalid");
      expect(again.valid).toBe(false);
      expect(["first_order", "already_used"]).toContain(again.reason);

      await makeOrder("customer@example.invalid", { deliveredDay: 1 });
      expect(await check(d, "customer@example.invalid")).toMatchObject({ valid: false, reason: "first_order" });

      await saveReferralSettings({ enabled: false });
      expect(await check(d, "new@example.invalid")).toMatchObject({ valid: false, reason: "inactive" });
    });

    it("one coupon per order: a typed referral code replaces the automatic coupon; own code falls back to it, never both", async () => {
      await enable();
      const d = await referralCode();
      const auto = await Discount.create({ code: "AUTOSALE", type: "percentage", value: 10, autoApply: true, autoApplyLabel: "Sale", isActive: true, usagePerUserLimit: null });
      const typed = await resolveCartDiscounts({ items: [line(product)], code: d.code.toLowerCase(), email: "friend@example.invalid", strictCode: true });
      const legacy = typed.appliedPromotions.filter((p) => p.isLegacy);
      expect(legacy.map((p) => p.code)).toEqual([d.code]);
      expect(typed.discountTotal).toBe(30);

      const own = await resolveCartDiscounts({ items: [line(product)], code: d.code, email: "owner@example.invalid", strictCode: false });
      expect(own.appliedPromotions.filter((p) => p.isLegacy).map((p) => p.code)).toEqual([auto.code]);
      expect(own.notices.map((n) => n.message).join(" ")).toMatch(/own referral code/);
      const strict = await resolveCartDiscounts({ items: [line(product)], code: d.code, email: "owner@example.invalid", strictCode: true });
      expect(strict.codeError).toMatchObject({ status: 400, error: "You can't use your own referral code." });
    });

    it("an admin can switch a code off; unknown ids are a 404", async () => {
      const d = await referralCode();
      expect(await setReferralCodeActive(String(d._id), false)).toMatchObject({ ok: true, isActive: false });
      await expect(setReferralCodeActive(String(new mongoose.Types.ObjectId()), false)).rejects.toMatchObject({ status: 404 });
      await expect(setReferralCodeActive("nope", true)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("rewards", () => {
    let code;
    beforeEach(async () => {
      await enable({ rewardValidDays: 90 });
      await makeOrder("owner@example.invalid", { deliveredDay: 1 });
      await runReferralScan(at(16));
      code = (await ReferralInvite.findOne({ referrerEmail: "owner@example.invalid" }).lean()).code;
      mailer.invites.length = 0;
    });

    it("pending until the friend's order is delivered; then exactly one reward, emailed once", async () => {
      const friend = await makeOrder("friend@example.invalid", { status: "Shipped", financials: { total: 70, promoCode: code } });
      const conv = await recordReferralOrder(friend);
      expect(conv).toMatchObject({ status: "pending", code, referrerEmail: "owner@example.invalid", friendEmail: "friend@example.invalid", orderTotal: 70 });
      expect(await recordReferralOrder(friend)).toMatchObject({ _id: conv._id }); // once per order

      expect((await runReferralScan()).rewardsIssued).toBe(0);
      await Order.updateOne({ _id: friend._id }, { $set: { status: "Delivered" } });
      const [a, b] = await Promise.all([runReferralScan(), runReferralScan()]);
      expect(a.rewardsIssued + b.rewardsIssued).toBe(1);
      await runReferralScan();

      const done = await ReferralConversion.findById(conv._id).lean();
      expect(done).toMatchObject({ status: "rewarded", rewardCode: expect.stringMatching(/^RWD-/) });
      expect(done.rewardEmailSentAt).toBeInstanceOf(Date);
      const rewards = await Discount.find({ source: "referral-reward" }).lean();
      expect(rewards).toHaveLength(1);
      expect(rewards[0]).toMatchObject({ value: 30, usageLimit: 1, usagePerUserLimit: 1, specificCustomerEmails: ["owner@example.invalid"], isActive: true });
      expect(Math.round((rewards[0].endDate - Date.now()) / DAY)).toBe(90);
      expect(mailer.rewards).toHaveLength(1);
      expect(mailer.rewards[0]).toMatchObject({ to: "owner@example.invalid", code: rewards[0].code, percent: 30, firstName: "Dana" });

      const overview = await referralOverview({ search: "OWNER@" });
      expect(overview.stats).toMatchObject({ invitesSent: 1, codesUsed: 1, conversionsPending: 0, rewardsIssued: 1, revenueFromReferrals: 70 });
      expect(overview.invites[0]).toMatchObject({ referrerEmail: "owner@example.invalid", code, uses: 1, rewards: 1, active: true });
      expect(overview.conversions[0]).toMatchObject({ friendOrderNumber: friend.orderNumber, status: "rewarded" });
      expect((await referralOverview({ search: "zzz" })).invites).toHaveLength(0);
    });

    it("the scan records referral orders the checkout hook missed; the referrer's own order never counts", async () => {
      await makeOrder("friend2@example.invalid", { status: "Processing", financials: { total: 50, promoCode: code } });
      const own = await makeOrder("owner@example.invalid", { status: "Processing", financials: { total: 50, promoCode: code } });
      await runReferralScan();
      expect(await ReferralConversion.countDocuments()).toBe(1);
      expect(await recordReferralOrder(own)).toBeNull();
    });

    it("cancelled when the friend's order is cancelled or refunded first", async () => {
      const f1 = await makeOrder("f1@example.invalid", { status: "Processing", financials: { total: 70, promoCode: code } });
      const f2 = await makeOrder("f2@example.invalid", { status: "Processing", financials: { total: 70, promoCode: code } });
      await recordReferralOrder(f1); await recordReferralOrder(f2);
      await Order.updateOne({ _id: f1._id }, { $set: { status: "Cancelled" } });
      await Order.updateOne({ _id: f2._id }, { $set: { status: "Delivered", "payment.status": "Refunded" } });
      const r = await runReferralScan();
      expect(r).toMatchObject({ cancelled: 2, rewardsIssued: 0 });
      expect((await ReferralConversion.find().lean()).map((c) => c.status)).toEqual(["cancelled", "cancelled"]);
      expect(await Discount.countDocuments({ source: "referral-reward" })).toBe(0);
      expect(mailer.rewards).toHaveLength(0);
    });

    it("rewardWhen 'paid' rewards on payment", () => {
      expect(conversionDecision({ status: "Processing", payment: { status: "Paid" } }, "paid")).toBe("reward");
      expect(conversionDecision({ status: "Processing", payment: { status: "Paid" } }, "delivered")).toBe("wait");
      expect(conversionDecision({ status: "Delivered", payment: { status: "Pending" } }, "delivered")).toBe("reward");
      expect(conversionDecision(null)).toBe("cancel");
      expect(conversionDecision({ status: "Delivered", isDeleted: true })).toBe("cancel");
    });
  });

  describe("emails", () => {
    it("are built from the settings text with every value HTML-escaped and the code in a box", () => {
      const inv = buildReferralInviteEmail({
        firstName: "<script>x</script>", code: "REF-ABC234", friendPercent: 30, rewardPercent: 25,
        subject: "Hi {firstName}\r\nBcc: x", heading: "Refer <b>a</b> friend", body: "Hello {firstName},\n\nCode {code} gives {percent}% <i>off</i>; you get {rewardPercent}%.",
      });
      expect(inv.subject).toBe("Hi <script>x</script> Bcc: x");
      expect(inv.html).not.toMatch(/<script>|<b>a<\/b>|<i>off/);
      expect(inv.html).toContain("&lt;script&gt;");
      expect(inv.html).toContain("you get 25%");
      expect(inv.html).toContain("REF-ABC234");
      const rw = buildReferralRewardEmail({ firstName: "Sam", code: "RWD-XYZ234", percent: 30, expiresAt: new Date("2027-03-01T12:00:00Z"), subject: "{percent}% for {firstName}", body: "Your code: {code}" });
      expect(rw.subject).toBe("30% for Sam");
      expect(rw.html).toContain("RWD-XYZ234");
      expect(rw.html).toContain("March 1, 2027");
    });

    it("test email uses a sample code and records nothing", async () => {
      expect(await sendTestInviteEmail("staff@example.invalid")).toEqual({ sent: true });
      expect(mailer.invites[0]).toMatchObject({ to: "staff@example.invalid", code: "REF-SAMPLE" });
      expect(await ReferralInvite.countDocuments()).toBe(0);
      expect(await sendTestInviteEmail("bad")).toMatchObject({ sent: false });
    });
  });
});
