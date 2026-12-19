// Server only: DHL courier pickups. Books, changes and cancels them with DHL (./client.js) and keeps their records
// (DhlPickup) and the orders' timelines in step. Used by the order's DHL box and Orders › DHL Pickups.
import mongoose from "mongoose";
import Order from "@/models/Order";
import DhlPickup from "@/models/DhlPickup";
import { bookDhlPickup, updateDhlPickup, cancelDhlPickup, resolveCountryCode, DhlError } from "./client";
import { goodsValueToShip, isDomestic } from "./payload";
import { buildPickupRequest, buildPickupUpdate, readPickupResponse, pickupFormError, shipperToday, splitPickupTimestamp } from "./pickup";

/** A pickup request the admin can fix (bad form, nothing to collect...): its message is shown as it is. */
export class PickupError extends Error {}

const ENV_LABEL = { production: "Live", test: "Test" };
const DAYS_LISTED = 14;

function staffOf(session) {
  const id = session?.user?.id;
  return { staffId: mongoose.isValidObjectId(id) ? id : undefined, name: session?.user?.name || "" };
}

/** The pickup as the admin screens show it. */
export function pickupJSON(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    confirmationNumber: doc.confirmationNumber,
    environment: doc.environment,
    status: doc.status,
    kind: doc.kind,
    date: doc.date,
    readyTime: doc.readyTime,
    closeTime: doc.closeTime,
    location: doc.location,
    locationType: doc.locationType,
    instructions: doc.instructions || "",
    shipments: (doc.shipments || []).map((s) => ({ orderId: String(s.orderId), orderNumber: s.orderNumber || "", trackingNumber: s.trackingNumber || "", parcels: s.parcels || 0, collectedAt: s.collectedAt || null, scan: s.scan || "" })),
    readyByTime: doc.readyByTime || "",
    nextPickupDate: doc.nextPickupDate || "",
    warnings: doc.warnings || [],
    bookedBy: doc.bookedBy?.name || "",
    createdAt: doc.createdAt,
    collectedAt: doc.collectedAt || null,
    missedAt: doc.missedAt || null,
    lastCheckedAt: doc.lastCheckedAt || null,
    cancelledAt: doc.cancelledAt || null,
    cancelReason: doc.cancelReason || "",
  };
}

/** The booked pickup that collects this order's label, if any. */
export async function activePickupFor(orderId) {
  return DhlPickup.findOne({ "shipments.orderId": orderId, status: "booked" }).sort({ createdAt: -1 }).lean();
}

/** The pickup to show on the order: the booked one, or else the one that collected its current label. */
export async function pickupForOrder(order) {
  const booked = await activePickupFor(order._id);
  const trackingNumber = order.dhl?.shipmentTrackingNumber;
  if (booked || !trackingNumber) return booked;
  return DhlPickup.findOne({ status: "collected", shipments: { $elemMatch: { orderId: order._id, trackingNumber, collectedAt: { $ne: null } } } })
    .sort({ createdAt: -1 })
    .lean();
}

/** Pickups that already have these labels in hand: still booked, or the label was collected. */
async function takenLabels(orders) {
  const pickups = await DhlPickup.find({ status: { $in: ["booked", "collected"] }, "shipments.orderId": { $in: orders.map((o) => o._id) } })
    .select("status shipments")
    .lean();
  const current = new Map(orders.map((o) => [String(o._id), o.dhl?.shipmentTrackingNumber]));
  const booked = new Set();
  const collected = new Set();
  for (const p of pickups) {
    for (const s of p.shipments) {
      const id = String(s.orderId);
      if (p.status === "booked") booked.add(id);
      else if (s.collectedAt && s.trackingNumber === current.get(id)) collected.add(id);
    }
  }
  return { booked, collected };
}

/** One line of the pickup request for an order's label. */
async function shipmentInput(order, settings) {
  const code = await resolveCountryCode(order.shippingAddress?.country);
  return {
    trackingNumber: order.dhl.shipmentTrackingNumber,
    productCode: order.dhl.productCode,
    packages: order.dhl.packages || [],
    international: !!code && !isDomestic(settings.shipper.countryCode, code),
    declaredValue: goodsValueToShip(order),
    currency: order.financials?.currency || "USD",
  };
}

