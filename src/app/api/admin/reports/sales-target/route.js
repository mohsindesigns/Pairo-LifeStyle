import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { can } from "@/lib/rbac";
import { logAction } from "@/lib/audit";
import { readSalesSettings } from "@/lib/salesReport-server";
import { cleanSalesTarget, MAX_SALES_TARGET } from "@/lib/salesReport";

// Monthly sales target (Analytics › Sales Report and the Dashboard).
//   GET  → { monthly, currency, canEdit }            (analytics.view)
//   PUT  { monthly } → saves it; 0 removes the target (analytics.view + settings.edit or settings.manage)
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const canEditTarget = (user) => can(user, "analytics.view") && (can(user, "settings.edit") || can(user, "settings.manage"));

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff || !can(session.user, "analytics.view")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  try {
    const s = await readSalesSettings();
    return NextResponse.json({ success: true, monthly: s.monthlyTarget, currency: s.currency, canEdit: canEditTarget(session.user) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[sales-target GET]", error);
    return NextResponse.json({ error: "Failed to load the sales target" }, { status: 500, headers: NO_STORE });
  }
}

export async function PUT(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  if (!canEditTarget(session.user)) {
    return NextResponse.json({ error: "Only staff who can edit settings can change the sales target." }, { status: 403, headers: NO_STORE });
  }
  const body = await req.json().catch(() => null);
  const monthly = cleanSalesTarget(body?.monthly);
  if (monthly === null) {
    return NextResponse.json({ error: `Enter an amount from 0 to ${MAX_SALES_TARGET.toLocaleString("en-US")}.` }, { status: 400, headers: NO_STORE });
  }
  try {
    await dbConnect();
    const before = await readSalesSettings();
    await SiteConfig.findOneAndUpdate(
      { key: "main" },
      { $set: { "commerce.salesTarget.monthly": monthly, "commerce.salesTarget.updatedAt": new Date() } },
      { upsert: true }
    );
    await logAction(req, session, "UPDATE_SALES_TARGET", "settings", {
      before: { monthly: before.monthlyTarget },
      after: { monthly },
      message: monthly ? `Monthly sales target set to ${monthly} ${before.currency}` : "Monthly sales target removed",
    });
    return NextResponse.json({ success: true, monthly, currency: before.currency, canEdit: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("[sales-target PUT]", error);
    return NextResponse.json({ error: "Failed to save the sales target" }, { status: 500, headers: NO_STORE });
  }
}
