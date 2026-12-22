import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import mongoose from "mongoose";
import dotenv from "dotenv";

// Marking DHL pickups as collected from their labels' tracking, with DHL's API stubbed. The database part writes orders
// and pickups, so it only runs against a scratch database (MONGODB_URI=mongodb://127.0.0.1:27017/pairo_collected_check),
// which it drops afterwards.

dotenv.config({ path: ".env.local" });
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

import Order from "@/models/Order";
import DhlPickup from "@/models/DhlPickup";
import { collectionScan, pickupCheckDue, pickupDeadline } from "@/lib/dhl/pickup";
import { readTrackingResponse } from "@/lib/dhl/payload";
import { checkDhlPickups, recordCollectionScan } from "@/lib/dhl/pickupTracking";
import { PickupError, bookPickup, cancelPickup, changePickup, labelsAwaitingPickup, pickupForOrder, pickupJSON } from "@/lib/dhl/pickups-server";
import { pickupProgress } from "@/components/admin/orders/DhlPickupFields";

const scratch = /pairo_[a-z_]*check/.test(process.env.MONGODB_URI || "");

const event = (typeCode, description, time = "18:20:00", date = "2026-12-19") => ({ date, time, GMTOffset: "+05:00", typeCode, description, serviceArea: [{ description: "SIALKOT-PK" }] });
const tracked = (...events) => ({ shipments: [{ shipmentTrackingNumber: "1", status: "Success", events }] });
const PU = event("PU", "Shipment picked up");
const at = (t, day = "2026-12-19") => new Date(`${day}T${t}:00+05:00`); // the shipper's clock
const window_ = { date: "2026-12-19", readyTime: "17:20", closeTime: "23:00", status: "booked" };

describe("collectionScan", () => {
  const scan = (...events) => collectionScan(readTrackingResponse(tracked(...events)), at("22:00"));

  it("uses the courier's pickup scan, or else the earliest scan", () => {
    expect(scan(event("DF", "Departed facility", "21:00:00"), PU)).toEqual({ at: at("18:20"), text: "Shipment picked up, 2026-12-19 18:20, SIALKOT-PK" });
    expect(scan(event("DF", "Departed facility", "21:00:00"), event("PL", "Processed at SIALKOT", "20:00:00")).at).toEqual(at("20:00"));
  });

  it("ignores lines that don't show DHL has the parcel", () => {
    expect(scan()).toBeNull();
    for (const d of ["Shipment information received", "Label created", "Pickup scheduled", "Pick up attempted", "Shipment not ready", "Customs clearance status updated", "Courier unable to collect"]) {
      expect(scan(event("XX", d)), d).toBeNull();
    }
  });

  it("never says a parcel was collected in the future", () => {
    expect(collectionScan(readTrackingResponse(tracked(PU)), at("15:00")).at).toEqual(at("15:00"));
  });
});

describe("pickupCheckDue", () => {
  const due = (time, extra = {}, day) => pickupCheckDue({ ...window_, ...extra }, "PK", at(time, day));

  it("starts at the ready time on the shipper's clock and asks every half hour", () => {
    expect(due("17:19")).toBe(false);
    expect(due("17:20")).toBe(true);
    expect(due("18:00", { checkStartedAt: at("17:40") })).toBe(false);
    expect(due("18:10", { checkStartedAt: at("17:40") })).toBe(true);
  });

  it("asks once the window has closed, then every three hours after the warning", () => {
    expect(pickupDeadline(window_, "PK")).toBe(at("00:00", "2026-12-20").getTime());
    expect(due("00:00", { checkStartedAt: at("23:55") }, "2026-12-20")).toBe(true);
    const flagged = { missedAt: at("00:00", "2026-12-20"), checkStartedAt: at("00:00", "2026-12-20") };
    expect(due("02:00", flagged, "2026-12-20")).toBe(false);
    expect(due("03:00", flagged, "2026-12-20")).toBe(true);
  });
});

