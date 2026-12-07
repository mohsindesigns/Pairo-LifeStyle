// POST /api/admin/marketing/campaigns/[id]/test  { to: "a@x.com" | ["a@x.com", ...] }
// Sends the campaign as "[Test] subject" to up to 5 addresses (simulated in sandbox) and records it
// for the review checklist.
import { sendCampaignTest } from "@/lib/marketing/campaigns";
import { guard, fromResult, bad, readJson, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  const g = await guard("marketing.edit");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const body = await readJson(req);
  if (!body?.to) return bad("Enter an email address for the test.");
  try {
    return fromResult(await sendCampaignTest(id, body.to, { by: g.staffId }));
  } catch (err) {
    return serverError(err, "test send");
  }
}
