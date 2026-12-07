import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { runAbandonedCartEmails } from "@/lib/cartReminders/run";

export const dynamic = "force-dynamic";

// POST /api/admin/abandoned-carts/scan : "Check now" (what the scheduler does every 5 minutes).
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(can(session.user, "orders.update") || can(session.user, "orders.edit"))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const summary = await runAbandonedCartEmails({ trigger: "manual" });
    if (summary.skipped === "busy") return NextResponse.json({ success: true, busy: true, scanned: 0, sent: 0, failed: 0 });
    return NextResponse.json({ success: true, scanned: summary.scanned || 0, sent: (summary.sent || 0) + (summary.legacy?.sent || 0), failed: summary.failed || 0, disabled: !summary.enabled });
  } catch (err) {
    console.error("[/api/admin/abandoned-carts/scan]", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
