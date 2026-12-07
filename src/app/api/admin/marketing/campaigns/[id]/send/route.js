// POST /api/admin/marketing/campaigns/[id]/send  send now (draft, or a scheduled campaign ahead of time)
// The engine's atomic claim makes repeated or concurrent calls safe: only one starts the campaign,
// the others get 409. Delivery is then drained by the marketing tick; we kick one batch right away.
import { after } from "next/server";
import { startCampaign } from "@/lib/marketing/campaigns";
import { processQueue } from "@/lib/marketing/queue";
import { guard, fromResult, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req, { params }) {
  const g = await guard("marketing.publish");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  try {
    const result = await startCampaign(id, { immediate: true, deadlineMs: 45000, by: g.staffId });
    if (result.ok) {
      after(async () => {
        try { await processQueue({ limit: 50, deadlineMs: 8000 }); } catch (err) { console.error("[campaigns] kick queue:", err); }
      });
    }
    return fromResult(result);
  } catch (err) {
    return serverError(err, "send");
  }
}
