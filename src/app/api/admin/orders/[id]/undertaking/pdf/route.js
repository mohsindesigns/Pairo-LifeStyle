import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { orderLookupQuery } from "@/lib/orderLookup";
import { chooseLines, undertakingDocument } from "@/lib/undertaking";
import { buildUndertakingPdf, loadUndertakingImages } from "@/lib/undertakingPdf";
import { getUndertakingSettings, orderUndertakingLines, pickSignatory } from "@/lib/undertaking-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET ?lines=0,2&signatory=0[&download=1]: the undertaking letter for DHL as a PDF, on the letterhead in Settings ›
 * Shipping › DHL Express › Undertaking. `lines` are indexes in order.items (none: every line that needs a letter).
 */
export async function GET(req, { params }) {
  try {
    await dbConnect();
    const session = await getServerSession(authOptions);
    if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const order = await orderLookupQuery(id).select("orderNumber createdAt shippingAddress items dhl undertaking").lean();
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const settings = await getUndertakingSettings();
    if (!settings.enabled) return NextResponse.json({ error: "Undertaking letters are turned off in Settings › Shipping › DHL Express." }, { status: 400 });

    const search = new URL(req.url).searchParams;
    const lines = chooseLines(await orderUndertakingLines(order), search.get("lines") ?? undefined);
    if (lines.length === 0) return NextResponse.json({ error: "No item on this order needs an undertaking. Tick the items to put on the letter." }, { status: 400 });

    const signatory = pickSignatory(settings, search.get("signatory"));
    const letter = undertakingDocument({ order, lines, settings, signatory });
    const pdf = await buildUndertakingPdf(letter, await loadUndertakingImages(settings, signatory));

    const orderNumber = String(order.orderNumber || order._id).replace(/[^A-Za-z0-9_-]/g, "");
    const download = search.get("download") === "1";
    return new NextResponse(pdf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="DHL-undertaking-${orderNumber}.pdf"`,
        "Content-Length": String(pdf.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[Undertaking PDF error]", error);
    return NextResponse.json({ error: "The undertaking could not be made. Please try again." }, { status: 500 });
  }
}
