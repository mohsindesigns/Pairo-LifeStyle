import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import Order from "@/models/Order";
import ShipmentDocument from "@/models/ShipmentDocument";
import { orderLookupQuery } from "@/lib/orderLookup";
import pairoEvents from "@/lib/events";
import { carrierTrackingUrl, dateInputToDate } from "@/lib/orderTracking";
import { getDhlSettings, createDhlShipment, getDhlRates, getProductCustoms, resolveCountryCode, DhlError } from "@/lib/dhl/client";
import {
  buildShipmentRequest,
  customsPreview,
  readShipmentResponse,
  shipmentProblems,
  normalizePackages,
  isDomestic,
  DHL_PRODUCTS,
} from "@/lib/dhl/payload";
import { withShipmentPickup, shipperToday } from "@/lib/dhl/pickup";
import {
  PickupError,
  pickupJSON,
  activePickupFor,
  bookPickup,
  changePickup,
  cancelPickup,
  recordLabelPickup,
  releaseFromPickup,
} from "@/lib/dhl/pickups-server";

export const dynamic = "force-dynamic";

// A creation claim older than this was left behind (the DHL call itself gives up after 60 s), so it never blocks for good.
const CLAIM_TTL_MS = 120000;

const json = (body, status = 200) => NextResponse.json(body, { status });
const bad = (error) => json({ error }, 400);
const unauthorized = () => json({ error: "Unauthorized" }, 401);
const forbidden = () => json({ error: "Forbidden" }, 403);
const orderNotFound = () => json({ error: "Order not found" }, 404);
const text = (v) => (typeof v === "string" ? v.trim() : "");

async function staffSession() {
  const session = await getServerSession(authOptions);
  return session?.user?.isStaff ? session : null;
}

/** The order as GET /api/admin/orders/[id] returns it, for the Edit order screen to show. */
async function adminOrder(id) {
  return orderLookupQuery(id).populate("affiliateId", "name email affiliateId referralCode");
}

/** The order's DHL shipment as JSON, or null when none has been created. */
function shipmentOf(order) {
  return order?.dhl?.shipmentTrackingNumber ? order.toJSON().dhl : null;
}

/** Today in Pakistan (where the parcels leave from), as a date input value. */
function todayInKarachi() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** What the goods still to ship are worth: each line's paid unit price × the units not refunded. */
function goodsValueToShip(order) {
  const total = (order?.items || []).reduce((sum, it) => {
    const units = Math.max(0, (Number(it.quantity) || 0) - (Number(it.refundedQuantity) || 0));
    return sum + Math.max(0, Number(it.priceAtPurchase) || 0) * units;
  }, 0);
  return Math.round(total * 100) / 100;
}

/** DHL's estimated delivery ("2026-12-14", or a date and time) as a Date; a bare date is kept at noon UTC. */
function estimateToDate(value) {
  const s = String(value || "").trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dateInputToDate(s) || undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * The DHL Express box of the Edit order screen: whether DHL is set up, what stops a shipment for this order, the
 * form's defaults and the shipment already created (if any).
 */
export async function GET(req, { params }) {
  try {
    await dbConnect();
    const session = await staffSession();
    if (!session) return unauthorized();
    if (!can(session.user, "orders.view")) return forbidden();

    const { id } = await params;
    const order = await orderLookupQuery(id);
    if (!order) return orderNotFound();

    const settings = await getDhlSettings();
    const code = await resolveCountryCode(order.shippingAddress?.country);
    const domestic = isDomestic(settings.shipper.countryCode, code);
    // The HS code, description and country each line goes out with (a domestic shipment has no customs invoice).
    const customs = domestic
      ? []
      : customsPreview(order, { hsCode: settings.hsCode, manufacturerCountry: settings.manufacturerCountry }, await getProductCustoms(order));
    return json({
      success: true,
      enabled: settings.enabled,
      environment: settings.environment,
      problems: shipmentProblems(settings, order, code),
      receiverCountryCode: code,
      domestic,
      defaults: {
        packages: [settings.defaultPackage],
        plannedDate: todayInKarachi(),
        declaredValue: goodsValueToShip(order),
        currency: order.financials?.currency || "USD",
        productCode: domestic ? settings.productCodeDomestic : settings.productCodeInternational,
      },
      products: DHL_PRODUCTS,
      customs,
      shipment: shipmentOf(order),
      // The courier pickup collecting this order's label, and the settings' defaults for booking one.
      pickup: pickupJSON(await activePickupFor(order._id)),
      pickupDefaults: settings.pickup,
      today: shipperToday(settings.shipper.countryCode),
    });
  } catch (error) {
    console.error("[DHL Shipment Load Error]", error);
    return json({ error: "The DHL details could not be loaded. Please try again." }, 500);
  }
}

/**
 * { action: "rates", packages, plannedDate }: DHL's prices and delivery dates for these parcels to the order's address.
 * { action: "create", packages, plannedDate, declaredValue, productCode }: books the shipment with DHL, stores its label
 *   (and commercial invoice) and records it on the order. A Live shipment also becomes the order's tracking; a Test one
 *   never does (a sandbox label is not a real parcel).
 */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const session = await staffSession();
    if (!session) return unauthorized();

    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return bad("Invalid request.");

    if (body.action === "rates") {
      if (!can(session.user, "orders.view")) return forbidden();
      return await quoteRates(id, body);
    }
    if (body.action === "create") {
      if (!can(session.user, "orders.update")) return forbidden();
      return await createShipment(id, body, session);
    }
    if (["pickup-book", "pickup-change", "pickup-cancel"].includes(body.action)) {
      if (!can(session.user, "orders.update")) return forbidden();
      return await pickupAction(id, body, session);
    }
    return bad("Unknown action.");
  } catch (error) {
    console.error("[DHL Shipment POST Error]", error);
    return json({ error: "The DHL request could not be completed. Please try again." }, 500);
  }
}

