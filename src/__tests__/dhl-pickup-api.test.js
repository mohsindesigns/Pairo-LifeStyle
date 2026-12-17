import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

// DHL courier pickups against the database, with DHL's API stubbed: booking one pickup for several labels, refusing a
// label already in a pickup, the waiting list, change, cancel, and discarding a label from a shared pickup. Writes
// orders, so it only runs against a scratch database (MONGODB_URI=mongodb://127.0.0.1:27017/pairo_pickup_check),
// which it drops afterwards.

dotenv.config({ path: ".env.local" });
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

import Order from "@/models/Order";
import DhlPickup from "@/models/DhlPickup";
import {
  PickupError,
  bookPickup,
  changePickup,
  cancelPickup,
  labelsAwaitingPickup,
  releaseFromPickup,
  activePickupFor,
} from "@/lib/dhl/pickups-server";
import { shipperToday } from "@/lib/dhl/pickup";

const uri = process.env.MONGODB_URI || "";
const scratch = /pairo_[a-z_]*check/.test(uri);

const settings = {
  enabled: true,
  environment: "test",
  username: "user",
  password: "pass",
  accountNumber: "123456789",
  shipper: { companyName: "Pairo", fullName: "Desk", email: "ship@example.com", addressLine1: "1 Road", cityName: "Sialkot", postalCode: "51310", countryCode: "PK" },
  pickup: { readyTime: "10:00", closeTime: "18:00", location: "Reception", locationType: "business", instructions: "" },
};
const session = { user: { id: String(new mongoose.Types.ObjectId()), name: "Test Admin", isStaff: true } };

const calls = [];
function stubDhl(answer = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null });
    const body = init.method === "DELETE" ? "" : JSON.stringify(answer);
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}

async function labelOrder(n, environment = "test") {
  const _id = new mongoose.Types.ObjectId();
  await Order.collection.insertOne({
    _id,
    orderNumber: `PICK-${n}`,
    status: "Processing",
    isDeleted: false,
    items: [{ quantity: 1, priceAtPurchase: 100 }],
    financials: { currency: "USD" },
    shippingAddress: { fullName: `Customer ${n}`, city: "London", country: "GB" },
    dhl: { shipmentTrackingNumber: `99000000${n}`, environment, productCode: "P", packages: [{ weight: 2, length: 40, width: 30, height: 10 }], createdAt: new Date() },
    timeline: [],
  });
  return String(_id);
}

const tomorrow = () => {
  const d = new Date(`${shipperToday("PK")}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe.skipIf(!scratch)("DHL pickups (scratch database only)", () => {
  let a, b, c, live;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(uri);
    a = await labelOrder(1);
    b = await labelOrder(2);
    c = await labelOrder(3);
    live = await labelOrder(4, "production");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });
  afterAll(async () => {
    await mongoose.connection.db.dropDatabase();
  });

  it("lists the labels of the current environment waiting for a pickup", async () => {
    const labels = await labelsAwaitingPickup(settings);
    expect(labels.map((l) => l.orderNumber).sort()).toEqual(["PICK-1", "PICK-2", "PICK-3"]);
  });

  it("books one pickup for several labels and notes it on each order", async () => {
    stubDhl({ dispatchConfirmationNumbers: ["PRG1"], readyByTime: "10:00", nextPickupDate: tomorrow() });
    const pickup = await bookPickup({ settings, orderIds: [a, b], form: { date: tomorrow() }, kind: "day", session });
    expect(pickup.confirmationNumber).toBe("PRG1");
    expect(pickup.kind).toBe("day");
    expect(pickup.shipments).toHaveLength(2);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toMatch(/\/mydhlapi\/test\/pickups$/);
    expect(calls[0].body.plannedPickupDateAndTime).toBe(`${tomorrow()}T10:00:00 GMT+05:00`);
    expect(calls[0].body.shipmentDetails.map((s) => s.shipmentTrackingNumber).sort()).toEqual(["990000001", "990000002"]);
    expect(calls[0].body.shipmentDetails[0]).toMatchObject({ isCustomsDeclarable: true, declaredValue: 100 });
    const order = await Order.findById(a).lean();
    expect(order.timeline.at(-1).message).toMatch(/DHL pickup PRG1 booked/);
    expect((await labelsAwaitingPickup(settings)).map((l) => l.orderNumber)).toEqual(["PICK-3"]);
  });

  it("refuses a label already in a pickup, one from the other environment, and a past date", async () => {
    stubDhl({ dispatchConfirmationNumbers: ["X"] });
    await expect(bookPickup({ settings, orderIds: [a, c], form: { date: tomorrow() }, session })).rejects.toThrow(/already booked for PICK-1/);
    await expect(bookPickup({ settings, orderIds: [live], form: { date: tomorrow() }, session })).rejects.toThrow(/other DHL environment/);
    await expect(bookPickup({ settings, orderIds: [c], form: { date: "2020-01-01" }, session })).rejects.toBeInstanceOf(PickupError);
    expect(calls).toHaveLength(0);
  });

  it("changes a booked pickup", async () => {
    stubDhl({ readyByTime: "12:00" });
    const booked = await activePickupFor(a);
    const changed = await changePickup({ settings, pickupId: booked._id, form: { date: tomorrow(), readyTime: "12:00", closeTime: "17:00", location: "Gate 2" }, session });
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].url).toMatch(/\/pickups\/PRG1$/);
    expect(calls[0].body).toMatchObject({ dispatchConfirmationNumber: "PRG1", originalShipperAccountNumber: "123456789", location: "Gate 2" });
    expect(changed).toMatchObject({ readyTime: "12:00", closeTime: "17:00", location: "Gate 2", readyByTime: "12:00" });
  });

  it("takes a discarded label out of a shared pickup, and blocks discarding a pickup's only label", async () => {
    expect((await releaseFromPickup(b)).warning).toMatch(/still collects 1 other label/);
    expect((await activePickupFor(a)).shipments).toHaveLength(1);
    expect((await releaseFromPickup(a)).blocked).toMatch(/Cancel the pickup first/);
    expect(await releaseFromPickup(c)).toEqual({});
  });

  it("cancels a pickup with DHL and frees its labels", async () => {
    stubDhl();
    const booked = await activePickupFor(a);
    const cancelled = await cancelPickup({ settings, pickupId: booked._id, reason: "", session });
    expect(calls[0].method).toBe("DELETE");
    expect(calls[0].url).toMatch(/\/pickups\/PRG1\?requestorName=Test\+Admin&reason=Not\+needed$/);
    expect(cancelled.status).toBe("cancelled");
    expect(await activePickupFor(a)).toBeNull();
    await expect(cancelPickup({ settings, pickupId: booked._id, session })).rejects.toThrow(/isn't booked any more/);
    expect(await DhlPickup.countDocuments({ status: "booked" })).toBe(0);
  });
});
