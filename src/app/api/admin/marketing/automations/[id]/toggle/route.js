import { NextResponse } from "next/server";
import EmailAutomation from "@/models/EmailAutomation";
import { validateFlow } from "@/components/admin/marketing/automations/flow-model";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { requireMarketing, errorResponse, readJson, HttpError, loadAutomation, jsonError, summarize, userCan } from "../../_lib/server";

export const dynamic = "force-dynamic";

// POST /api/admin/marketing/automations/[id]/toggle   body: { status: "active" | "paused" }
// Activating needs marketing.publish and a complete flow; pausing needs marketing.edit (or publish).
export async function POST(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const body = await readJson(req);
    const target = body.status;
    if (!["active", "paused"].includes(target)) throw new HttpError('Status must be "active" or "paused".', 400);
    if (target === "active" && !userCan(auth.session, "publish")) return jsonError("You need the marketing publish permission to activate a flow.", 403);
    if (target === "paused" && !userCan(auth.session, "edit") && !userCan(auth.session, "publish")) return jsonError("You don't have permission to do this.", 403);

    const doc = await loadAutomation(id);
    if (doc.status === target) return NextResponse.json({ automation: summarize(doc), unchanged: true });
    if (target === "paused" && doc.status === "draft") throw new HttpError("A draft is not running, so there is nothing to pause.", 409);

    const warnings = [];
    if (target === "active") {
      const validation = validateFlow(doc);
      if (!validation.ok) {
        return jsonError(`This flow can't go live yet: ${validation.errors[0].message}`, 400, { issues: validation.errors });
      }
      const settings = await getMarketingSettings();
      if (!String(settings.physicalAddress || "").trim()) {
        return jsonError("Add your physical mailing address in Marketing settings first: every marketing email must include it (CAN-SPAM).", 409, { fix: "/admin/marketing/settings" });
      }
      if (doc.trigger?.type === "cart.abandoned") warnings.push("builtin_recovery");
      if (doc.consentMode === "all_eligible") warnings.push("all_eligible");
    }

    const set = { status: target, updatedBy: auth.staffId };
    if (target === "active") set.activatedAt = new Date();
    const updated = await EmailAutomation.findOneAndUpdate({ _id: doc._id, status: doc.status }, { $set: set }, { returnDocument: "after" }).lean();
    if (!updated) throw new HttpError("The flow changed while you were doing this. Reload and try again.", 409);
    return NextResponse.json({ automation: summarize(updated), warnings });
  } catch (e) {
    return errorResponse(e, "toggle");
  }
}