/**
 * { action: "pickup-book", date, readyTime, closeTime, location, locationType, instructions }: books a courier for
 *   this order's label. "pickup-change" (same fields) moves its booked pickup; "pickup-cancel" ({ reason }) cancels it
 *   (a day pickup shared with other labels is cancelled for all of them).
 */
async function pickupAction(id, body, session) {
  const order = await orderLookupQuery(id);
  if (!order || order.isDeleted) return orderNotFound();
  const settings = await getDhlSettings();
  if (!settings.enabled) return bad("Turn on DHL Express in Settings › Shipping › DHL Express first.");
  try {
    if (body.action === "pickup-book") {
      if (!order.dhl?.shipmentTrackingNumber) return bad("Create the DHL label first.");
      await bookPickup({ settings, orderIds: [order._id], form: body, kind: "order", session });
    } else {
      const current = await activePickupFor(order._id);
      if (!current) return bad("This order has no booked DHL pickup. Reload the page.");
      if (body.action === "pickup-change") await changePickup({ settings, pickupId: current._id, form: body, session });
      else await cancelPickup({ settings, pickupId: current._id, reason: text(body.reason), session });
    }
  } catch (e) {
    if (e instanceof PickupError) return bad(e.message);
    if (e instanceof DhlError) return json({ error: e.message }, 502);
    throw e;
  }
  return json({ success: true, pickup: pickupJSON(await activePickupFor(order._id)), order: await adminOrder(id) });
}

async function quoteRates(id, body) {
  const order = await orderLookupQuery(id).select("shippingAddress").lean();
  if (!order) return orderNotFound();
  const address = order.shippingAddress || {};
  const code = await resolveCountryCode(address.country);
  if (!code) return bad(`The order's country "${address.country || ""}" isn't a country DHL recognises. Edit the shipping address first.`);

  let packages;
  try {
    packages = normalizePackages(body.packages);
  } catch (e) {
    return bad(e.message);
  }

  const settings = await getDhlSettings();
  try {
    const rates = await getDhlRates(settings, {
      receiver: { countryCode: code, cityName: address.city, postalCode: address.zip },
      packages,
      plannedDate: text(body.plannedDate),
    });
    return json({ success: true, rates });
  } catch (e) {
    if (e instanceof DhlError) return json({ error: e.message }, 502);
    throw e;
  }
}

