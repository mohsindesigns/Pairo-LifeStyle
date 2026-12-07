// POST /api/admin/marketing/campaigns/[id]/cancel
//   sending   → stop: remaining queued messages are skipped, the campaign becomes "cancelled"
//   scheduled → unschedule: back to draft
import { stopCampaign } from "@/lib/marketing/campaigns";
import { guard, fromResult, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  const g = await guard("marketing.publish");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    const result = await stopCampaign(id, { by: g.staffId });
    if (result.ok && result.campaign) result.campaign = JSON.parse(JSON.stringify(result.campaign));
    return fromResult(result);
  } catch (err) {
    return serverError(err, "cancel");
  }
}