describe.skipIf(!scratch)("checking pickups (scratch database only)", () => {
  const settings = {
    enabled: true, environment: "production", username: "user", password: "pass", accountNumber: "123456789",
    shipper: { companyName: "Pairo", fullName: "Desk", email: "ship@example.com", addressLine1: "1 Road", cityName: "Sialkot", postalCode: "51310", countryCode: "PK" },
    pickup: { readyTime: "10:00", closeTime: "18:00", location: "Reception", locationType: "business", instructions: "" },
  };
  const session = { user: { id: String(new mongoose.Types.ObjectId()), name: "Test Admin", isStaff: true } };
  let calls = [];
  // answers: { trackingNumber: tracking response | HTTP error status }; unknown numbers answer 404 as DHL does.
  const stub = (answers = {}, other = 200) => vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push(`${init.method} ${url}`);
    const number = String(url).match(/shipments\/([^/]+)\/tracking/)?.[1];
    const a = number ? answers[number] ?? 404 : other;
    const reply = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    return typeof a === "number" ? reply(a === 200 ? { dispatchConfirmationNumbers: ["NEW1"] } : { detail: "No" }, a) : reply(a, 200);
  }));

  async function setup(numbers, extra = {}) {
    const orders = numbers.map((n) => ({
      _id: new mongoose.Types.ObjectId(), orderNumber: `C-${n}`, status: "Processing", isDeleted: false, items: [{ quantity: 1, priceAtPurchase: 100 }], financials: { currency: "USD" },
      shippingAddress: { fullName: "A", city: "London", country: "GB" },
      dhl: { shipmentTrackingNumber: n, environment: "production", productCode: "P", packages: [{ weight: 2, length: 40, width: 30, height: 10 }], createdAt: new Date() }, timeline: [],
    }));
    await Order.collection.insertMany(orders);
    const pickup = await DhlPickup.create({
      confirmationNumber: `P-${numbers[0]}`, environment: "production", ...window_, location: "Reception",
      shipments: orders.map((o) => ({ orderId: o._id, orderNumber: o.orderNumber, trackingNumber: o.dhl.shipmentTrackingNumber, parcels: 1 })), ...extra,
    });
    return { orders, pickup, read: () => DhlPickup.findById(pickup._id).lean(), notes: async (i) => (await Order.findById(orders[i]._id).lean()).timeline };
  }
  const check = (time, day) => checkDhlPickups({ settings, now: at(time, day) });

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
  });
  beforeEach(async () => {
    calls = [];
    await Promise.all([Order.deleteMany({}), DhlPickup.deleteMany({})]);
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => mongoose.connection.db.dropDatabase());

  it("marks a pickup collected after the first scan, once, with a staff-only note", async () => {
    const t = await setup(["11"]);
    stub({ 11: tracked() });
    expect(await check("17:30")).toMatchObject({ checked: 1, collected: 0, missed: 0 });
    expect(calls[0]).toMatch(/mydhlapi\/shipments\/11\/tracking/); // the Live system
    expect((await t.read()).status).toBe("booked");
    stub({ 11: tracked(PU) });
    expect(await check("17:40")).toMatchObject({ checked: 0 }); // asked ten minutes ago
    expect(await check("18:30")).toMatchObject({ checked: 1, collected: 1 });
    const p = await t.read();
    expect(p).toMatchObject({ status: "collected", collectedAt: at("18:20") });
    expect(pickupProgress(pickupJSON(p))).toMatchObject({ collected: true, locked: true, warning: "" });
    expect(await check("22:00")).toMatchObject({ checked: 0 });
    const notes = await t.notes(0);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ source: "System", staffOnly: true });
    expect(notes[0].message).toMatch(/DHL collected the parcel \(pickup P-11\): Shipment picked up/);
  });

  it("keeps a collected label out of the waiting list and out of new pickups, and locks its pickup", async () => {
    const t = await setup(["12"]);
    stub({ 12: tracked(PU) });
    await check("18:30");
    expect(await labelsAwaitingPickup(settings)).toEqual([]);
    await expect(bookPickup({ settings, orderIds: [t.orders[0]._id], form: { date: "2099-01-01" }, session })).rejects.toThrow(/already collected C-12/);
    await expect(cancelPickup({ settings, pickupId: t.pickup._id, session })).rejects.toBeInstanceOf(PickupError);
    expect(String((await pickupForOrder(t.orders[0]))._id)).toBe(String(t.pickup._id));
    // A new label on the same order is a new parcel: the old pickup says nothing about it.
    expect(await pickupForOrder({ ...t.orders[0], dhl: { shipmentTrackingNumber: "99" } })).toBeNull();
  });

  it("warns once when the window closes without a scan, and clears it when a late scan arrives", async () => {
    const t = await setup(["13"]);
    stub(); // 404: DHL has no scans
    expect(await check("23:30")).toMatchObject({ checked: 1, missed: 0 });
    expect(await check("00:05", "2026-12-20")).toMatchObject({ checked: 1, missed: 1 });
    expect(await check("04:00", "2026-12-20")).toMatchObject({ checked: 1, missed: 0 });
    const p = await t.read();
    expect(p).toMatchObject({ status: "booked", missedAt: at("00:05", "2026-12-20") });
    expect(pickupProgress(pickupJSON(p)).warning).toMatch(/window closed at 23:00/);
    expect(await t.notes(0)).toHaveLength(1);
    stub({ 13: tracked(PU) });
    expect(await check("08:00", "2026-12-20")).toMatchObject({ collected: 1 });
    const after = await t.read();
    expect(after.status).toBe("collected");
    expect(after.missedAt).toBeUndefined();
  });

  it("never warns or collects on a DHL error, and stops asking when the login is refused", async () => {
    const t = await setup(["14"]);
    await setup(["15"]);
    stub({ 14: 500, 15: 500 });
    expect(await check("00:05", "2026-12-20")).toMatchObject({ checked: 2, collected: 0, missed: 0 });
    stub({ 14: 401, 15: 401 });
    calls = [];
    const r = await check("01:00", "2026-12-20");
    expect(r).toMatchObject({ checked: 1, missed: 0 });
    expect(r.error).toBeTruthy();
    expect(calls).toHaveLength(1);
    const p = await t.read();
    expect(p.status).toBe("booked");
    expect(p.missedAt).toBeUndefined();
    expect(p.lastCheckedAt).toBeUndefined();
  });

  it("handles a shared pickup label by label, and frees the ones left behind", async () => {
    const t = await setup(["16", "17"]);
    stub({ 16: tracked(PU) });
    await check("19:00");
    expect((await t.read()).status).toBe("booked"); // the courier may still be scanning
    expect(await labelsAwaitingPickup(settings)).toEqual([]);
    expect(await check("00:05", "2026-12-20")).toMatchObject({ missed: 1 });
    const p = await t.read();
    expect(p.status).toBe("collected");
    expect(pickupProgress(pickupJSON(p)).warning).toMatch(/No DHL scan yet for #C-17/);
    expect((await labelsAwaitingPickup(settings)).map((l) => l.orderNumber)).toEqual(["C-17"]);
    expect(await pickupForOrder(t.orders[1])).toBeNull();
    expect((await t.notes(1))[0].message).toMatch(/but not this one/);
    stub({ 17: tracked(PU) });
    await check("04:00", "2026-12-20");
    expect((await t.read()).missedAt).toBeUndefined();
    expect(await labelsAwaitingPickup(settings)).toEqual([]);
  });

  it("leaves test, cancelled, future and old pickups alone", async () => {
    await setup(["20"], { environment: "test" });
    await setup(["21"], { status: "cancelled" });
    await setup(["22"], { date: "2026-12-21" });
    await setup(["23"], { date: "2026-12-01" });
    stub({ 20: tracked(PU), 21: tracked(PU), 22: tracked(PU), 23: tracked(PU) });
    expect(await check("20:00")).toMatchObject({ checked: 0 });
    expect(calls).toEqual([]);
    expect(await checkDhlPickups({ settings: { ...settings, enabled: false }, now: at("20:00") })).toMatchObject({ checked: 0 });
    const tracking = readTrackingResponse(tracked(PU));
    for (const [n, environment] of [["20", "test"], ["21", "production"], ["22", "production"]]) {
      expect(await recordCollectionScan({ trackingNumber: n, environment, tracking, countryCode: "PK", now: at("20:00") })).toBe(false);
    }
  });

  it("changing a flagged pickup clears the warning; cancelling one DHL no longer knows frees the label", async () => {
    const t = await setup(["30"]);
    stub();
    await check("00:05", "2026-12-20");
    await changePickup({ settings, pickupId: t.pickup._id, form: { date: "2099-01-01" }, session });
    const moved = await t.read();
    expect(moved.date).toBe("2099-01-01");
    expect(moved.missedAt).toBeUndefined();
    expect(moved.checkStartedAt).toBeUndefined();

    const u = await setup(["31"]);
    stub({}, 404);
    await expect(cancelPickup({ settings, pickupId: u.pickup._id, session })).rejects.toThrow(); // not flagged: DHL's answer counts
    await check("00:05", "2026-12-20");
    expect((await cancelPickup({ settings, pickupId: u.pickup._id, session })).status).toBe("cancelled");
    expect((await labelsAwaitingPickup(settings)).map((l) => l.orderNumber)).toEqual(["C-31"]);
  });
});
