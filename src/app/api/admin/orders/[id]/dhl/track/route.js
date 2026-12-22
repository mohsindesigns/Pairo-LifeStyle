import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import Order from "@/models/Order";
import { orderLookupQuery } from "@/lib/orderLookup";
import { getDhlSettings, trackDhlShipment, DhlError } from "@/lib/dhl/client";
import { readTrackingResponse } from "@/lib/dhl/payload";
import { recordCollectionScan } from "@/lib/dhl/pickupTracking";

export const dynamic = "force-dynamic";

/**
 * The DHL scans of the order's shipment, newest first. Also remembered on the order (dhl.lastTrackedAt / lastStatus), and
 * on its courier pickup once DHL has the parcel (pickupUpdated).
 */
export async function GET(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session || !session.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const order = await orderLookupQuery(id).select("dhl").lean();
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    const number = order.dhl?.shipmentTrackingNumber;
    if (!number) return NextResponse.json({ error: "This order has no DHL shipment to track." }, { status: 400 });

    const settings = await getDhlSettings();
    // Ask the environment the shipment was booked in: a Test label is unknown to the Live system and the other way round.
    const environment = ["test", "production"].includes(order.dhl.environment) ? order.dhl.environment : settings.environment;

    let tracking;
    try {
      tracking = readTrackingResponse(await trackDhlShipment({ ...settings, environment }, number));
    } catch (e) {
      if (!(e instanceof DhlError)) throw e;
      if (e.status !== 404) return NextResponse.json({ error: e.message }, { status: 502 });
      // DHL knows nothing about a shipment until its first scan.
      tracking = { trackingNumber: number, status: "No scans yet", delivered: false, events: [] };
    }
    if (!tracking.trackingNumber) tracking.trackingNumber = number;
    if (!tracking.status) tracking.status = "No scans yet";

    try {
      // Only while it is still this shipment (it may have been discarded meanwhile).
      await Order.updateOne(
        { _id: order._id, "dhl.shipmentTrackingNumber": number },
        { $set: { "dhl.lastTrackedAt": new Date(), "dhl.lastStatus": tracking.status } },
      );
    } catch (e) {
      console.error("[DHL Tracking] could not remember the status:", e?.message || e);
    }

    let pickupUpdated = false;
    try {
      pickupUpdated = await recordCollectionScan({ trackingNumber: number, environment, tracking, countryCode: settings.shipper?.countryCode });
    } catch (e) {
      console.error("[DHL Tracking] could not update the pickup:", e?.message || e);
    }

    return NextResponse.json({ success: true, tracking, pickupUpdated });
  } catch (error) {
    console.error("[DHL Tracking Error]", error);
    return NextResponse.json({ error: "The DHL tracking could not be loaded. Please try again." }, { status: 500 });
  }
}
