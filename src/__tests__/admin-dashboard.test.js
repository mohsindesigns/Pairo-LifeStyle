// Admin Dashboard home numbers (src/lib/adminDashboard.js, GET /api/admin/dashboard). Integration
// test: needs MongoDB (MONGODB_URI, a test database, never the live one). Its orders, carts and
// sessions sit in a range far in the future (2031) so no other data falls in it; "right now"
// counts are checked as differences. Everything it creates is removed afterwards.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ current: null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => () => {},
  getServerSession: vi.fn(async () => session.current),
}));

import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import AbandonedCart from "@/models/AbandonedCart";
import AnalyticsSession from "@/models/AnalyticsSession";
import AnalyticsEvent from "@/models/AnalyticsEvent";
import SizeConfirmation from "@/models/SizeConfirmation";
import { computeDashboard, resolveRange, dayStart, ATTENTION_FILTERS } from "@/lib/adminDashboard";
import { GET } from "@/app/api/admin/dashboard/route";

const RUN = `dsh${Date.now().toString(36)}`;
const SUPER = { id: "x", isStaff: true, role: { slug: "super-admin" } };
const ANALYTICS_ONLY = { id: "y", isStaff: true, role: { slug: "viewer", permissions: { analytics: ["view"] } } };
// "Now" is 2031-03-15 15:00 New York time (EDT, UTC-4).
const NOW = new Date("2031-03-15T19:00:00Z");
const pid = new mongoose.Types.ObjectId();
let n = 0;

const at = (day, hour = 12) => new Date(dayStart(day).getTime() + hour * 3600e3);

function order({ day, hour, total, status = "Delivered", pay = "Paid", method = "Card", refunded = 0, email, qty = 2, refunds = [], deleted = false }) {
  n += 1;
  return {
    orderNumber: `${RUN}-${n}`,
    status,
    items: [{ productId: pid, name: "Dash Test Jacket", priceAtPurchase: total / qty, quantity: qty }],
    financials: { subtotal: total, total, currency: "USD" },
    payment: { method, status: pay, refundedAmount: refunded },
    customer: { email: email || `${RUN}-${n}@example.com`, isGuest: !email },
    shippingAddress: { fullName: `Buyer ${n}` },
    refunds,
    isDeleted: deleted,
    createdAt: at(day, hour),
  };
}

beforeAll(async () => {
  await dbConnect();
  await AbandonedCart.init(); // indexes first, so the raw inserts below are not raced by index builds
  const repeat = `${RUN}-repeat@example.com`;
  await Order.collection.insertMany([
    // Selected 7-day period: 2031-03-09 .. 2031-03-15.
    order({ day: "2031-03-15", hour: 1, total: 100, email: repeat }), // 01:00 local, still the 15th
    order({ day: "2031-03-10", total: 200, refunded: 50, method: "Cash on Delivery",
      refunds: [
        { status: "Completed", amounts: { total: 50 }, requestedAt: at("2031-03-11"), completedAt: at("2031-03-12") },
        { status: "Rejected", amounts: { total: 20 }, requestedAt: at("2031-03-12") }, // never paid out
      ] }),
    order({ day: "2031-03-09", total: 300, status: "Cancelled" }),             // not a sale
    order({ day: "2031-03-09", total: 400, pay: "Refunded", status: "Delivered" }), // not a sale
    order({ day: "2031-03-09", total: 500, pay: "Failed", status: "Pending" }),     // not a sale
    order({ day: "2031-03-11", total: 600, deleted: true }),                    // trashed
    // Previous period: 2031-03-02 .. 2031-03-08.
    order({ day: "2031-03-08", total: 80, email: repeat }),
    order({ day: "2031-03-02", total: 120, qty: 3 }),
  ].map((o) => ({ ...o, updatedAt: o.createdAt })));
  await AbandonedCart.collection.insertMany([
    { sessionKey: `${RUN}-c1`, cartTotal: 70, status: "active", reminders: [{ status: "sent" }], createdAt: at("2031-03-13"), updatedAt: at("2031-03-13") },
    // Emailed by Pairo's earlier recovery email: counts as reminded too.
    { sessionKey: `${RUN}-c4`, cartTotal: 40, status: "active", recoveryEmail: { sent: true }, createdAt: at("2031-03-13"), updatedAt: at("2031-03-13") },
    { sessionKey: `${RUN}-c5`, cartTotal: 999, status: "active", isDeleted: true, createdAt: at("2031-03-13"), updatedAt: at("2031-03-13") }, // trashed
    { sessionKey: `${RUN}-c2`, cartTotal: 30, status: "active", reminders: [], createdAt: at("2031-03-14"), updatedAt: at("2031-03-14") },
    { sessionKey: `${RUN}-c3`, cartTotal: 90, status: "recovered", reminders: [{ status: "sent" }], reminderRecovery: { total: 88 }, createdAt: at("2031-03-11"), updatedAt: at("2031-03-11") },
  ]);
  await AnalyticsSession.collection.insertMany([
    { sessionId: `${RUN}-s1`, visitorId: `${RUN}-v1`, startedAt: at("2031-03-14"), conversionCount: 2 },
    // An add-to-cart only: a "conversion" in Pairo's analytics, not a purchase.
    { sessionId: `${RUN}-s2`, visitorId: `${RUN}-v1`, startedAt: at("2031-03-15"), conversionCount: 1 },
    { sessionId: `${RUN}-s3`, visitorId: `${RUN}-v2`, startedAt: at("2031-03-15"), conversionCount: 0 },
    { sessionId: `${RUN}-s4`, visitorId: `${RUN}-v3`, startedAt: at("2031-03-05"), conversionCount: 0 },
  ]);
  await AnalyticsEvent.collection.insertMany([
    { sessionId: `${RUN}-s1`, visitorId: `${RUN}-v1`, name: "add_to_cart", createdAt: at("2031-03-14", 10) },
    { sessionId: `${RUN}-s1`, visitorId: `${RUN}-v1`, name: "purchase", createdAt: at("2031-03-14", 11) },
    { sessionId: `${RUN}-s2`, visitorId: `${RUN}-v1`, name: "add_to_cart", createdAt: at("2031-03-15", 10) },
  ]);
});

