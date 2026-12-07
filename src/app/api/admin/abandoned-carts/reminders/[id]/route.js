import { NextResponse } from "next/server";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import CartReminder from "@/models/CartReminder";
import { staff, errorResponse, staffName } from "@/lib/cartReminders/admin";
import { reminderStats } from "@/lib/cartReminders/stats";
import { cleanReminder } from "@/lib/cartReminders/validate";
import { getCartReminderSettings } from "@/lib/cartReminders/settings";

export const dynamic = "force-dynamic";

async function load(params) {
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return null;
  return CartReminder.findById(id).lean();
}

/** GET: one email with its 30-day performance and the "counts as left" setting. */
export async function GET(req, { params }) {
  const { res } = await staff("orders.view");
  if (res) return res;
  try {
    await dbConnect();
    const reminder = await load(params);
    if (!reminder) return NextResponse.json({ error: "Email not found" }, { status: 404 });
    const stats = (await reminderStats({ ids: [reminder._id] }))[String(reminder._id)] || { sent: 0, opened: 0, clicked: 0, orders: 0, revenue: 0 };
    const settings = await getCartReminderSettings();
    return NextResponse.json({ reminder, stats, idleMinutes: settings.idleMinutes });
  } catch (err) {
    return errorResponse(err);
  }
}

/** PUT: saves the whole email. */
export async function PUT(req, { params }) {
  const { res, session } = await staff("orders.update");
  if (res) return res;
  try {
    await dbConnect();
    const existing = await load(params);
    if (!existing) return NextResponse.json({ error: "Email not found" }, { status: 404 });
    const data = cleanReminder(await req.json().catch(() => ({})));
    const reminder = await CartReminder.findByIdAndUpdate(existing._id, { $set: { ...data, updatedByName: staffName(session) } }, { returnDocument: "after" }).lean();
    return NextResponse.json({ reminder });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req, { params }) {
  const { res } = await staff("orders.update");
  if (res) return res;
  try {
    await dbConnect();
    const existing = await load(params);
    if (!existing) return NextResponse.json({ error: "Email not found" }, { status: 404 });
    await CartReminder.deleteOne({ _id: existing._id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
