import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { getDhlSettings, DhlError } from "@/lib/dhl/client";
import { shipperToday } from "@/lib/dhl/pickup";
import { PickupError, pickupJSON, labelsAwaitingPickup, recentPickups, bookPickup, changePickup, cancelPickup } from "@/lib/dhl/pickups-server";

export const dynamic = "force-dynamic";

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function staff(permission) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { error: json({ error: "Unauthorized" }, 401) };
  if (!can(session.user, permission)) return { error: json({ error: "Forbidden" }, 403) };
  return { session };
}

/**
 * Orders › DHL Pickups: the labels made in the last two weeks that no booked pickup collects yet, the recent pickups,
 * and the settings' pickup defaults.
 */
export async function GET() {
  const { error } = await staff("orders.view");
  if (error) return error;
  try {
    await dbConnect();
    const settings = await getDhlSettings();
    return json({
      enabled: settings.enabled,
      environment: settings.environment,
      today: shipperToday(settings.shipper.countryCode),
      defaults: settings.pickup,
      labels: await labelsAwaitingPickup(settings),
      pickups: await recentPickups(settings),
    });
  } catch (e) {
    console.error("[DHL Pickups GET]", e);
    return json({ error: "The DHL pickups could not be loaded. Please try again." }, 500);
  }
}

/**
 * { action: "book", orderIds, date, readyTime, closeTime, location, locationType, instructions }: one courier pickup
 *   for these labels. { action: "change", pickupId, ...same fields }, { action: "cancel", pickupId, reason }.
 */
export async function POST(req) {
  const { session, error } = await staff("orders.update");
  if (error) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);
  try {
    await dbConnect();
    const settings = await getDhlSettings();
    if (!settings.enabled) return json({ error: "Turn on DHL Express in Settings › Shipping › DHL Express first." }, 400);
    let pickup;
    if (body.action === "book") {
      const orderIds = Array.isArray(body.orderIds) ? body.orderIds : [];
      pickup = await bookPickup({ settings, orderIds, form: body, kind: orderIds.length > 1 ? "day" : "order", session });
    } else if (body.action === "change" || body.action === "cancel") {
      if (!mongoose.isValidObjectId(body.pickupId)) return json({ error: "Choose a pickup." }, 400);
      pickup = body.action === "change"
        ? await changePickup({ settings, pickupId: body.pickupId, form: body, session })
        : await cancelPickup({ settings, pickupId: body.pickupId, reason: typeof body.reason === "string" ? body.reason : "", session });
    } else {
      return json({ error: "Unknown action." }, 400);
    }
    return json({ success: true, pickup: pickupJSON(pickup.toObject ? pickup.toObject() : pickup) });
  } catch (e) {
    if (e instanceof PickupError) return json({ error: e.message }, 400);
    if (e instanceof DhlError) return json({ error: e.message }, 502);
    console.error("[DHL Pickups POST]", e);
    return json({ error: "The DHL pickup request could not be completed. Please try again." }, 500);
  }
}
