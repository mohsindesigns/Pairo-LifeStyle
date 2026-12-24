import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import Order from "@/models/Order";
import { orderLookupQuery } from "@/lib/orderLookup";
import { chooseLines } from "@/lib/undertaking";
import { getUndertakingSettings, orderUndertakingLines, pickSignatory } from "@/lib/undertaking-server";

export const dynamic = "force-dynamic";

const json = (body, status = 200) => NextResponse.json(body, { status });

async function staffWhoCanView() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { error: json({ error: "Unauthorized" }, 401) };
  if (!can(session.user, "orders.view")) return { error: json({ error: "Forbidden" }, 403) };
  return { session };
}

/**
 * The Edit order screen's Undertaking box: whether it's on, the order's lines (named as on the customs invoice, with
 * the materials their products list and whether DHL needs a letter for them) and who can sign.
 */
export async function GET(req, { params }) {
  try {
    await dbConnect();
    const { error } = await staffWhoCanView();
    if (error) return error;
    const { id } = await params;
    const order = await orderLookupQuery(id).select("orderNumber items dhl").lean();
    if (!order) return json({ error: "Order not found" }, 404);

    const settings = await getUndertakingSettings();
    const lines = await orderUndertakingLines(order);
    return json({
      success: true,
      enabled: settings.enabled,
      companyName: settings.letterhead.companyName,
      useSignatureImages: settings.useSignatureImages,
      signatories: settings.signatories.map((s, index) => ({ index, name: s.name, title: s.title })),
      lines: lines.map((l) => ({ index: l.index, name: l.name, storeName: l.storeName, quantity: l.quantity, needed: l.needed, materials: l.materials })),
      hasLiveWaybill: !!(order.dhl?.shipmentTrackingNumber && order.dhl.environment !== "test"),
    });
  } catch (err) {
    console.error("[Undertaking load error]", err);
    return json({ error: "The undertaking details could not be loaded. Please try again." }, 500);
  }
}

/**
 * { lines: [index…], signatory, how: "download" | "print" }: notes on the order (staff only) that the letter was made,
 * so the team can see who gave DHL which undertaking.
 */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const { session, error } = await staffWhoCanView();
    if (error) return error;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Send the letter details as JSON." }, 400);
    const how = body.how === "print" ? "printed" : "downloaded";

    const { id } = await params;
    const order = await orderLookupQuery(id).select("orderNumber items dhl").lean();
    if (!order) return json({ error: "Order not found" }, 404);

    const settings = await getUndertakingSettings();
    const chosen = chooseLines(await orderUndertakingLines(order), Array.isArray(body.lines) ? body.lines : []);
    if (chosen.length === 0) return json({ error: "Tick at least one item for the letter." }, 400);
    const signatory = pickSignatory(settings, body.signatory);

    const who = session.user.name || session.user.email || "Staff";
    const items = chosen.map((l) => l.name).join(", ").slice(0, 300);
    const message = `Undertaking for DHL ${how} by ${who}${signatory ? `, signed by ${signatory.name}` : ""}: ${items}`;
    await Order.updateOne({ _id: order._id }, { $push: { timeline: { status: "Note", message, source: "Admin", staffOnly: true } } });
    return json({ success: true });
  } catch (err) {
    console.error("[Undertaking note error]", err);
    return json({ error: "The note could not be saved." }, 500);
  }
}
