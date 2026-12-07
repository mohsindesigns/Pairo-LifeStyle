// POST   /api/admin/marketing/campaigns/[id]/schedule  { scheduledAt: ISO string }  schedule (or reschedule)
// DELETE /api/admin/marketing/campaigns/[id]/schedule  unschedule (back to draft)
import { scheduleCampaign, unscheduleCampaign, publicCampaign } from "@/lib/marketing/campaigns";
import { guard, fromResult, ok, bad, readJson, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  const g = await guard("marketing.publish");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const body = await readJson(req);
  if (!body?.scheduledAt) return bad("scheduledAt is required (an ISO date-time)");
  try {
    const result = await scheduleCampaign(id, body.scheduledAt, { by: g.staffId });
    if (!result.ok) return fromResult(result);
    return ok({ ok: true, campaign: publicCampaign(result.campaign), recipients: result.recipients });
  } catch (err) {
    return serverError(err, "schedule");
  }
}

export async function DELETE(req, { params }) {
  const g = await guard("marketing.publish");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    const result = await unscheduleCampaign(id, { by: g.staffId });
    if (!result.ok) return fromResult(result);
    return ok({ ok: true, campaign: publicCampaign(result.campaign) });
  } catch (err) {
    return serverError(err, "unschedule");
  }
}
