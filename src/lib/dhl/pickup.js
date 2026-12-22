// DHL Express courier pickups (MyDHL API /pickups): request shapes and readers. Pure, so the order's DHL box, the DHL
// pickups screen and the tests share one set of rules. Server calls are in ./client.js, records in ./pickups-server.js.

import { normalizePackages, shipperDetails, withPlannedTime } from "./payload";

const pad = (n) => String(n).padStart(2, "0");
const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// The shipper's UTC offset in minutes, as in payload.js (Pakistan by default).
const UTC_OFFSETS = { PK: 300, AE: 240, SA: 180, IN: 330, BD: 360, GB: 0, US: -300, CA: -300, AU: 600, TR: 180, CN: 480 };

/** Where the courier collects: DHL's location types. */
export const PICKUP_LOCATION_TYPES = [
  { code: "business", label: "Business" },
  { code: "residence", label: "Residence" },
];

/** The pickup settings with their defaults (Settings › Shipping › DHL Express › Courier pickup). */
export function pickupDefaults(raw = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    readyTime: isTime(r.readyTime) ? r.readyTime : "10:00",
    closeTime: isTime(r.closeTime) ? r.closeTime : "18:00",
    location: clip(r.location, 80) || "Reception",
    locationType: PICKUP_LOCATION_TYPES.some((t) => t.code === r.locationType) ? r.locationType : "business",
    instructions: clip(r.instructions, 80),
  };
}

function isTime(v) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v ?? ""));
}

/** Why a pickup's details can't be used, as one sentence for the admin; "" when they're fine. */
export function pickupFormError({ date, readyTime, closeTime, location } = {}, today = "") {
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return "Choose the pickup date.";
  if (date && today && date < today) return "The pickup date can't be in the past.";
  if (!isTime(readyTime)) return "Enter the time the parcels are ready, e.g. 10:00.";
  if (!isTime(closeTime)) return "Enter the time you close, e.g. 18:00.";
  if (closeTime <= readyTime) return "The closing time must be after the ready time.";
  if (!clip(location, 80)) return "Say where the courier collects, e.g. Reception.";
  return "";
}

/** Today's date where the parcels leave from ("YYYY-MM-DD"). */
export function shipperToday(shipperCountryCode = "PK", now = new Date()) {
  const offset = UTC_OFFSETS[String(shipperCountryCode || "").toUpperCase()] ?? 0;
  const local = new Date(now.getTime() + offset * 60000);
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
}

/** The moment (ms) of a day and time on the shipper's clock. */
function shipperMoment(date, time, shipperCountryCode) {
  const offset = UTC_OFFSETS[String(shipperCountryCode || "").toUpperCase()] ?? 0;
  return Date.parse(`${date}T${time}:00Z`) - offset * 60000;
}

const MINUTE = 60000;
const SCAN_GRACE = 60 * MINUTE; // couriers' scans can reach DHL's tracking a while after the collection

/** When (ms) a pickup without any scan counts as missed: an hour after its window closes. */
export function pickupDeadline(pickup, shipperCountryCode = "PK") {
  const close = isTime(pickup.closeTime) ? pickup.closeTime : "18:00";
  const ready = isTime(pickup.readyTime) ? pickup.readyTime : "00:00";
  return shipperMoment(pickup.date, close > ready ? close : ready, shipperCountryCode) + SCAN_GRACE;
}

/**
 * Is it time to ask DHL about this pickup? From its ready time, every half hour; once it is flagged (or only some of
 * its labels are still without a scan) every three hours.
 */
export function pickupCheckDue(pickup, shipperCountryCode = "PK", now = new Date()) {
  const t = now.getTime();
  if (t < shipperMoment(pickup.date, isTime(pickup.readyTime) ? pickup.readyTime : "00:00", shipperCountryCode)) return false;
  const last = pickup.checkStartedAt ? new Date(pickup.checkStartedAt).getTime() : 0;
  const settled = !!pickup.missedAt || pickup.status === "collected";
  const deadline = pickupDeadline(pickup, shipperCountryCode);
  if (!settled && t >= deadline && last < deadline) return true;
  return t - last >= (settled ? 180 : 30) * MINUTE;
}

