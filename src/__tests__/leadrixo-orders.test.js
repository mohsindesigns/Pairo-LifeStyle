import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import crypto from "crypto";
import http from "http";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// Integration test: needs a local MongoDB (never the live one). Uses its own database, dropped at the end, and a fake
// Leadrixo on this computer.
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  u.pathname = "/pairo_leadrixo_test";
  process.env.MONGODB_URI = u.toString();
}

import Order from "@/models/Order";
import LeadrixoOrderSync from "@/models/LeadrixoOrderSync";
import { leadrixoSaleState, leadrixoWebhookUrl, syncLeadrixoOrders } from "@/lib/leadrixoOrders";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const ago = (ms) => new Date(Date.now() - ms);

let server, received, reply, n = 0;

const makeOrder = async ({ createdAt = ago(60 * MIN), ...extra } = {}) => {
  const order = await Order.create({
    orderNumber: `LX-${Date.now()}-${++n}`,
    customer: { email: `buyer${n}@example.test` },
    shippingAddress: { fullName: "Test Buyer", phone: "+12025550123" },
    payment: { method: "Card", status: "Paid", paidAt: createdAt },
    financials: { total: 244.99, currency: "USD" },
    items: [{ name: "Jacket", quantity: 1, priceAtPurchase: 244.99 }],
    ...extra,
  });
  await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt } });
  return order;
};
const set = (order, $set) => Order.updateOne({ _id: order._id }, { $set });
const bodies = () => received.map((r) => JSON.parse(r.body));

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await mongoose.connect(process.env.MONGODB_URI);
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.writeHead(reply(JSON.parse(body))).end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(async () => {
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
beforeEach(async () => {
  received = [];
  reply = () => 200;
  await Promise.all([Order.deleteMany({}), LeadrixoOrderSync.deleteMany({})]);
  process.env.LEADRIXO_WEBHOOK_URL = `http://127.0.0.1:${server.address().port}/hooks/leads/test`;
  process.env.LEADRIXO_WEBHOOK_SECRET = "s3cret";
});
afterEach(() => {
  delete process.env.LEADRIXO_WEBHOOK_URL;
  delete process.env.LEADRIXO_WEBHOOK_SECRET;
});

describe("orders reported to Leadrixo", () => {
  it("sends a paid order once, by its order number, signed, and leaves the order untouched", async () => {
    const order = await makeOrder();
    const before = (await Order.findById(order._id).lean()).updatedAt;
    expect(await syncLeadrixoOrders()).toEqual({ sent: 1, failed: 0, more: false });
    expect(await syncLeadrixoOrders()).toMatchObject({ sent: 0 });
    expect(bodies()).toEqual([{ type: "sale", sale_id: order.orderNumber, value: "244.99", refunded: "0.00", currency: "USD", closed_at: order.payment.paidAt.toISOString(), email: order.customer.email, phone: "+12025550123", name: "Test Buyer", source: "Pairo store" }]);
    const { headers, body } = received[0];
    const want = crypto.createHmac("sha256", "s3cret").update(`${headers["x-leados-timestamp"]}.${body}`).digest("hex");
    expect(headers["x-leados-signature"]).toBe(`sha256=${want}`);
    expect((await Order.findById(order._id).lean()).updatedAt).toEqual(before);
  });

  it("covers payment links, staff orders and cash on delivery; not unpaid, free or brand-new orders", async () => {
    const custom = await makeOrder({ payment: { method: "Custom Order", status: "Pending" } });
    const gift = await makeOrder({ payment: { method: "Manual/Gift", status: "Paid" } });
    const cod = await makeOrder({ payment: { method: "Cash on Delivery", status: "Pending" } });
    await makeOrder({ payment: { method: "Card", status: "Failed" } });
    await makeOrder({ financials: { total: 0 } });
    await makeOrder({ createdAt: ago(5 * MIN) });
    await syncLeadrixoOrders();
    expect(bodies().map((b) => b.sale_id).sort()).toEqual([gift.orderNumber, cod.orderNumber].sort());
    // The customer pays through the link later.
    await set(custom, { "payment.status": "Paid", "payment.paidAt": ago(20 * MIN) });
    await syncLeadrixoOrders({ since: ago(DAY) });
    expect(bodies().at(-1).sale_id).toBe(custom.orderNumber);
  });

  it("reports refunds as a running total, and a cancelled or trashed order as fully refunded", async () => {
    const a = await makeOrder();
    const b = await makeOrder({ payment: { method: "Cash on Delivery", status: "Pending" } });
    const c = await makeOrder();
    await syncLeadrixoOrders();
    received = [];
    await set(a, { "payment.status": "Partially Refunded", "payment.refundedAmount": 44.99 });
    await set(b, { status: "Cancelled", "payment.status": "Cancelled" });
    await set(c, { isDeleted: true });
    await syncLeadrixoOrders({ since: ago(DAY) });
    await syncLeadrixoOrders({ since: ago(DAY) });
    expect(Object.fromEntries(bodies().map((x) => [x.sale_id, x.refunded]))).toEqual({ [a.orderNumber]: "44.99", [b.orderNumber]: "244.99", [c.orderNumber]: "244.99" });
    expect(received).toHaveLength(3);
  });

  it("sends past orders, oldest first and a batch at a time, without old cancelled ones", async () => {
    const old = await makeOrder({ createdAt: ago(200 * DAY) });
    await makeOrder({ createdAt: ago(100 * DAY), status: "Cancelled" });
    const recent = await makeOrder({ createdAt: ago(3 * DAY), status: "Cancelled" });
    const last = await makeOrder();
    expect(await syncLeadrixoOrders({ limit: 2 })).toEqual({ sent: 2, failed: 0, more: true });
    expect(await syncLeadrixoOrders({ limit: 2 })).toEqual({ sent: 1, failed: 0, more: false });
    expect(bodies().map((b) => [b.sale_id, b.refunded])).toEqual([[old.orderNumber, "0.00"], [recent.orderNumber, "244.99"], [last.orderNumber, "0.00"]]);
  });

  it("keeps a refused order and retries it later; one bad order does not hold up the others", async () => {
    const bad = await makeOrder({ createdAt: ago(5 * DAY) });
    const good = await makeOrder();
    await Order.collection.updateOne({ _id: bad._id }, { $set: { updatedAt: ago(5 * DAY) } });
    reply = (b) => (b.sale_id === bad.orderNumber ? 400 : 200);
    expect(await syncLeadrixoOrders()).toMatchObject({ sent: 1, failed: 1 });
    expect(bodies().map((b) => b.sale_id)).toEqual([bad.orderNumber, good.orderNumber]);
    reply = () => 200;
    expect(await syncLeadrixoOrders()).toMatchObject({ sent: 0, failed: 0 }); // not due yet
    await LeadrixoOrderSync.updateOne({ orderId: bad._id }, { $set: { nextAttemptAt: ago(MIN) } });
    expect(await syncLeadrixoOrders({ since: ago(DAY) })).toMatchObject({ sent: 1 });
    expect(await LeadrixoOrderSync.findOne({ orderId: bad._id }).lean()).toMatchObject({ attempts: 0, value: 244.99 });
  });

  it("stops at the first failure when Leadrixo itself is down or the address is wrong", async () => {
    await makeOrder();
    await makeOrder();
    for (const status of [503, 404]) {
      received = [];
      await LeadrixoOrderSync.deleteMany({});
      reply = () => status;
      expect(await syncLeadrixoOrders()).toMatchObject({ sent: 0, failed: 1 });
      expect(received).toHaveLength(1);
    }
  });

  it("two scans at the same time send each order once", async () => {
    for (let i = 0; i < 6; i++) await makeOrder();
    await Promise.all([syncLeadrixoOrders(), syncLeadrixoOrders(), syncLeadrixoOrders()]);
    expect(new Set(bodies().map((b) => b.sale_id)).size).toBe(6);
    expect(received).toHaveLength(6);
  });

  it("does nothing without a valid address", async () => {
    await makeOrder();
    delete process.env.LEADRIXO_WEBHOOK_URL;
    expect(await syncLeadrixoOrders()).toEqual({ sent: 0, failed: 0, more: false });
    expect(leadrixoWebhookUrl("http://t.leadrixo.com/hooks/leads/x")).toBeNull();
    expect(leadrixoWebhookUrl("https://t.leadrixo.com/hooks/leads/x")).toBe("https://t.leadrixo.com/hooks/leads/x");
  });

  it("a total lowered after sending is reported as a refund, and a refund is never taken back", () => {
    const order = { status: "Confirmed", createdAt: ago(DAY), payment: { method: "Cash on Delivery", status: "Pending" }, financials: { total: 80 } };
    expect(leadrixoSaleState(order, { sentAt: new Date(), value: 100, refunded: 0 })).toEqual({ value: 100, refunded: 20 });
    expect(leadrixoSaleState(order, { sentAt: new Date(), value: 100, refunded: 100 })).toBeNull();
  });
});