const shipmentRecord = (order) => ({
  orderId: order._id,
  orderNumber: order.orderNumber || "",
  trackingNumber: order.dhl.shipmentTrackingNumber,
  parcels: (order.dhl.packages || []).length || 1,
});

/** A staff-only line on each order's timeline (from the system when no staff member did it). */
export async function noteOnOrders(orderIds, message, session) {
  const orders = await Order.find({ _id: { $in: orderIds } }).select("status").lean();
  await Promise.all(orders.map((o) => Order.updateOne(
    { _id: o._id },
    { $push: { timeline: { status: o.status, message, source: session ? "Admin" : "System", adminUser: session?.user?.id, staffOnly: true, timestamp: new Date() } } },
  )));
}

/** The pickup form as stored: the settings' defaults where the admin left something out. */
function pickupForm(settings, form = {}) {
  const d = settings.pickup || {};
  const pick = (k) => (typeof form[k] === "string" && form[k].trim() ? form[k].trim() : d[k] || "");
  return {
    date: typeof form.date === "string" ? form.date.trim() : "",
    readyTime: pick("readyTime"),
    closeTime: pick("closeTime"),
    location: pick("location"),
    locationType: pick("locationType") || "business",
    instructions: typeof form.instructions === "string" ? form.instructions.trim().slice(0, 80) : d.instructions || "",
  };
}

function describe(p) {
  return `${p.date}, ${p.readyTime}–${p.closeTime} at ${p.location}`;
}

/** Labels of the current DHL environment made in the last two weeks that no pickup is booked for or has collected, newest first. */
export async function labelsAwaitingPickup(settings) {
  const since = new Date(Date.now() - DAYS_LISTED * 86400000);
  const orders = await Order.find({
    isDeleted: { $ne: true },
    status: { $nin: ["Cancelled", "Refunded"] },
    "dhl.shipmentTrackingNumber": { $nin: [null, ""] },
    "dhl.environment": settings.environment,
    "dhl.createdAt": { $gte: since },
  })
    .select("orderNumber shippingAddress.fullName shippingAddress.city shippingAddress.country dhl.shipmentTrackingNumber dhl.packages dhl.createdAt")
    .sort({ "dhl.createdAt": -1 })
    .limit(200)
    .lean();
  if (!orders.length) return [];
  const taken = await takenLabels(orders);
  return orders
    .filter((o) => !taken.booked.has(String(o._id)) && !taken.collected.has(String(o._id)))
    .map((o) => ({
      orderId: String(o._id),
      orderNumber: o.orderNumber || "",
      customer: o.shippingAddress?.fullName || "",
      destination: [o.shippingAddress?.city, o.shippingAddress?.country].filter(Boolean).join(", "),
      trackingNumber: o.dhl.shipmentTrackingNumber,
      parcels: (o.dhl.packages || []).length || 1,
      createdAt: o.dhl.createdAt,
    }));
}

/** Recent pickups (booked, collected or cancelled) of the current environment, the latest day first. */
export async function recentPickups(settings, limit = 50) {
  const docs = await DhlPickup.find({ environment: settings.environment }).sort({ date: -1, createdAt: -1 }).limit(limit).lean();
  return docs.map(pickupJSON);
}

/**
 * Books one courier pickup for these orders' labels. kind: "order" (one order's box) or "day" (several labels).
 * Throws PickupError for something the admin can fix, DhlError when DHL refuses.
 */
