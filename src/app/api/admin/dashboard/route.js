import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { computeDashboard, awaitingProcessingCount } from "@/lib/adminDashboard";

// Dashboard home data (src/lib/adminDashboard.js), per signed-in staff member: never cached.
//   GET /api/admin/dashboard?range=today|7d|30d|month|custom[&from=YYYY-MM-DD&to=YYYY-MM-DD][&tz=Area/City]
//   GET /api/admin/dashboard?part=badge   -> { awaitingProcessing } for the Orders menu badge
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const { searchParams } = new URL(req.url);
  try {
    if (searchParams.get("part") === "badge") {
      const awaitingProcessing = await awaitingProcessingCount(session.user);
      return NextResponse.json({ awaitingProcessing }, { headers: NO_STORE });
    }
    const data = await computeDashboard({
      user: session.user,
      range: searchParams.get("range") || "30d",
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      timeZone: searchParams.get("tz") || undefined,
    });
    return NextResponse.json({ success: true, data }, { headers: NO_STORE });
  } catch (error) {
    console.error("Dashboard Fetch Error:", error);
    return NextResponse.json({ error: "Failed to load the dashboard" }, { status: 500, headers: NO_STORE });
  }
}