async function createShipment(id, body, session) {
  const order = await orderLookupQuery(id);
  if (!order || order.isDeleted) return orderNotFound();
  if (["Cancelled", "Refunded"].includes(order.status)) return bad("This order is cancelled or refunded, so no DHL shipment can be created.");

  const settings = await getDhlSettings();
  if (!settings.enabled) return bad("Turn on DHL Express in Settings › Shipping › DHL Express first.");
  const code = await resolveCountryCode(order.shippingAddress?.country);
  const problems = shipmentProblems(settings, order, code);
  if (problems.length) return bad(problems.join(" "));
  if (order.dhl?.shipmentTrackingNumber) return bad("Discard the current DHL shipment first.");

  const plannedDate = text(body.plannedDate);
  // The declared value only goes on the customs paperwork, which a domestic shipment doesn't have.
  let declaredValue;
  const declaredRaw = body.declaredValue;
  if (!isDomestic(settings.shipper.countryCode, code) && declaredRaw !== undefined && declaredRaw !== null && declaredRaw !== "") {
    declaredValue = Number(declaredRaw);
    if (!Number.isFinite(declaredValue) || declaredValue <= 0) return bad("Enter the declared customs value as an amount above 0.");
  }

  // Each line's HS code, description and country: the product's own, else the store defaults.
  const productCustoms = await getProductCustoms(order);

  // Built (and checked) before anything is claimed. Its errors are written for the admin.
  let parcels;
  let request;
  const withPickup = body.pickup === true;
  try {
    parcels = normalizePackages(body.packages);
    request = buildShipmentRequest({
      settings,
      order,
      receiverCountryCode: code,
      packages: parcels,
      plannedDate,
      declaredValue,
      currency: order.financials?.currency || "USD",
      productCode: text(body.productCode),
      productCustoms,
    });
    // "Book a DHL courier pickup" ticked: DHL books the courier with the label (times and place from the settings).
    if (withPickup) request = withShipmentPickup(request, settings.pickup, settings.shipper.countryCode);
  } catch (e) {
    return bad(e?.message || "Check the parcels and try again.");
  }

  // Claim the order so a double click (or two admins at once) can never buy two labels.
  const claimed = await Order.findOneAndUpdate(
    {
      _id: order._id,
      $and: [
        { $or: [{ "dhl.shipmentTrackingNumber": { $in: [null, ""] } }, { "dhl.shipmentTrackingNumber": { $exists: false } }] },
        { $or: [{ "dhl.creatingSince": null }, { "dhl.creatingSince": { $lt: new Date(Date.now() - CLAIM_TTL_MS) } }] },
      ],
    },
    { $set: { "dhl.creatingSince": new Date() } },
  ).select("_id").lean();
  if (!claimed) return json({ error: "A DHL shipment is already being created for this order." }, 409);

  let number = "";
  let saved = false;
  try {
    let response;
    let bookedFor = request.plannedShippingDateAndTime;
    try {
      ({ response, plannedShippingDateAndTime: bookedFor } = await createDhlShipment(settings, request));
    } catch (e) {
      if (e instanceof DhlError) return json({ error: e.message }, 502);
      throw e;
    }
    const result = readShipmentResponse(response);
    number = result.shipmentTrackingNumber;
    // The day DHL accepted: later than the chosen one when it doesn't collect that day (e.g. after today's cut-off).
    const pickupDate = String(bookedFor || "").slice(0, 10);
    const pickupMoved = pickupDate !== String(request.plannedShippingDateAndTime || "").slice(0, 10);
    if (!number) return json({ error: "DHL answered without a tracking number. Check MyDHL before trying again." }, 502);

    // The PDFs live in their own collection. One that can't be stored must not lose the shipment it belongs to.
    const documents = [];
    for (const d of result.documents) {
      try {
        const doc = await ShipmentDocument.create({
          orderId: order._id,
          carrier: "DHL",
          trackingNumber: number,
          typeCode: d.typeCode,
          format: d.format,
          content: Buffer.from(d.content, "base64"),
        });
        documents.push({ typeCode: doc.typeCode, documentId: doc._id });
      } catch (e) {
        console.error(`[DHL Create] could not store the ${d.typeCode} of shipment ${number}:`, e?.message || e);
      }
    }

    // Reload: the order may have changed while DHL was answering.
    const fresh = await orderLookupQuery(id);
    if (!fresh) throw new Error("The order could not be reloaded.");
    const now = new Date();
    const estimatedDelivery = estimateToDate(result.estimatedDelivery);
    fresh.dhl = {
      shipmentTrackingNumber: number,
      trackingUrl: result.trackingUrl,
      productCode: request.productCode,
      environment: settings.environment,
      packages: parcels.map((p, i) => ({ trackingNumber: result.packages[i]?.trackingNumber || "", ...p })),
      documents,
      ...(estimatedDelivery ? { estimatedDelivery } : {}),
      createdAt: now,
      createdBy: {
        staffId: mongoose.isValidObjectId(session.user.id) ? session.user.id : undefined,
        name: session.user.name || "",
      },
    };

    const live = settings.environment === "production";
    if (live) {
      fresh.tracking = {
        number,
        carrier: "DHL",
        url: carrierTrackingUrl("DHL", number),
        updatedAt: now,
        shippedAt: fresh.tracking?.shippedAt || dateInputToDate(pickupDate) || now,
        estimatedDelivery: (result.estimatedDelivery
          ? dateInputToDate(String(result.estimatedDelivery).slice(0, 10))
          : fresh.tracking?.estimatedDelivery) || undefined,
        emailedAt: fresh.tracking?.emailedAt,
      };
    }
    const count = parcels.length;
    fresh.timeline.push({
      status: fresh.status,
      message: `DHL shipment created: ${number} (${count} parcel${count === 1 ? "" : "s"}, ${live ? "Live" : "Test"} environment, pickup date ${pickupDate}).`,
      source: "Admin",
      adminUser: session.user.id,
      staffOnly: true,
    });
    await fresh.save();
    saved = true;

    // The courier booked with the label: its own record, so it can be changed or cancelled from the box.
    let pickupWarning = "";
    if (withPickup) {
      if (result.dispatchConfirmationNumber) {
        try {
          await recordLabelPickup({ settings, order: fresh, confirmationNumber: result.dispatchConfirmationNumber, plannedTimestamp: bookedFor, session });
          fresh.timeline.push({
            status: fresh.status,
            message: `DHL pickup ${result.dispatchConfirmationNumber} booked with the label (${pickupDate}, from ${String(bookedFor).slice(11, 16)}, closes ${settings.pickup.closeTime}).`,
            source: "Admin",
            staffOnly: true,
          });
          await fresh.save();
        } catch (e) {
          console.error(`[DHL Create] pickup ${result.dispatchConfirmationNumber} of shipment ${number} not recorded:`, e?.message || e);
          pickupWarning = `DHL booked pickup ${result.dispatchConfirmationNumber}, but it could not be saved here. Note the number.`;
        }
      } else {
        pickupWarning = "DHL made the label but didn't confirm a courier pickup. Book one with “Book pickup”.";
      }
    }

    // Keep the CRM in step with the new tracking (a Test shipment changes nothing the customer sees).
    if (live) {
      try {
        pairoEvents.dispatch("ORDER_UPDATED", { order: fresh, origin: "admin", fields: ["tracking"] });
      } catch (evErr) {
        console.error("[DHL Create Event Dispatch Error]", evErr);
      }
    }

    return json({ success: true, testMode: !live, pickupDate, pickupMoved, pickupWarning, shipment: shipmentOf(fresh), pickup: pickupJSON(await activePickupFor(fresh._id)), order: await adminOrder(id) });
  } catch (error) {
    console.error(
      "[DHL Create Error]",
      number ? `shipment ${number}${saved ? " saved" : " was booked with DHL but NOT saved on the order"}:` : "",
      error,
    );
    let message = "The DHL shipment could not be created. Please try again.";
    if (saved) message = "The DHL shipment was created. Reload the page to see it.";
    else if (number) message = `DHL booked shipment ${number}, but it could not be saved on this order. Note the number and check MyDHL before trying again.`;
    return json({ error: message }, 500);
  } finally {
    if (!saved) {
      try {
        await Order.updateOne({ _id: order._id }, { $unset: { "dhl.creatingSince": 1 } });
      } catch (e) {
        console.error("[DHL Create] could not release the claim:", e?.message || e);
      }
    }
  }
}

