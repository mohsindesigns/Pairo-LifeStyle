import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { getSmtpInfo } from "@/lib/email";
import { getMarketingSettings, updateMarketingSettings, liveModeBlockers } from "@/lib/marketing/settings";
import { marketingBaseUrl } from "@/lib/marketing/tokens";

// GET /api/admin/marketing/settings (marketing.view): the settings plus server facts the UI needs
//   (SMTP configured or not, never any credential) and what is still missing for live sending.
// PUT /api/admin/marketing/settings (marketing.settings): validated partial update. Refuses
//   deliveryMode "live" (409) until SMTP is configured and a physical address is set, naming
//   exactly what is missing.

export const dynamic = "force-dynamic";

async function staff(permission) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!can(session.user, permission)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user: session.user };
}

function publicSettings(s) {
  const { _id, tick, ...rest } = s;
  delete rest.ignoredKeys;
  return { ...rest, id: _id ? String(_id) : undefined, lastTickAt: tick?.lastRunAt || null, lastTick: tick?.lastResult || null, lastSyncAt: rest.lastSyncAt || null };
}

function payload(settings, extra = {}) {
  return {
    settings: publicSettings(settings),
    smtp: getSmtpInfo(),
    liveBlockers: liveModeBlockers({ ...settings, deliveryMode: "live" }),
    baseUrl: marketingBaseUrl(),
    ...extra,
  };
}

export async function GET() {
  // Also read by the email builder of the cart reminder emails (Orders), so orders.view is enough to look.
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "marketing.view") && !can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const settings = await getMarketingSettings();
    return NextResponse.json(payload(settings), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[marketing] settings read failed:", err);
    return NextResponse.json({ error: "Could not load the marketing settings" }, { status: 500 });
  }
}

export async function PUT(req) {
  const auth = await staff("marketing.settings");
  if (auth.error) return auth.error;
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request body must be JSON" }, { status: 400 });
  }
  // Accept either the bare settings object or { settings: {...} } (the shape GET returns).
  const patch = body && typeof body === "object" && !Array.isArray(body) && body.settings && typeof body.settings === "object" ? body.settings : body;
  try {
    const settings = await updateMarketingSettings(patch, { staffId: auth.user?.id || auth.user?._id });
    return NextResponse.json(payload(settings, { ignoredKeys: settings.ignoredKeys || [] }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err?.status === 400 || err?.status === 409) {
      return NextResponse.json({ error: err.message, ...(err.details ? { details: err.details } : {}) }, { status: err.status });
    }
    console.error("[marketing] settings update failed:", err);
    return NextResponse.json({ error: "Could not save the marketing settings" }, { status: 500 });
  }
}
