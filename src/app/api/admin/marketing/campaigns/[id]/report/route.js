// GET /api/admin/marketing/campaigns/[id]/report?tz=Europe/London&filter=opened&page=1&q=
// KPIs, sending progress, opens/clicks timeline, link performance, top domains and one page of recipients.
import { campaignReport } from "@/lib/marketing/campaigns";
import { guard, fromResult, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const sp = new URL(req.url).searchParams;
  try {
    const result = await campaignReport(id, {
      tz: sp.get("tz") || "UTC",
      recipients: { filter: sp.get("filter") || "all", q: sp.get("q") || "", page: sp.get("page") || 1, pageSize: sp.get("pageSize") || 25 },
    });
    return fromResult(result);
  } catch (err) {
    return serverError(err, "report");
  }
}