// Tracking lines that say nothing about DHL holding the parcel: label data, a planned or failed collection, and customs
// paperwork (which can start before the parcel moves).
const NOT_A_COLLECTION = /information received|\blabel\b|electronic|clearance|customs|pick-?\s?up (is |was |has been )?(request|schedul|arrang|book|attempt|fail|cancel|not\b)|\bnot (yet |been )?(ready|picked|collected|received|available)|unable to|attempted/i;

/** The scan that shows DHL has the parcel: the courier's "picked up" scan, or else its earliest scan. { at, text } or null. */
export function collectionScan(tracking, now = new Date()) {
  const scans = (tracking?.events || [])
    .filter((e) => e.timestamp > 0 && !NOT_A_COLLECTION.test(e.description || ""))
    .sort((a, b) => a.timestamp - b.timestamp);
  const scan = scans.find((e) => e.code === "PU") || scans[0];
  if (!scan) return null;
  return {
    at: new Date(Math.min(scan.timestamp, now.getTime())),
    text: [scan.description || "Scanned by DHL", scan.at.slice(0, 16), scan.location].filter(Boolean).join(", "),
  };
}

/**
 * The pickup's planned time as DHL wants it ("2026-12-18T10:00:00 GMT+05:00"): the ready time on that day, or, today
 * after the ready time has passed, a quarter of an hour from now (DHL refuses a time in the past).
 */
