import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { logAction } from "@/lib/audit";
import { MATERIALS, undertakingSettings, undertakingSettingsError } from "@/lib/undertaking";
import { getUndertakingSettings } from "@/lib/undertaking-server";

export const dynamic = "force-dynamic";

const json = (body, status = 200) => NextResponse.json(body, { status });
const MATERIAL_LIST = MATERIALS.filter((m) => m.declare).map((m) => ({ code: m.code, label: m.label, clause: m.clause }));

async function session(action) {
  const s = await getServerSession(authOptions);
  if (!s?.user?.isStaff) return null;
  const ok = action === "view"
    ? can(s.user, "settings.view") || can(s.user, "settings.manage") || can(s.user, "settings.edit")
    : can(s.user, "settings.manage") || can(s.user, "settings.edit");
  return ok ? s : null;
}

/** GET: the undertaking settings (defaults filled in) and the materials whose points can be edited. */
export async function GET() {
  try {
    if (!await session("view")) return json({ error: "Unauthorized" }, 401);
    return json({ success: true, settings: await getUndertakingSettings(), materials: MATERIAL_LIST });
  } catch (error) {
    console.error("[/api/admin/shipping/dhl/undertaking GET]", error);
    return json({ error: "The undertaking settings could not be loaded." }, 500);
  }
}

/** PUT: the whole undertaking form. Only the known fields are kept (undertakingSettings), after checking them. */
export async function PUT(req) {
  try {
    const s = await session("manage");
    if (!s) return json({ error: "Unauthorized" }, 401);
    const body = await req.json().catch(() => null);
    const problem = undertakingSettingsError(body);
    if (problem) return json({ error: problem }, 400);

    const clean = undertakingSettings(body);
    await dbConnect();
    const before = await getUndertakingSettings();
    await SiteConfig.findOneAndUpdate({ key: "main" }, { $set: { "commerce.dhl.undertaking": clean } }, { upsert: true });
    await logAction(req, s, "UPDATE_DHL_UNDERTAKING", "settings", { before, after: clean, message: "Changed the DHL undertaking letter settings" });
    return json({ success: true, settings: await getUndertakingSettings(), materials: MATERIAL_LIST });
  } catch (error) {
    console.error("[/api/admin/shipping/dhl/undertaking PUT]", error);
    return json({ error: "The undertaking settings could not be saved." }, 500);
  }
}
