import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

// Integration test: needs a local MongoDB (never the live one). Uses its own database, dropped at the end.
{
  const u = new URL(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairo");
  u.pathname = "/pairo_sizeconf_delay_test";
  process.env.MONGODB_URI = u.toString();
}

// No real mail: the mailer is replaced. Every order gets one size chart.
const { sendSizeConfirmationEmail } = vi.hoisted(() => ({
  sendSizeConfirmationEmail: vi.fn(async (order, { messageId }) => ({ messageId, subject: `Confirm size #${order.orderNumber}` })),
}));
vi.mock("@/lib/email", () => ({ sendSizeConfirmationEmail, getFromAddress: () => "Store <store@example.test>" }));
vi.mock("@/lib/orderSizeCharts", () => ({ resolveOrderSizeCharts: async () => [{ heading: "Jackets" }] }));

import Order from "@/models/Order";
import SizeConfirmation from "@/models/SizeConfirmation";
import { autoSendSizeConfirmation, sendDueSizeConfirmations, getSizeConfirmationDelayMs } from "@/lib/sizeConfirmationService";

let n = 0;
const makeOrder = (extra = {}) =>
  Order.create({
    orderNumber: `SCD-${Date.now()}-${++n}`,
    customer: { email: `buyer${n}@example.test`, name: "Test Buyer" },
    shippingAddress: { fullName: "Test Buyer" },
    payment: { method: "Cash on Delivery", status: "Pending" },
    items: [{ name: "Jacket", quantity: 1, priceAtPurchase: 100 }],
    ...extra,
  });

const makeDue = (id) => Order.updateOne({ _id: id }, { $set: { "sizeConfirmationEmail.dueAt": new Date(Date.now() - 1000) } });

describe("size confirmation email waits 30 minutes", () => {
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    await mongoose.connect(process.env.MONGODB_URI);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(() => {
    sendSizeConfirmationEmail.mockClear();
    vi.unstubAllEnvs();
  });

  it("defaults to 30 minutes", () => {
    expect(getSizeConfirmationDelayMs()).toBe(30 * 60 * 1000);
    vi.stubEnv("SIZE_CONFIRMATION_DELAY_MINUTES", "nonsense");
    expect(getSizeConfirmationDelayMs()).toBe(30 * 60 * 1000);
  });

  it("does not send when the order arrives, only once 30 minutes have passed, and only once", async () => {
    const order = await makeOrder();
    const before = Date.now();
    const r = await autoSendSizeConfirmation(order);
    expect(r.scheduled).toBe(true);
    expect(sendSizeConfirmationEmail).not.toHaveBeenCalled();

    const saved = await Order.findById(order._id).lean();
    const wait = saved.sizeConfirmationEmail.dueAt.getTime() - before;
    expect(wait).toBeGreaterThanOrEqual(30 * 60 * 1000 - 50);
    expect(wait).toBeLessThan(30 * 60 * 1000 + 5000);

    // A second trigger (e.g. the payment webhook) keeps the first time.
    expect((await autoSendSizeConfirmation(order)).scheduled).toBe(false);

    // Not due yet: nothing goes out.
    await sendDueSizeConfirmations();
    expect(sendSizeConfirmationEmail).not.toHaveBeenCalled();
    expect(await SizeConfirmation.countDocuments({ orderId: order._id })).toBe(0);

    // 30 minutes later.
    await makeDue(order._id);
    const s = await sendDueSizeConfirmations();
    expect(s.sent).toBe(1);
    expect(sendSizeConfirmationEmail).toHaveBeenCalledTimes(1);
    expect(await SizeConfirmation.countDocuments({ orderId: order._id, auto: true })).toBe(1);
    const after = await Order.findById(order._id).lean();
    expect(after.sizeConfirmationEmail.dueAt).toBeUndefined();
    expect(after.sizeConfirmationEmail.outcome).toBe("sent");

    await sendDueSizeConfirmations();
    expect(sendSizeConfirmationEmail).toHaveBeenCalledTimes(1);
  });

  it("sends nothing if the order was cancelled during the wait", async () => {
    const order = await makeOrder();
    await autoSendSizeConfirmation(order);
    await Order.updateOne({ _id: order._id }, { $set: { status: "Cancelled" } });
    await makeDue(order._id);
    await sendDueSizeConfirmations();
    expect(sendSizeConfirmationEmail).not.toHaveBeenCalled();
    expect((await Order.findById(order._id).lean()).sizeConfirmationEmail.outcome).toBe("cancelled");
  });

  it("sends nothing if an admin already sent it by hand during the wait", async () => {
    const order = await makeOrder();
    await autoSendSizeConfirmation(order);
    await SizeConfirmation.create({ orderId: order._id, orderNumber: order.orderNumber, customerEmail: "buyer@example.test", subject: "x", messageId: `<m-${order._id}@x>` });
    await makeDue(order._id);
    await sendDueSizeConfirmations();
    expect(sendSizeConfirmationEmail).not.toHaveBeenCalled();
    expect((await Order.findById(order._id).lean()).sizeConfirmationEmail.outcome).toBe("already-sent");
  });

  it("retries a failed send later instead of losing it", async () => {
    const order = await makeOrder();
    await autoSendSizeConfirmation(order);
    await makeDue(order._id);
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendSizeConfirmationEmail.mockRejectedValueOnce(new Error("SMTP down"));
    const s = await sendDueSizeConfirmations();
    expect(s.failed).toBe(1);
    const saved = await Order.findById(order._id).lean();
    expect(saved.sizeConfirmationEmail.dueAt.getTime()).toBeGreaterThan(Date.now());
    await makeDue(order._id);
    expect((await sendDueSizeConfirmations()).sent).toBe(1);
  });

  it("does nothing when automatic sending is off", async () => {
    vi.stubEnv("SIZE_CONFIRMATION_AUTO", "off");
    const order = await makeOrder();
    expect((await autoSendSizeConfirmation(order)).scheduled).toBe(false);
    expect((await Order.findById(order._id).lean()).sizeConfirmationEmail?.dueAt).toBeUndefined();
  });
});
