// Server only: did the courier collect the parcels? DHL has no pickup status to ask for, so a booked Live pickup is
// checked through its labels' tracking: a label with a physical scan was collected. When the pickup's window closes
// without a scan, the pickup is flagged for staff. Run by the scheduler (../dhlPickupScheduler.js) and when staff press
// "Refresh tracking" on an order. Test pickups are never checked: no courier comes for them.
import Order from "@/models/Order";
import DhlPickup from "@/models/DhlPickup";
import { getDhlSettings, trackDhlShipment, DhlError } from "./client";
import { readTrackingResponse } from "./payload";
import { collectionScan, pickupDeadline, pickupCheckDue, shipperToday } from "./pickup";
import { noteOnOrders } from "./pickups-server";

const DAYS_CHECKED = 7;        // after that a pickup without a scan stays flagged and is left alone
const MAX_LOOKUPS_PER_RUN = 60; // labels asked about in one run, so a busy day never floods DHL
const NO_SCAN = { collectedAt: null }; // matches a missing date too

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Remembers on its pickup that DHL has scanned this label. Returns true when that is new. A pickup for a later day is
 * left alone (the parcel may have been dropped off), and so is a cancelled one.
 */
export async function recordCollectionScan({ trackingNumber, environment, tracking, countryCode, now = new Date() }) {
  if (environment !== "production" || !trackingNumber) return false;
  const scan = collectionScan(tracking, now);
  if (!scan) return false;
  const pickup = await DhlPickup.findOneAndUpdate(
    {
      environment,
      status: { $in: ["booked", "collected"] },
      date: { $lte: shipperToday(countryCode, now) },
      shipments: { $elemMatch: { trackingNumber: String(trackingNumber), ...NO_SCAN } },
    },
    { $set: { "shipments.$.collectedAt": scan.at, "shipments.$.scan": scan.text } },
    { sort: { createdAt: -1 }, returnDocument: "after" },
  ).lean();
  if (!pickup) return false;
  const label = pickup.shipments.find((s) => s.trackingNumber === String(trackingNumber));
  if (label?.orderId) await noteOnOrders([label.orderId], `DHL collected the parcel (pickup ${pickup.confirmationNumber}): ${scan.text}.`);
  await settlePickup(pickup._id, { countryCode, now });
  return true;
}

/**
 * Brings the pickup's state in line with its labels' scans: collected once every label is scanned, or, when the window
 * has closed and `answered` (DHL answered for every label still missing), flagged for the labels without a scan.
 */
async function settlePickup(pickupId, { countryCode, now, answered = false }) {
  const pickup = await DhlPickup.findById(pickupId).lean();
  if (!pickup || pickup.status === "cancelled" || !pickup.shipments?.length) return "";
  const scanned = pickup.shipments.filter((s) => s.collectedAt);
  const missing = pickup.shipments.filter((s) => !s.collectedAt);
  // Only while the pickup is still the one just read: staff may be changing or cancelling it right now.
  const same = { _id: pickup._id, status: pickup.status, confirmationNumber: pickup.confirmationNumber, date: pickup.date, closeTime: pickup.closeTime };
  const first = scanned.length ? new Date(Math.min(...scanned.map((s) => new Date(s.collectedAt).getTime()))) : null;

  if (!missing.length) {
    const r = await DhlPickup.updateOne(same, { $set: { status: "collected", collectedAt: first }, $unset: { missedAt: 1 } });
    return r.matchedCount ? "collected" : "";
  }
  if (!answered || pickup.missedAt || now.getTime() < pickupDeadline(pickup, countryCode)) return "";

  // The courier came but some labels have no scan: the pickup is over, and those labels can be booked again.
  const set = scanned.length ? { status: "collected", collectedAt: first, missedAt: now } : { missedAt: now };
  const r = await DhlPickup.updateOne({ ...same, missedAt: null }, { $set: set });
  if (!r.modifiedCount) return "";
  await noteOnOrders(
    missing.map((s) => s.orderId).filter(Boolean),
    scanned.length
      ? `DHL scanned ${plural(scanned.length, "other label")} of pickup ${pickup.confirmationNumber} but not this one. Check that the parcel was collected.`
      : `DHL pickup ${pickup.confirmationNumber}: the window closed at ${pickup.closeTime} and DHL has not scanned the parcel. Check that it was collected.`,
  );
  return "missed";
}