afterAll(async () => {
  await Order.collection.deleteMany({ orderNumber: new RegExp(`^${RUN}-`) });
  await AbandonedCart.collection.deleteMany({ sessionKey: new RegExp(`^${RUN}-`) });
  await AnalyticsSession.collection.deleteMany({ sessionId: new RegExp(`^${RUN}-`) });
  await AnalyticsEvent.collection.deleteMany({ sessionId: new RegExp(`^${RUN}-`) });
  await SizeConfirmation.collection.deleteMany({ orderNumber: new RegExp(`^${RUN}-`) });
});

describe("resolveRange", () => {
  it("uses New York calendar days and a previous period of the same length", () => {
    const r = resolveRange({ range: "30d", now: new Date("2026-12-02T03:00:00Z") }); // Dec 1, 10 pm in New York
    expect([r.first, r.last, r.prevFirst, r.prevLast]).toEqual(["2026-11-02", "2026-12-01", "2026-10-03", "2026-11-01"]);
    expect(r.start.toISOString()).toBe("2026-11-02T05:00:00.000Z"); // EST
    expect(resolveRange({ range: "today", now: NOW })).toMatchObject({ first: "2031-03-15", prevFirst: "2031-03-14", hourly: true });
    expect(resolveRange({ range: "month", now: NOW })).toMatchObject({ first: "2031-03-01", days: 15, prevFirst: "2031-02-14" });
    expect(resolveRange({ range: "custom", from: "2031-03-20", to: "2031-03-01", now: NOW })).toMatchObject({ first: "2031-03-01", last: "2031-03-15" });
    expect(resolveRange({ range: "bogus", now: NOW }).key).toBe("30d");
  });

  it("uses the viewer's time zone when given one, and ignores one that does not exist", () => {
    // 2031-03-15 19:00 UTC is already the 16th in Karachi (UTC+5).
    const k = resolveRange({ range: "today", now: NOW, timeZone: "Asia/Karachi" });
    expect(k).toMatchObject({ first: "2031-03-16", tz: "Asia/Karachi" });
    expect(k.start.toISOString()).toBe("2031-03-15T19:00:00.000Z");
    expect(resolveRange({ range: "today", now: NOW, timeZone: "Not/AZone" })).toMatchObject({ first: "2031-03-15", tz: "America/New_York" });
  });
});

