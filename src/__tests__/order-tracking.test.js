import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";
import {
  carrierChoice,
  carrierTrackingUrl,
  cleanHttpsUrl,
  dateInputToDate,
  formatTrackingNumber,
  isValidTrackingNumber,
  normalizeTrackingNumber,
  trackingPosition,
  trackingProgress,
  trackingUrlFor,
} from "@/lib/orderTracking";

dotenv.config({ path: ".env.local" });
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe("tracking numbers and links", () => {
  it("ignores spaces and groups the number in fours", () => {
    expect(normalizeTrackingNumber(" 9400 1118 9922 3456 7890 12 ")).toBe("9400111899223456789012");
    expect(formatTrackingNumber("9400111899223456789012")).toBe("9400 1118 9922 3456 7890 12");
    expect(isValidTrackingNumber("9400111899223456789012")).toBe(true);
    expect(isValidTrackingNumber("abc")).toBe(false);
    expect(isValidTrackingNumber("<script>")).toBe(false);
  });

  it("builds the carrier links and accepts only https links for Other", () => {
    expect(carrierTrackingUrl("USPS", "9400 1118")).toBe("https://tools.usps.com/go/TrackConfirmAction?tLabels=94001118");
    expect(carrierTrackingUrl("UPS", "1Z999")).toBe("https://www.ups.com/track?tracknum=1Z999");
    expect(carrierTrackingUrl("FedEx", "1234")).toBe("https://www.fedex.com/fedextrack/?trknbr=1234");
    expect(carrierTrackingUrl("DHL", "1234")).toBe("https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=1234");
    expect(carrierTrackingUrl("Other", "1234")).toBe("");
    expect(cleanHttpsUrl("https://track.example.com/a?b=1")).toBe("https://track.example.com/a?b=1");
    expect(cleanHttpsUrl("http://track.example.com")).toBe("");
    expect(cleanHttpsUrl("javascript:alert(1)")).toBe("");
  });

  it("recognises carrier names stored by the CRM", () => {
    expect(carrierChoice("dhl")).toBe("DHL");
    expect(carrierChoice("DHL Express")).toBe("DHL");
    expect(carrierChoice("TCS")).toBe("Other");
    expect(carrierChoice("")).toBe("");
    expect(trackingUrlFor("ups", "1Z9")).toBe("https://www.ups.com/track?tracknum=1Z9");
    expect(trackingUrlFor("TCS", "1Z9")).toBe("");
  });

  it("keeps date-only values on their day", () => {
    expect(dateInputToDate("2026-11-29").toISOString()).toBe("2026-11-29T12:00:00.000Z");
    expect(dateInputToDate("2026-02-30")).toBeNull();
    expect(dateInputToDate("11/29/2026")).toBeNull();
  });
});

describe("tracking steps", () => {
  it("maps each status onto the five steps", () => {
    expect(trackingPosition("Pending").current).toBe(0);
    expect(trackingPosition("Processing").current).toBe(1);
    expect(trackingPosition("Packed").current).toBe(2);
    expect(trackingPosition("Shipped").current).toBe(3);
    expect(trackingPosition("Out for Delivery")).toMatchObject({ current: 4, outForDelivery: true });
    expect(trackingPosition("Delivered").current).toBe(5);
    expect(trackingPosition("Cancelled").ended).toBe(true);
  });

  const order = {
    status: "Shipped",
    createdAt: "2026-11-28T20:14:00Z",
    tracking: { shippedAt: "2026-11-29T12:00:00Z" },
    timeline: [
      { status: "Pending", timestamp: "2026-11-28T20:14:00Z", source: "System" },
      { status: "Confirmed", timestamp: "2026-11-28T21:02:00Z", source: "System" },
      { status: "Packed", timestamp: "2026-11-29T08:00:00Z", source: "Admin", staffOnly: true },
      { status: "Packed", timestamp: "2026-11-29T17:40:00Z", source: "Admin" },
      { status: "Shipped", timestamp: "2026-11-29T22:55:00Z", source: "Admin" },
    ],
  };

  it("dates each step from the first entry that reached it, never from staff-only entries", () => {
    const p = trackingProgress(order);
    expect(p.reached).toBe(3);
    expect(p.steps.map((s) => s?.at || null)).toEqual([
      "2026-11-28T20:14:00.000Z",
      "2026-11-28T21:02:00.000Z",
      "2026-11-29T17:40:00.000Z",
      "2026-11-29T22:55:00.000Z",
      null,
    ]);
  });

  it("uses the shipped date staff entered when it is another day", () => {
    const p = trackingProgress({ ...order, tracking: { shippedAt: "2026-11-27T12:00:00Z" } });
    expect(p.steps[3]).toEqual({ at: "2026-11-27T12:00:00.000Z", dateOnly: true });
  });

  it("gives a cancelled order the steps it reached and when it ended", () => {
    const p = trackingProgress({
      status: "Cancelled",
      createdAt: "2026-11-28T20:14:00Z",
      timeline: [
        { status: "Confirmed", timestamp: "2026-11-28T21:02:00Z" },
        { status: "Cancelled", timestamp: "2026-11-29T16:00:00Z" },
      ],
    });
    expect(p.reached).toBe(1);
    expect(p.endedAt).toBe("2026-11-29T16:00:00.000Z");
  });
});

