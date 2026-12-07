// GET    /api/admin/marketing/campaigns/[id]  campaign + review checklist + the settings the wizard needs
// PATCH  /api/admin/marketing/campaigns/[id]  edit (draft / scheduled only; editing a scheduled one unschedules it)
// DELETE /api/admin/marketing/campaigns/[id]  delete a draft (or a failed one that never sent)
import dbConnect from "@/lib/db";
import EmailCampaign from "@/models/EmailCampaign";
import EmailMessage from "@/models/EmailMessage";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { isSmtpConfigured } from "@/lib/email";
import {
  campaignReadiness, isEditable, publicCampaign, sanitizeCampaignPatch,
} from "@/lib/marketing/campaigns";
import { guard, ok, bad, readJson, idFrom, serverError } from "../_lib/http";

export const dynamic = "force-dynamic";

function settingsForUi(s) {
  return {
    deliveryMode: s.deliveryMode,
    smtpConfigured: isSmtpConfigured(),
    physicalAddressSet: Boolean(String(s.physicalAddress || "").trim()),
    fromName: s.fromName || "",
    fromEmail: s.fromEmail || "",
    replyTo: s.replyTo || "",
    testRecipients: Array.isArray(s.testRecipients) ? s.testRecipients : [],
    defaultUtm: s.defaultUtm || {},
  };
}

export async function GET(req, { params }) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    await dbConnect();
    const campaign = await EmailCampaign.findById(id).lean();
    if (!campaign) return bad("Campaign not found", 404);
    const settings = await getMarketingSettings();
    const readiness = await campaignReadiness(campaign, { settings });
    const hasMessages = campaign.status === "failed" ? Boolean(await EmailMessage.exists({ campaignId: id })) : undefined;
    return ok({
      campaign: publicCampaign(campaign),
      editable: isEditable(campaign, { hasMessages }),
      readiness: { ready: readiness.ready, items: readiness.items, audienceCount: readiness.audienceCount, sender: readiness.sender },
      settings: settingsForUi(settings),
      me: { email: g.user?.email || "" },
    });
  } catch (err) {
    return serverError(err, "get");
  }
}

export async function PATCH(req, { params }) {
  const g = await guard("marketing.edit");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const body = await readJson(req);
  if (!body) return bad("Send a JSON body");
  const { patch, errors } = sanitizeCampaignPatch(body);
  if (Object.keys(errors).length) return bad(Object.values(errors)[0], 400, { errors });
  if (!Object.keys(patch).length) return bad("Nothing to update");

  try {
    await dbConnect();
    const current = await EmailCampaign.findById(id).select("status stats startedAt scheduledAt").lean();
    if (!current) return bad("Campaign not found", 404);
    const hasMessages = current.status === "failed" ? Boolean(await EmailMessage.exists({ campaignId: id })) : undefined;
    if (!isEditable(current, { hasMessages })) {
      return bad(`A ${current.status} campaign can no longer be edited. Duplicate it to make changes.`, 409, { code: "not_editable", status: current.status });
    }
    // Saving changes to a scheduled (or failed-before-sending) campaign moves it back to draft:
    // it must be reviewed and scheduled again. The status filter keeps this atomic against a
    // concurrent send or scheduler tick.
    const wasScheduled = current.status === "scheduled";
    const update = { $set: { ...patch, updatedBy: g.staffId } };
    if (current.status !== "draft") {
      update.$set.status = "draft";
      update.$set.error = "";
      update.$unset = { scheduledAt: 1 };
    }
    const updated = await EmailCampaign.findOneAndUpdate(
      { _id: id, status: current.status },
      update,
      { returnDocument: "after", runValidators: true }
    ).lean();
    if (!updated) return bad("The campaign changed meanwhile (it may have started sending). Reload the page.", 409, { code: "conflict" });
    return ok({ campaign: publicCampaign(updated), unscheduled: wasScheduled });
  } catch (err) {
    if (err?.name === "ValidationError") return bad(Object.values(err.errors || {})[0]?.message || err.message);
    return serverError(err, "update");
  }
}

export async function DELETE(req, { params }) {
  const g = await guard("marketing.delete");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    await dbConnect();
    const c = await EmailCampaign.findById(id).select("status").lean();
    if (!c) return bad("Campaign not found", 404);
    if (!["draft", "failed"].includes(c.status)) {
      return bad("Only drafts can be deleted. Sent and cancelled campaigns stay for their report.", 409, { code: "not_deletable" });
    }
    if (await EmailMessage.exists({ campaignId: id })) {
      return bad("This campaign has sent messages, so it is kept for its report.", 409, { code: "has_messages" });
    }
    const r = await EmailCampaign.deleteOne({ _id: id, status: { $in: ["draft", "failed"] } });
    if (!r.deletedCount) return bad("The campaign changed meanwhile. Reload the page.", 409);
    return ok({ ok: true });
  } catch (err) {
    return serverError(err, "delete");
  }
}
