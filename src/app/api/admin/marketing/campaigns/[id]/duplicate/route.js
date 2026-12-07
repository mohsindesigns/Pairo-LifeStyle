// POST /api/admin/marketing/campaigns/[id]/duplicate  → a new draft with the same content and audience
import { duplicateCampaign, publicCampaign } from "@/lib/marketing/campaigns";
import { guard, fromResult, ok, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  const g = await guard("marketing.create");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    const result = await duplicateCampaign(id, { by: g.staffId });
    if (!result.ok) return fromResult(result);
    return ok({ ok: true, campaign: publicCampaign(result.campaign) }, 201);
  } catch (err) {
    return serverError(err, "duplicate");
  }
}
