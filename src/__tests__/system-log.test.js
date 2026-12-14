import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import SystemLog from "@/models/SystemLog";
import QueueService from "@/lib/queue";
import pairoEvents from "@/lib/events";
import { recordSystemEvent } from "@/lib/systemLog";

// Queued tasks, CRM deliveries and order events are saved to the system log (they used to be written to the staff audit
// log, which refused every one of them), and an order event never stores the customer's details.
const tag = `syslog-${Date.now()}`;

beforeAll(async () => { await dbConnect(); });
afterAll(async () => {
  await SystemLog.deleteMany({ referenceId: { $regex: tag } });
  await mongoose.disconnect();
});

const waitFor = async (query) => {
  for (let i = 0; i < 50; i++) {
    const found = await SystemLog.findOne(query).lean();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
};

describe("system log", () => {
  it("saves an entry and expires it after 90 days", async () => {
    await recordSystemEvent({ event: "TEST_EVENT", referenceId: `${tag}-a`, severity: "warn", message: "hello", metadata: { n: 1 } });
    expect(await SystemLog.findOne({ referenceId: `${tag}-a` }).lean()).toMatchObject({ event: "TEST_EVENT", severity: "warn", message: "hello", metadata: { n: 1 } });
    const ttl = (await SystemLog.collection.indexes()).find((i) => i.expireAfterSeconds);
    expect(ttl.expireAfterSeconds).toBe(90 * 24 * 60 * 60);
  });

  it("a failed queued task is recorded with its error", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      QueueService.push("TEST_TASK", async () => { throw new Error("CRM webhook responded with HTTP 400: nope"); }, { retries: 0, referenceId: `${tag}-b` });
    } finally {
      vi.useRealTimers();
    }
    const entry = await waitFor({ referenceId: `${tag}-b` });
    expect(entry).toMatchObject({ event: "QUEUE_FAILED", severity: "error", metadata: { error: "CRM webhook responded with HTTP 400: nope" } });
  });

  it("an order event keeps the order number and status, not the customer", async () => {
    const order = { orderNumber: `${tag}-c`, status: "Confirmed", customer: { email: "buyer@example.com" }, shippingAddress: { phone: "+14155551234" } };
    await pairoEvents.dispatch("TEST_ORDER_EVENT", { order, origin: "website" });
    const entry = await waitFor({ referenceId: `${tag}-c` });
    expect(entry).toMatchObject({ event: "TEST_ORDER_EVENT", metadata: { origin: "website", status: "Confirmed" } });
    expect(JSON.stringify(entry)).not.toMatch(/buyer@example\.com|4155551234/);
  });

  it("does nothing without a database connection", async () => {
    const state = vi.spyOn(mongoose.connection, "readyState", "get").mockReturnValue(0);
    const create = vi.spyOn(SystemLog, "create");
    await recordSystemEvent({ event: "TEST_EVENT", referenceId: `${tag}-d` });
    expect(create).not.toHaveBeenCalled();
    state.mockRestore();
    create.mockRestore();
  });
});