// ── The admin "Shipment tracking" box and the customer's tracking page (real MongoDB) ──

let session = null;
const emails = vi.hoisted(() => ({ sent: [], fail: false }));
vi.mock("next-auth", () => ({ default: () => () => {}, getServerSession: () => Promise.resolve(session) }));
vi.mock("@/lib/events", () => ({ default: { dispatch: vi.fn(async () => {}) } }));
vi.mock("@/lib/email", () => ({
  sendShipmentEmail: vi.fn(async (order) => {
    if (emails.fail) throw new Error("SMTP refused");
    emails.sent.push({ to: order.customer?.email, tracking: { ...order.tracking } });
  }),
}));
vi.mock("@/lib/rateLimit", () => ({ checkRateLimit: async () => ({ success: true }) }));

describe("shipment tracking: admin save and the customer's view", () => {
  const TAG = `trk${Date.now()}`;
  const staffId = new mongoose.Types.ObjectId().toString();
  const editor = { user: { id: staffId, isStaff: true, role: { slug: "manager", permissions: { orders: ["view", "update"] } } } };
  const viewer = { user: { id: staffId, isStaff: true, role: { slug: "support", permissions: { orders: ["view"] } } } };
  let Order, shipmentPOST, trackingGET, n = 0;

  const makeOrder = (status, extra = {}) => Order.create({
    orderNumber: `${TAG}-${++n}`,
    status,
    customer: { email: `${TAG}-${n}@pairo-mail-test.com`, name: "Sara Test" },
    shippingAddress: { fullName: "Sara Test", street: "1 Test St", city: "Lahore", country: "Pakistan" },
    items: [{ name: "Leather Jacket", priceAtPurchase: 200, quantity: 1 }],
    financials: { subtotal: 200, shippingCost: 0, total: 200, currency: "USD" },
    timeline: [{ status: "Pending", message: "Order placed.", source: "System" }],
    ...extra,
  });
  const save = (order, body) => shipmentPOST(
    new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: String(order._id) }) },
  );
  const track = (order) => trackingGET(new Request("http://localhost/api"), { params: Promise.resolve({ id: String(order._id) }) });
  const base = { carrier: "DHL", trackingNumber: "1234 5678 90", shippedOn: "2026-12-05", estimatedDelivery: "2026-12-09" };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
    Order = (await import("@/models/Order")).default;
    shipmentPOST = (await import("@/app/api/admin/orders/[id]/shipment/route.js")).POST;
    trackingGET = (await import("@/app/api/order-tracking/[id]/route.js")).GET;
  });
  beforeEach(() => {
    session = editor;
    emails.sent.length = 0;
    emails.fail = false;
  });
  afterAll(async () => {
    await Order.deleteMany({ orderNumber: { $regex: `^${TAG}` } });
    await mongoose.connection.close();
  });

  it("needs a staff member who can update orders", async () => {
    const order = await makeOrder("Packed");
    session = null;
    expect((await save(order, base)).status).toBe(401);
    session = viewer;
    expect((await save(order, base)).status).toBe(403);
  });

  it("checks the number, the link and the dates", async () => {
    const order = await makeOrder("Packed");
    expect((await save(order, { ...base, carrier: "Pigeon" })).status).toBe(400);
    expect((await save(order, { ...base, trackingNumber: "<b>" })).status).toBe(400);
    expect((await save(order, { ...base, carrier: "Other", trackingUrl: "http://track.test/1" })).status).toBe(400);
    expect((await save(order, { ...base, estimatedDelivery: "2026-12-01" })).status).toBe(400);
  });

  it("saves tracking without changing the status or emailing, as a staff-only note", async () => {
    const order = await makeOrder("Processing");
    const res = await save(order, base);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusChanged).toBe(false);
    expect(data.order.tracking).toMatchObject({ number: "1234567890", carrier: "DHL" });
    expect(data.order.tracking.url).toContain("tracking-id=1234567890");
    expect(new Date(data.order.tracking.shippedAt).toISOString()).toBe("2026-12-05T12:00:00.000Z");
    expect(emails.sent).toHaveLength(0);
    const saved = await Order.findById(order._id).lean();
    expect(saved.status).toBe("Processing");
    expect(saved.timeline.at(-1)).toMatchObject({ staffOnly: true, message: "Tracking added: DHL 1234567890." });
  });

  it("never jumps statuses: the email option is refused before Packed", async () => {
    const order = await makeOrder("Confirmed");
    const res = await save(order, { ...base, notify: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/one step at a time/);
    expect((await Order.findById(order._id).lean()).status).toBe("Confirmed");
  });

  it("moves a Packed order to Shipped and emails the customer", async () => {
    const order = await makeOrder("Packed");
    const data = await (await save(order, { ...base, carrier: "Other", carrierName: "TCS", trackingUrl: "https://tcs.test/t/1", notify: true })).json();
    expect(data).toMatchObject({ success: true, emailed: true, statusChanged: true });
    expect(data.order.status).toBe("Shipped");
    expect(data.order.tracking).toMatchObject({ carrier: "TCS", url: "https://tcs.test/t/1" });
    expect(data.order.tracking.emailedAt).toBeTruthy();
    expect(emails.sent).toEqual([expect.objectContaining({ to: order.customer.email })]);
    const saved = await Order.findById(order._id).lean();
    expect(saved.timeline.at(-1)).toMatchObject({ status: "Shipped", source: "Admin" });
    expect(saved.timeline.at(-1).staffOnly).toBeFalsy();
  });

  it("keeps the save when the email fails, and says so", async () => {
    const order = await makeOrder("Packed");
    emails.fail = true;
    const data = await (await save(order, { ...base, notify: true })).json();
    expect(data).toMatchObject({ success: true, emailed: false, emailError: "SMTP refused" });
    const saved = await Order.findById(order._id).lean();
    expect(saved.status).toBe("Shipped");
    expect(saved.tracking.emailedAt).toBeUndefined();
    expect(saved.timeline.at(-1)).toMatchObject({ staffOnly: true });
  });

  it("resends the email only for a shipped order with tracking", async () => {
    const packed = await makeOrder("Packed");
    expect((await save(packed, { resendEmail: true })).status).toBe(400);
    const shipped = await makeOrder("Shipped", { tracking: { number: "ABCD1234", carrier: "UPS" } });
    const data = await (await save(shipped, { resendEmail: true })).json();
    expect(data.emailed).toBe(true);
    expect(emails.sent).toHaveLength(1);
  });

  it("refuses a cancelled order's email", async () => {
    const order = await makeOrder("Cancelled");
    expect((await save(order, { ...base, notify: true })).status).toBe(400);
  });

  it("shows the customer the parcel and steps, never staff-only notes", async () => {
    const order = await makeOrder("Packed");
    await save(order, base); // staff-only "Tracking added" note while Packed
    await Order.updateOne({ _id: order._id }, { $set: { shippingSnapshot: { methodName: "Express" } } });
    await save(order, { ...base, notify: true });
    const data = await (await track(order)).json();
    expect(data.order.shipment).toMatchObject({
      carrier: "DHL",
      carrierKey: "DHL",
      trackingNumber: "1234567890",
      trackingNumberDisplay: "1234 5678 90",
    });
    expect(data.order.shipment.trackingUrl).toMatch(/^https:\/\/www\.dhl\.com/);
    expect(data.order.shippingMethod).toBe("Express");
    expect(data.order.progress.reached).toBe(3);
    expect(data.order.timeline.some((e) => /Tracking added/.test(e.message))).toBe(false);
    expect(data.order.timeline.at(-1).status).toBe("Shipped");
  });

  it("shows no parcel before there is a tracking number", async () => {
    const order = await makeOrder("Confirmed");
    const data = await (await track(order)).json();
    expect(data.order.shipment).toBeNull();
  });
});
