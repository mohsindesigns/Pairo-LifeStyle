import { NextResponse } from "next/server";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import CartReminder from "@/models/CartReminder";
import { staff, errorResponse, staffName, withSummaries } from "@/lib/cartReminders/admin";
import { ensureSeeded, getCartReminderSettings, sendingStatus } from "@/lib/cartReminders/settings";
import { reminderStats, summaryStats } from "@/lib/cartReminders/stats";
import { cleanReminder } from "@/lib/cartReminders/validate";
import { blankReminder } from "@/lib/cartReminders/content";

export const dynamic = "force-dynamic";

/**
 * GET: every reminder email in sequence order with its 30-day numbers, the "Last 30 days" summary
 * and the sending status. Creates the three starter emails the first time.
 */
export async function GET() {
  const { res } = await staff("orders.view");
  if (res) return res;
  try {
    await dbConnect();
    await ensureSeeded();
    const settings = await getCartReminderSettings();
    const reminders = await CartReminder.find({}).select("-html -blocks -design").lean();
    const stats = await reminderStats();
    const summary = await summaryStats({ idleMinutes: settings.idleMinutes, perReminder: stats });
    const empty = { sent: 0, opened: 0, clicked: 0, orders: 0, revenue: 0 };
    const list = (await withSummaries(reminders)).map((r) => ({ ...r, stats: stats[String(r._id)] || empty }));
    return NextResponse.json({ reminders: list, summary, status: await sendingStatus(settings) });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST: a new email ({...fields}) or a copy of one ({ duplicateOf }). Copies start inactive. */
export async function POST(req) {
  const { res, session } = await staff("orders.update");
  if (res) return res;
  try {
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    if (body.duplicateOf) {
      if (!mongoose.isValidObjectId(body.duplicateOf)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
      const src = await CartReminder.findById(body.duplicateOf).lean();
      if (!src) return NextResponse.json({ error: "Email not found" }, { status: 404 });
      const { _id, createdAt, updatedAt, seedKey, __v, ...rest } = src;
      void _id; void createdAt; void updatedAt; void seedKey; void __v;
      const copy = await CartReminder.create({ ...rest, name: `${src.name} (copy)`.slice(0, 200), active: false, updatedByName: staffName(session) });
      return NextResponse.json({ reminder: copy.toObject() }, { status: 201 });
    }
    const data = cleanReminder({ ...blankReminder(), ...body });
    const doc = await CartReminder.create({ ...data, updatedByName: staffName(session) });
    return NextResponse.json({ reminder: doc.toObject() }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

/** PATCH { ids, action: "on" | "off" | "delete" }: the switch in the list and the bulk actions. */
export async function PATCH(req) {
  const { res, session } = await staff("orders.update");
  if (res) return res;
  try {
    await dbConnect();
    const { ids, action } = await req.json().catch(() => ({}));
    const list = (Array.isArray(ids) ? ids : []).filter((id) => mongoose.isValidObjectId(id)).slice(0, 200);
    if (!list.length) return NextResponse.json({ error: "Select at least one email." }, { status: 400 });
    let count = 0;
    if (action === "delete") count = (await CartReminder.deleteMany({ _id: { $in: list } })).deletedCount || 0;
    else if (action === "on" || action === "off") {
      count = (await CartReminder.updateMany({ _id: { $in: list } }, { $set: { active: action === "on", updatedByName: staffName(session) } })).matchedCount || 0;
    } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    return NextResponse.json({ ok: true, count });
  } catch (err) {
    return errorResponse(err);
  }
}
