// GET /api/admin/marketing/campaigns/[id]/recipients?filter=all|delivered|opened|not_opened|clicked|unsubscribed|failed|skipped|queued&q=&page=
import { campaignRecipients, RECIPIENT_FILTERS } from "@/lib/marketing/campaigns";
import { guard, ok, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const sp = new URL(req.url).searchParams;
  const filter = sp.get("filter") || "all";
  if (!RECIPIENT_FILTERS[filter]) return bad("Unknown recipient filter");
  try {
    return ok(await campaignRecipients(id, { filter, q: sp.get("q") || "", page: sp.get("page") || 1, pageSize: sp.get("pageSize") || 25 }));
  } catch (err) {
    return serverError(err, "recipients");
  }
}