/**
 * Discards the order's DHL shipment: its stored PDFs and the record on the order. The tracking it put on the order
 * goes too, unless the customer was already emailed it (then staff update it in Shipment tracking).
 */
export async function DELETE(req, { params }) {
  try {
    await dbConnect();
    const session = await staffSession();
    if (!session) return unauthorized();
    if (!can(session.user, "orders.update")) return forbidden();

    const { id } = await params;
    const order = await orderLookupQuery(id);
    if (!order || order.isDeleted) return orderNotFound();
    const number = order.dhl?.shipmentTrackingNumber;
    if (!number) return bad("This order has no DHL shipment to discard.");

    // A label in a booked courier pickup: the only one, cancel the pickup first; a shared one, it leaves the pickup.
    const released = await releaseFromPickup(order._id);
    if (released.blocked) return bad(released.blocked);

    await ShipmentDocument.deleteMany({ orderId: order._id, carrier: "DHL" });

    let warning = released.warning || "";
    let trackingCleared = false;
    if (order.tracking?.number && order.tracking.number === number) {
      if (order.tracking.emailedAt) {
        warning = [warning, "The customer was already emailed this tracking number: update it in Shipment tracking."].filter(Boolean).join(" ");
      } else {
        order.tracking = undefined;
        trackingCleared = true;
      }
    }
    order.dhl = undefined;
    order.timeline.push({
      status: order.status,
      message: `DHL shipment ${number} discarded.`,
      source: "Admin",
      adminUser: session.user.id,
      staffOnly: true,
    });
    await order.save();

    if (trackingCleared) {
      try {
        pairoEvents.dispatch("ORDER_UPDATED", { order, origin: "admin", fields: ["tracking"] });
      } catch (evErr) {
        console.error("[DHL Discard Event Dispatch Error]", evErr);
      }
    }

    return json({ success: true, warning, order: await adminOrder(id) });
  } catch (error) {
    console.error("[DHL Discard Error]", error);
    return json({ error: "The DHL shipment could not be discarded. Please try again." }, 500);
  }
}
