import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { orderLookupQuery } from "@/lib/orderLookup";
import pairoEvents from "@/lib/events";
import { sendShipmentEmail } from "@/lib/email";
import {
  SHIPMENT_CARRIERS,
  normalizeTrackingNumber,
  isValidTrackingNumber,
  carrierTrackingUrl,
  cleanHttpsUrl,
  dateInputToDate,
  formatTrackingNumber,
} from "@/lib/orderTracking";

const bad = (error) => NextResponse.json({ error }, { status: 400 });

// Statuses at which the parcel has left: the customer can be emailed the tracking details.
const SHIPPED_STATUSES = ["Shipped", "Out for Delivery", "Delivered"];

/** The order as GET /api/admin/orders/[id] returns it, for the Edit order screen to show. */
async function adminOrder(id) {
  return orderLookupQuery(id).populate("affiliateId", "name email affiliateId referralCode");
}

/**
 * The "Shipment tracking" box of the Edit order screen.
 *
 * Save: { carrier: "USPS"|"UPS"|"FedEx"|"DHL"|"Other", carrierName (Other only), trackingNumber,
 *   trackingUrl (Other only), shippedOn, estimatedDelivery ("YYYY-MM-DD", optional), notify }.
 *   Stores order.tracking (the same field the CRM writes); the link of a known carrier is built here.
 *   With `notify` the customer is emailed the tracking details, and a Packed order is moved on to
 *   Shipped first. Orders move one status at a time, so an order before Packed is never set to
 *   Shipped from here: its tracking is saved and the email waits until it has shipped.
 * Resend: { resendEmail: true } emails the saved tracking details again.
 *
 * The email is best effort: if it fails the save still stands and the response says so.
 */