describe("computeDashboard", () => {
  it("computes sales, refunds, visitors, carts and customers for the range and the one before", async () => {
    const d = await computeDashboard({ user: SUPER, range: "7d", now: NOW });
    expect(d.range).toMatchObject({ first: "2031-03-09", last: "2031-03-15", prevFirst: "2031-03-02" });
    // Sales: 100 + (200 - 50); cancelled, refunded, failed and trashed orders are left out.
    expect(d.sales.cur).toEqual({ net: 250, orders: 2, items: 4 });
    expect(d.sales.prev).toEqual({ net: 200, orders: 2, items: 5 });
    expect(d.sales.series.net).toEqual([0, 150, 0, 0, 0, 0, 100]);
    expect(d.sales.series.prevNet).toEqual([120, 0, 0, 0, 0, 0, 80]);
    expect(d.sales.series.orders.reduce((a, b) => a + b, 0)).toBe(2);
    expect(d.topProducts[0]).toMatchObject({ id: String(pid), units: 4, sales: 300, prevSales: 200 });
    expect(d.payments).toEqual([
      { method: "Cash on Delivery", orders: 1, net: 150 },
      { method: "Card", orders: 1, net: 100 },
    ]);
    expect(d.refunds).toMatchObject({ cur: 50, prev: 0 });
    expect(d.refunds.series[3]).toBe(50);
    expect(d.visitors.cur).toEqual({ visitors: 2, sessions: 3, converted: 1 });
    expect(d.visitors.prev).toEqual({ visitors: 1, sessions: 1, converted: 0 });
    // Only the purchase counts as a conversion, not the add-to-cart.
    expect(d.visitors.series.converted.reduce((a, b) => a + b, 0)).toBe(1);
    expect(d.abandoned).toEqual({ carts: 4, reminded: 3, remindedOpen: 2, recovered: 1, recoveredValue: 88, openValue: 140 });
    expect(d.customers).toMatchObject({ ordering: 2, new: 1, returning: 1, guests: 1 });
  });

  it("charts a single day by hour", async () => {
    const d = await computeDashboard({ user: SUPER, range: "today", now: NOW });
    expect(d.range.buckets).toHaveLength(24);
    expect(d.sales.series.net[1]).toBe(100);
    expect(d.sales.cur.net).toBe(100);
  });

  it("counts what needs attention right now", async () => {
    const before = await computeDashboard({ user: SUPER, range: "today", now: NOW });
    const ids = await Order.collection.insertMany([
      order({ day: "2031-03-15", total: 10, status: "Pending", pay: "Pending", method: "Cash on Delivery" }),
      order({ day: "2031-03-15", total: 10, status: "Packed" }),
      { ...order({ day: "2031-03-15", total: 10, status: "Packed" }), tracking: { number: "1Z999" } }, // has tracking
      order({ day: "2031-03-15", total: 10, refunds: [{ status: "Pending", amounts: { total: 5 } }] }),
    ].map((o) => ({ ...o, orderNumber: `${o.orderNumber}-att` })));
    await SizeConfirmation.collection.insertMany([
      { orderNumber: `${RUN}-sz1`, messageId: `<${RUN}-sz1@test>`, unreadReplies: 2 },
      { orderNumber: `${RUN}-sz2`, messageId: `<${RUN}-sz2@test>`, unreadReplies: 0 },
    ]);
    const after = await computeDashboard({ user: SUPER, range: "today", now: NOW });
    expect(after.attention.awaitingProcessing.count - before.attention.awaitingProcessing.count).toBe(1);
    expect(after.attention.packedNoTracking.count - before.attention.packedNoTracking.count).toBe(1);
    expect(after.attention.refundRequests.count - before.attention.refundRequests.count).toBe(1);
    expect(after.attention.sizeReplies.count - before.attention.sizeReplies.count).toBe(1);
    expect(after.attention).toHaveProperty("customInquiries");
    expect(after.attention).toHaveProperty("giftingInquiries");
    expect(await Order.countDocuments(ATTENTION_FILTERS.awaitingProcessing)).toBe(after.attention.awaitingProcessing.count);
    await Order.collection.deleteMany({ _id: { $in: Object.values(ids.insertedIds) } });
  });

  it("leaves out what the staff member may not see", async () => {
    const d = await computeDashboard({ user: ANALYTICS_ONLY, range: "7d", now: NOW });
    expect(d.sales.cur.net).toBe(250);
    expect(d.recentOrders).toBeUndefined();
    expect(d.statusCounts).toBeUndefined();
    expect(d.refunds).toBeUndefined();
    expect(d.customers).toBeUndefined();
    expect(d.attention).toEqual({});
  });
});

describe("GET /api/admin/dashboard", () => {
  it("refuses non-staff and serves staff", async () => {
    session.current = null;
    expect((await GET(new Request("http://x/api/admin/dashboard"))).status).toBe(401);
    session.current = { user: SUPER };
    const res = await GET(new Request("http://x/api/admin/dashboard?part=badge"));
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(typeof (await res.json()).awaitingProcessing).toBe("number");
    session.current = { user: ANALYTICS_ONLY };
    expect((await (await GET(new Request("http://x/api/admin/dashboard?part=badge"))).json()).awaitingProcessing).toBeNull();
  });
});