export async function bookPickup({ settings, orderIds, form, kind = "order", session }) {
  const ids = [...new Set((orderIds || []).map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (!ids.length) throw new PickupError("Choose at least one label for the pickup.");
  if (ids.length > 50) throw new PickupError("Book at most 50 labels in one pickup.");
  const f = pickupForm(settings, form);
  const today = shipperToday(settings.shipper.countryCode);
  const problem = pickupFormError(f, today);
  if (problem) throw new PickupError(problem);

  const orders = await Order.find({ _id: { $in: ids }, isDeleted: { $ne: true } });
  const withLabel = orders.filter((o) => o.dhl?.shipmentTrackingNumber);
  if (withLabel.length !== ids.length) throw new PickupError("Some of these orders have no DHL label any more. Reload the page and try again.");
  const otherEnv = withLabel.filter((o) => (o.dhl.environment || "test") !== settings.environment);
  if (otherEnv.length) throw new PickupError(`${otherEnv.map((o) => o.orderNumber).join(", ")}: the label was made in the other DHL environment, so DHL can't collect it with these settings.`);
  const taken = await takenLabels(withLabel);
  const numbersIn = (set) => withLabel.filter((o) => set.has(String(o._id))).map((o) => o.orderNumber).join(", ");
  if (taken.booked.size) throw new PickupError(`A pickup is already booked for ${numbersIn(taken.booked)}. Change or cancel that pickup instead.`);
  if (taken.collected.size) throw new PickupError(`DHL has already collected ${numbersIn(taken.collected)}.`);

  let request;
  try {
    request = buildPickupRequest({ settings, ...f, shipments: await Promise.all(withLabel.map((o) => shipmentInput(o, settings))) });
  } catch (e) {
    throw new PickupError(e?.message || "Check the parcels of these labels.");
  }
  const answer = readPickupResponse(await bookDhlPickup(settings, request));
  if (!answer.confirmationNumber) throw new PickupError("DHL answered without a pickup confirmation number. Check MyDHL before booking again.");

  const planned = splitPickupTimestamp(request.plannedPickupDateAndTime);
  const pickup = await DhlPickup.create({
    confirmationNumber: answer.confirmationNumber,
    environment: settings.environment,
    kind,
    date: planned.date || f.date,
    readyTime: planned.readyTime || f.readyTime,
    closeTime: f.closeTime,
    location: f.location,
    locationType: f.locationType,
    instructions: f.instructions,
    shipments: withLabel.map(shipmentRecord),
    readyByTime: answer.readyByTime,
    nextPickupDate: answer.nextPickupDate,
    warnings: answer.warnings,
    bookedBy: staffOf(session),
  });
  const count = withLabel.length;
  await noteOnOrders(
    withLabel.map((o) => o._id),
    `DHL pickup ${answer.confirmationNumber} booked (${ENV_LABEL[settings.environment]} environment): ${describe(pickup)}${count > 1 ? `, with ${count - 1} other label${count === 2 ? "" : "s"}` : ""}.`,
    session,
  );
  return pickup;
}

/** Records the pickup DHL booked together with a label (POST /shipments with pickup.isRequested). */
export async function recordLabelPickup({ settings, order, confirmationNumber, plannedTimestamp, session }) {
  const planned = splitPickupTimestamp(plannedTimestamp);
  const p = settings.pickup || {};
  return DhlPickup.create({
    confirmationNumber,
    environment: settings.environment,
    kind: "label",
    date: planned.date,
    readyTime: planned.readyTime || p.readyTime,
    closeTime: p.closeTime,
    location: p.location,
    locationType: p.locationType,
    instructions: p.instructions,
    shipments: [shipmentRecord(order)],
    bookedBy: staffOf(session),
  });
}

function sameEnvironment(settings, pickup) {
  if ((pickup.environment || "test") !== settings.environment) {
    throw new PickupError(`This pickup was booked in the ${ENV_LABEL[pickup.environment] || pickup.environment} environment. Switch Settings › Shipping › DHL Express back to it to change or cancel it.`);
  }
}

function notCollected(pickup) {
  if (pickup.shipments.some((s) => s.collectedAt)) throw new PickupError("DHL has already collected parcels of this pickup, so it can't be changed or cancelled.");
}

/** Moves a booked pickup to a new day, times or place. Throws PickupError / DhlError. */
export async function changePickup({ settings, pickupId, form, session }) {
  const pickup = await DhlPickup.findById(pickupId);
  if (!pickup || pickup.status !== "booked") throw new PickupError("This pickup isn't booked any more. Reload the page.");
  sameEnvironment(settings, pickup);
  notCollected(pickup);
  const f = pickupForm(settings, form);
  const problem = pickupFormError(f, shipperToday(settings.shipper.countryCode));
  if (problem) throw new PickupError(problem);

  const orders = await Order.find({ _id: { $in: pickup.shipments.map((s) => s.orderId) }, isDeleted: { $ne: true } });
  const withLabel = orders.filter((o) => o.dhl?.shipmentTrackingNumber);
  if (!withLabel.length) throw new PickupError("None of this pickup's labels exists any more: cancel the pickup instead.");
  let body;
  try {
    body = buildPickupUpdate(pickup.confirmationNumber, { settings, ...f, shipments: await Promise.all(withLabel.map((o) => shipmentInput(o, settings))) });
  } catch (e) {
    throw new PickupError(e?.message || "Check the parcels of these labels.");
  }
  const answer = readPickupResponse(await updateDhlPickup(settings, pickup.confirmationNumber, body));
  const planned = splitPickupTimestamp(body.plannedPickupDateAndTime);
  const before = describe(pickup);
  if (answer.confirmationNumber) pickup.confirmationNumber = answer.confirmationNumber;
  Object.assign(pickup, {
    date: planned.date || f.date,
    readyTime: planned.readyTime || f.readyTime,
    closeTime: f.closeTime,
    location: f.location,
    locationType: f.locationType,
    instructions: f.instructions,
    shipments: withLabel.map(shipmentRecord),
    readyByTime: answer.readyByTime || pickup.readyByTime,
    nextPickupDate: answer.nextPickupDate || pickup.nextPickupDate,
    warnings: answer.warnings,
    // A new window: the last one's warning and checks no longer count.
    missedAt: undefined,
    checkStartedAt: undefined,
    lastCheckedAt: undefined,
    changedAt: new Date(),
    changedBy: staffOf(session),
  });
  await pickup.save();
  await noteOnOrders(withLabel.map((o) => o._id), `DHL pickup ${pickup.confirmationNumber} changed: ${before} → ${describe(pickup)}.`, session);
  return pickup;
}

/**
 * Cancels a booked pickup with DHL. One whose window passed without a scan is closed here even if DHL no longer knows
 * it, so its labels can be booked again. Throws PickupError / DhlError.
 */
export async function cancelPickup({ settings, pickupId, reason, session }) {
  const pickup = await DhlPickup.findById(pickupId);
  if (!pickup || pickup.status !== "booked") throw new PickupError("This pickup isn't booked any more. Reload the page.");
  sameEnvironment(settings, pickup);
  notCollected(pickup);
  const why = String(reason || "").replace(/\s+/g, " ").trim().slice(0, 100) || "Not needed";
  try {
    await cancelDhlPickup(settings, pickup.confirmationNumber, { requestorName: session?.user?.name || "Store staff", reason: why });
  } catch (e) {
    if (!(pickup.missedAt && e instanceof DhlError && [400, 404, 409, 410, 422].includes(e.status))) throw e;
  }
  pickup.status = "cancelled";
  pickup.cancelledAt = new Date();
  pickup.cancelledBy = staffOf(session);
  pickup.cancelReason = why;
  await pickup.save();
  await noteOnOrders(pickup.shipments.map((s) => s.orderId), `DHL pickup ${pickup.confirmationNumber} cancelled (${why}).`, session);
  return pickup;
}

/**
 * A label is being discarded: it leaves its booked pickup. Returns { blocked: message } when it is the pickup's only
 * label (cancel the pickup first), else { warning } after taking it out of a shared pickup.
 */
export async function releaseFromPickup(orderId) {
  const pickup = await DhlPickup.findOne({ "shipments.orderId": orderId, status: "booked" });
  if (!pickup) return {};
  if (pickup.shipments.length <= 1) {
    return { blocked: `This label has DHL pickup ${pickup.confirmationNumber} booked (${describe(pickup)}). Cancel the pickup first, then discard the label.` };
  }
  pickup.shipments = pickup.shipments.filter((s) => String(s.orderId) !== String(orderId));
  await pickup.save();
  return { warning: `It was taken out of DHL pickup ${pickup.confirmationNumber}, which still collects ${pickup.shipments.length} other label${pickup.shipments.length === 1 ? "" : "s"}. Change that pickup if the parcel count matters.` };
}