export async function POST(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!can(session.user, "orders.update")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await dbConnect();
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return bad("Invalid request.");

    const order = await orderLookupQuery(id);
    if (!order || order.isDeleted) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    const ended = ["Cancelled", "Refunded"].includes(order.status);
    const adminUser = session.user.id;

    // ── Resend the tracking email ──
    if (body.resendEmail === true) {
      if (!order.tracking?.number) return bad("Save a tracking number first.");
      if (ended) return bad("This order is cancelled or refunded, so no tracking email is sent.");
      if (!SHIPPED_STATUSES.includes(order.status)) return bad("The tracking email is sent once the order has shipped.");
      if (!order.customer?.email) return bad("There is no email address on this order.");
      let emailed = false;
      let emailError = "";
      try {
        await sendShipmentEmail(order);
        emailed = true;
      } catch (e) {
        emailError = e?.message || "The email could not be sent.";
      }
      if (emailed) order.tracking.emailedAt = new Date();
      order.timeline.push({
        status: order.status,
        message: emailed ? "Tracking email resent to the customer." : `Tracking email could not be resent: ${emailError}`,
        source: "Admin",
        adminUser,
        staffOnly: true,
      });
      await order.save();
      return NextResponse.json({ success: true, emailed, emailError, order: await adminOrder(id) });
    }

    // ── Save the tracking details ──
    const carrier = typeof body.carrier === "string" ? body.carrier : "";
    if (!SHIPMENT_CARRIERS[carrier]) return bad("Choose a carrier.");
    const carrierName = carrier === "Other"
      ? (typeof body.carrierName === "string" ? body.carrierName.replace(/\s+/g, " ").trim().slice(0, 60) : "")
      : SHIPMENT_CARRIERS[carrier].name;

    const trackingNumber = normalizeTrackingNumber(typeof body.trackingNumber === "string" ? body.trackingNumber : "");
    if (!trackingNumber) return bad("Enter the tracking number.");
    if (!isValidTrackingNumber(trackingNumber)) return bad("The tracking number can only have letters, digits and dashes (4 to 40).");

    let trackingUrl = carrierTrackingUrl(carrier, trackingNumber);
    if (carrier === "Other") {
      const typed = typeof body.trackingUrl === "string" ? body.trackingUrl.trim() : "";
      trackingUrl = cleanHttpsUrl(typed);
      if (typed && !trackingUrl) return bad("The tracking link must be a full address starting with https://");
    }

    const shippedRaw = typeof body.shippedOn === "string" ? body.shippedOn.trim() : "";
    const shippedAt = shippedRaw ? dateInputToDate(shippedRaw) : order.tracking?.shippedAt || new Date();
    if (shippedRaw && !shippedAt) return bad("Enter the shipped date as a date.");
    const estimateRaw = typeof body.estimatedDelivery === "string" ? body.estimatedDelivery.trim() : "";
    const estimatedDelivery = estimateRaw ? dateInputToDate(estimateRaw) : null;
    if (estimateRaw && !estimatedDelivery) return bad("Enter the estimated delivery as a date.");
    if (estimatedDelivery && new Date(estimatedDelivery).toISOString().slice(0, 10) < new Date(shippedAt).toISOString().slice(0, 10)) {
      return bad("The estimated delivery can't be before the shipped date.");
    }

    const notify = body.notify === true;
    const markShipped = notify && order.status === "Packed";
    if (notify && ended) return bad("This order is cancelled or refunded, so no tracking email is sent.");
    if (notify && !markShipped && !SHIPPED_STATUSES.includes(order.status)) {
      return bad(`Orders move one step at a time: move this order to Packed before marking it Shipped. Untick the email option to save the tracking details now.`);
    }
    if (notify && !order.customer?.email) return bad("There is no email address on this order. Untick the email option to save the tracking details.");

    const before = order.tracking?.number ? `${order.tracking.carrier || "Other"} ${order.tracking.number}` : "";
    order.tracking = {
      number: trackingNumber,
      carrier: carrierName || null,
      url: trackingUrl || null,
      updatedAt: new Date(),
      shippedAt,
      estimatedDelivery: estimatedDelivery || undefined,
      emailedAt: order.tracking?.emailedAt,
    };

    const oldStatus = order.status;
    const now = `${carrierName || "Other"} ${trackingNumber}`;
    if (markShipped) {
      order.status = "Shipped";
      // Customer-safe wording: this entry describes the order's current status, so the tracking page may show it.
      order.timeline.push({
        status: "Shipped",
        message: `${carrierName ? `Shipped with ${carrierName}` : "Shipped"}. Tracking ${formatTrackingNumber(trackingNumber)}.`,
        source: "Admin",
        adminUser,
      });
    } else if (now !== before) {
      order.timeline.push({
        status: order.status,
        message: before ? `Tracking changed from ${before} to ${now}.` : `Tracking added: ${now}.`,
        source: "Admin",
        adminUser,
        staffOnly: true,
      });
    }
    await order.save();

    // Keep the CRM in step: a status change carries the tracking with it, otherwise send the tracking alone.
    try {
      if (order.status !== oldStatus) {
        pairoEvents.dispatch("ORDER_STATUS_UPDATED", { order, oldStatus, newStatus: order.status, origin: "admin" });
      } else {
        pairoEvents.dispatch("ORDER_UPDATED", { order, origin: "admin", fields: ["tracking"] });
      }
    } catch (evErr) {
      console.error("[Shipment Event Dispatch Error]", evErr);
    }

    let emailed = false;
    let emailError = "";
    if (notify) {
      try {
        await sendShipmentEmail(order);
        emailed = true;
      } catch (e) {
        emailError = e?.message || "The email could not be sent.";
        console.error("[Shipment] tracking email failed:", emailError);
      }
      try {
        if (emailed) order.tracking.emailedAt = new Date();
        else order.timeline.push({ status: order.status, message: `Tracking email could not be sent: ${emailError}`, source: "Admin", adminUser, staffOnly: true });
        await order.save();
      } catch (e) {
        console.error("[Shipment] could not record the email result:", e?.message || e);
      }
    }

    return NextResponse.json({ success: true, emailed, emailError, statusChanged: order.status !== oldStatus, order: await adminOrder(id) });
  } catch (error) {
    console.error("[Shipment Save Error]", error);
    return NextResponse.json({ error: "The tracking details could not be saved. Please try again." }, { status: 500 });
  }
}