/** Asks DHL about one pickup's labels that have no scan yet. Throws DhlError when DHL refuses to answer at all. */
async function checkPickup(pickup, { settings, now }) {
  const countryCode = settings.shipper?.countryCode;
  const missing = pickup.shipments.filter((s) => !s.collectedAt && s.trackingNumber);
  let answers = 0;
  let collected = 0;
  let failure = null;
  for (const s of missing) {
    let tracking = null;
    try {
      tracking = readTrackingResponse(await trackDhlShipment({ ...settings, environment: pickup.environment }, s.trackingNumber));
    } catch (e) {
      if (!(e instanceof DhlError)) throw e;
      if (e.status !== 404) { // 404: DHL knows nothing about a label until its first scan
        failure = e;
        if ([0, 401, 403, 429].includes(e.status)) break; // the next label would fail the same way
        continue;
      }
    }
    answers += 1;
    await Order.updateOne(
      { _id: s.orderId, "dhl.shipmentTrackingNumber": s.trackingNumber },
      { $set: { "dhl.lastTrackedAt": now, "dhl.lastStatus": tracking?.status || "No scans yet" } },
    );
    if (tracking && (await recordCollectionScan({ trackingNumber: s.trackingNumber, environment: pickup.environment, tracking, countryCode, now }))) collected += 1;
  }
  const answered = answers === missing.length;
  if (answered) await DhlPickup.updateOne({ _id: pickup._id }, { $set: { lastCheckedAt: now } });
  const state = await settlePickup(pickup._id, { countryCode, now, answered });
  return { collected, missed: state === "missed" ? 1 : 0, failure };
}

/**
 * One run over the Live pickups whose time has come. Returns { checked, collected, missed, error }.
 * Safe with several processes: each pickup is claimed before DHL is asked.
 */
export async function checkDhlPickups({ settings, now = new Date() } = {}) {
  const result = { checked: 0, collected: 0, missed: 0, error: "" };
  const s = settings || (await getDhlSettings());
  if (!s.enabled || !s.username || !s.password) return result;
  const countryCode = s.shipper?.countryCode;
  const today = shipperToday(countryCode, now);
  const since = shipperToday(countryCode, new Date(now.getTime() - DAYS_CHECKED * 86400000));
  const pickups = await DhlPickup.find({
    environment: "production",
    date: { $gte: since, $lte: today },
    $or: [{ status: "booked" }, { status: "collected", shipments: { $elemMatch: NO_SCAN } }],
  }).sort({ checkStartedAt: 1 }).limit(200).lean();

  let lookups = 0;
  for (const p of pickups) {
    if (!pickupCheckDue(p, countryCode, now)) continue;
    const cost = p.shipments.filter((x) => !x.collectedAt).length;
    if (lookups && lookups + cost > MAX_LOOKUPS_PER_RUN) break; // the longest waiting come first next time
    const claim = await DhlPickup.updateOne({ _id: p._id, checkStartedAt: p.checkStartedAt || null }, { $set: { checkStartedAt: now } });
    if (!claim.modifiedCount) continue;
    lookups += cost;
    const r = await checkPickup(p, { settings: s, now });
    result.checked += 1;
    result.collected += r.collected;
    result.missed += r.missed;
    if (r.failure) {
      result.error = r.failure.message;
      if ([0, 401, 403, 429].includes(r.failure.status)) break;
    }
  }
  return result;
}
