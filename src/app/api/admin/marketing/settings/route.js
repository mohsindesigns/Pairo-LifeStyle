import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { isSmtpConfigured } from "@/lib/email";
import { getMarketingSettings, liveModeBlockers } from "@/lib/marketing/settings";
import { marketingBaseUrl } from "@/lib/marketing/tokens";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/marketing/settings: the email settings the builder needs (sender, brand, footer).
 * Read-only here: they are edited under Orders › Abandoned Carts › Settings › Sending until Pairo
 * has a Marketing › Settings screen.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const s = await getMarketingSettings();
    const { _id, tick, ...rest } = s;
    void tick;
    return NextResponse.json(
      {
        settings: { ...rest, id: _id ? String(_id) : undefined },
        smtp: { configured: isSmtpConfigured() },
        liveBlockers: liveModeBlockers({ ...s, deliveryMode: "live" }),
        baseUrl: marketingBaseUrl(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[marketing] settings read failed:", err);
    return NextResponse.json({ error: "Could not load the email settings" }, { status: 500 });
  }
}
