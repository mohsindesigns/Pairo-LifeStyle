import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import Order from "@/models/Order";
import { orderLookupQuery } from "@/lib/orderLookup";
import { chooseLines, cleanLetterEdits } from "@/lib/undertaking";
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
    const { session, error } = await staffWhoCanView();
    if (error) return error;
    const { id } = await params;
    const order = await orderLookupQuery(id).select("orderNumber items dhl undertaking").lean();
    if (!order) return json({ error: "Order not found" }, 404);

    const settings = await getUndertakingSettings();
    const lines = await orderUndertakingLines(order);
    return json({
      success: true,
      enabled: settings.enabled,
      companyName: settings.letterhead.companyName,
      useSignatureImages: settings.useSignatureImages,
      signatories: settings.signatories.map((s, index) => ({ index, name: s.name, title: s.title })),
      lines: lines.map((l) => ({
        index: l.index, name: l.name, declared: l.declared, storeName: l.storeName, quantity: l.quantity, needed: l.needed,
        edited: l.edited, productName: l.productName, productDeclared: l.productDeclared,
      })),
      editedBy: order.undertaking?.editedAt ? { name: order.undertaking.editedBy?.name || "", at: order.undertaking.editedAt } : null,
      canEdit: can(session.user, "orders.update"),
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
 * { action: "edit", edits: [{ index, name, declared }] }: changes the letter's wording for this order only (staff who
 * can update orders); an empty or unchanged field goes back to the product's wording.
 */
export async function POST(req, { params }) {
  try {
    await dbConnect();
    const { session, error } = await staffWhoCanView();
    if (error) return error;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Send the letter details as JSON." }, 400);
    if (body.action === "edit") return saveEdits(session, body, await params);
    const how = body.how === "print" ? "printed" : "downloaded";

    const { id } = await params;
    const order = await orderLookupQuery(id).select("orderNumber items dhl undertaking").lean();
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

async function saveEdits(session, body, { id }) {
  if (!can(session.user, "orders.update")) return json({ error: "You can't change orders." }, 403);
  const order = await orderLookupQuery(id).select("orderNumber items dhl undertaking").lean();
  if (!order) return json({ error: "Order not found" }, 404);

  const lines = await orderUndertakingLines(order);
  const { edits, error } = cleanLetterEdits(body.edits, lines);
  if (error) return json({ error }, 400);

  const who = session.user.name || session.user.email || "Staff";
  const changed = edits.map((e) => lines.find((l) => l.index === e.index)?.productName).filter(Boolean);
  const message = edits.length
    ? `Undertaking wording changed for this order by ${who}: ${changed.join(", ").slice(0, 300)}`
    : `Undertaking wording put back to the products' by ${who}`;
  await Order.updateOne(
    { _id: order._id },
    {
      $set: { "undertaking.edits": edits, "undertaking.editedAt": new Date(), "undertaking.editedBy": { staffId: session.user.id, name: who } },
      $push: { timeline: { status: "Note", message, source: "Admin", staffOnly: true } },
    },
  );
  return json({ success: true });
}
