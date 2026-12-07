import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { runMarketingTick } from "@/lib/marketing/queue";

// POST /api/admin/marketing/tick: one marketing heartbeat (scheduled campaigns, the send queue,
// automation steps). Polled every 20 s by the admin Marketing layout while it is open; ticks never
// overlap (a tick that finds another one running answers { skipped: "busy" }).

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // A tick sends queued/scheduled email, so it needs a marketing permission that changes or sends
  // things, not just view (the Marketing shell stops polling quietly on 403).
  if (!can(session.user, "marketing.edit") && !can(session.user, "marketing.publish")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const result = await runMarketingTick({ deadlineMs: 8000 });
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[marketing] tick failed:", err);
    return NextResponse.json({ error: "The marketing tick failed. Check the server log." }, { status: 500 });
  }
}