export function pickupTimestamp(date, readyTime, shipperCountryCode = "PK", now = new Date()) {
  const offset = UTC_OFFSETS[String(shipperCountryCode || "").toUpperCase()] ?? 0;
  const sign = offset < 0 ? "-" : "+";
  const gmt = `GMT${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const soon = new Date(now.getTime() + offset * 60000 + 15 * 60000); // the shipper's wall clock, read with getUTC*
  const today = `${soon.getUTCFullYear()}-${pad(soon.getUTCMonth() + 1)}-${pad(soon.getUTCDate())}`;
  const soonTime = `${pad(soon.getUTCHours())}:${pad(soon.getUTCMinutes())}`;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) && date > today ? date : today;
  const time = isTime(readyTime) ? readyTime : "10:00";
  return `${day}T${day === today && time < soonTime ? soonTime : time}:00 ${gmt}`;
}

/** The courier note as DHL's specialInstructions (none when empty). */
function instructionsOf(text) {
  const value = clip(text, 80);
  return value ? [{ value, typeCode: "TBD" }] : [];
}

/**
 * The `pickup` part of a POST /shipments body that books the courier together with the label.
 * form: { closeTime, location, instructions } (the settings' pickup defaults).
 */
export function shipmentPickup(form = {}) {
  const p = pickupDefaults(form);
  const instructions = instructionsOf(p.instructions);
  return {
    isRequested: true,
    closeTime: p.closeTime,
    location: p.location,
    ...(instructions.length ? { specialInstructions: instructions } : {}),
  };
}

/**
 * A POST /shipments body (buildShipmentRequest) that also books the courier: its pickup part, and its planned time
 * moved to the ready time on the same day (or soon, today after the ready time).
 */
export function withShipmentPickup(request, form = {}, shipperCountryCode = "PK", now = new Date()) {
  const p = pickupDefaults(form);
  const day = String(request?.plannedShippingDateAndTime || "").slice(0, 10);
  const next = withPlannedTime(request, pickupTimestamp(day, p.readyTime, shipperCountryCode, now));
  return { ...next, pickup: shipmentPickup(p) };
}

/**
 * One label's line in a pickup request. shipment: { trackingNumber, productCode, packages: [{ weight, length, width,
 * height }], international (customs declarable), declaredValue, currency }.
 */
export function pickupShipmentDetails(shipment, accountNumber) {
  const parcels = normalizePackages(shipment?.packages);
  const international = shipment?.international === true;
  const value = Math.round((Number(shipment?.declaredValue) || 0) * 100) / 100;
  return {
    productCode: clip(shipment?.productCode || (international ? "P" : "N"), 1).toUpperCase(),
    accounts: [{ typeCode: "shipper", number: String(accountNumber || "").trim() }],
    isCustomsDeclarable: international,
    ...(international && value > 0 ? { declaredValue: value, declaredValueCurrency: String(shipment?.currency || "USD").toUpperCase() } : {}),
    unitOfMeasurement: "metric",
    ...(shipment?.trackingNumber ? { shipmentTrackingNumber: String(shipment.trackingNumber) } : {}),
    packages: parcels.map((p) => ({ weight: p.weight, dimensions: { length: p.length, width: p.width, height: p.height } })),
  };
}

/**
 * The POST /pickups body: one courier visit for one or more labels.
 * opts: { settings, date ("YYYY-MM-DD"), readyTime, closeTime, location, locationType, instructions, shipments, remark, now }
 */
export function buildPickupRequest({ settings, date, readyTime, closeTime, location, locationType, instructions, shipments, remark, now = new Date() }) {
  const list = Array.isArray(shipments) ? shipments : [];
  if (list.length === 0) throw new Error("Choose at least one label for the pickup.");
  const shipperCountry = String(settings?.shipper?.countryCode || "PK").toUpperCase();
  const account = String(settings?.accountNumber || "").trim();
  const p = pickupDefaults({ readyTime, closeTime, location, locationType, instructions });
  // The pickup needs only the address and contact: tax numbers belong to the shipments.
  const { registrationNumbers: _taxNumbers, ...shipper } = shipperDetails(settings?.shipper);
  const instructionsList = instructionsOf(p.instructions);
  const note = clip(remark, 175);
  return {
    plannedPickupDateAndTime: pickupTimestamp(date, p.readyTime, shipperCountry, now),
    closeTime: p.closeTime,
    location: p.location,
    locationType: p.locationType,
    accounts: [{ typeCode: "shipper", number: account }],
    ...(instructionsList.length ? { specialInstructions: instructionsList } : {}),
    ...(note ? { remark: note } : {}),
    customerDetails: { shipperDetails: shipper },
    shipmentDetails: list.map((s) => pickupShipmentDetails(s, account)),
  };
}

/** The PATCH /pickups/{number} body: the new details of a booked pickup. */
export function buildPickupUpdate(confirmationNumber, opts) {
  return {
    dispatchConfirmationNumber: String(confirmationNumber || ""),
    originalShipperAccountNumber: String(opts?.settings?.accountNumber || "").trim(),
    ...buildPickupRequest(opts),
  };
}

/** A POST/PATCH /pickups answer: { confirmationNumber, readyByTime, nextPickupDate, warnings }. */
export function readPickupResponse(resp) {
  const numbers = Array.isArray(resp?.dispatchConfirmationNumbers) ? resp.dispatchConfirmationNumbers : [];
  const confirmationNumber = String(resp?.dispatchConfirmationNumber || numbers[0] || "");
  return {
    confirmationNumber,
    readyByTime: resp?.readyByTime ? String(resp.readyByTime) : "",
    nextPickupDate: resp?.nextPickupDate ? String(resp.nextPickupDate) : "",
    warnings: (Array.isArray(resp?.warnings) ? resp.warnings : []).map((w) => String(w?.message || w || "")).filter(Boolean),
  };
}

/** The date ("YYYY-MM-DD") and ready time ("HH:mm") of a planned pickup timestamp. */
export function splitPickupTimestamp(timestamp) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(timestamp || ""));
  return m ? { date: m[1], readyTime: m[2] } : { date: "", readyTime: "" };
}
