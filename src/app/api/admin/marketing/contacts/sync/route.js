import { NextResponse } from "next/server";
import { syncAllContacts } from "@/lib/marketing/sync";
import { logAction } from "@/lib/audit";
import * as marketingSettings from "@/lib/marketing/settings";
import { requireMarketing, errorResponse } from "../_lib/audience-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST /api/admin/marketing/contacts/sync -> backfill contacts from every source (orders, customers,
// newsletter, forms...). Idempotent: running it again only adds what is new. Returns the counts
// syncAllContacts() reports (per category).
export async function POST(req) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const started = Date.now();
    const result = await syncAllContacts();
    const ms = Date.now() - started;
    await logAction(req, auth.session, "SYNC_MARKETING_CONTACTS", "marketing", { message: "Contacts synced from all sources", ms });
    // markSyncRun (core-a) records when the backfill last ran, if that helper exists
    if (typeof marketingSettings.markSyncRun === "function") {
      try {
        await marketingSettings.markSyncRun(result);
      } catch (err) {
        console.error("[marketing:contacts.sync] markSyncRun failed:", err?.message || err);
      }
    }
    const created = result?.totals?.created ?? 0;
    const updated = result?.totals?.updated ?? 0;
    // { counts: { created, updated } } is what the overview's sync button reads; the full report is in result
    return NextResponse.json({ success: true, ms, counts: { created, updated }, created, updated, result: result ?? {} });
  } catch (e) {
    return errorResponse(e, "contacts.sync");
  }
}
