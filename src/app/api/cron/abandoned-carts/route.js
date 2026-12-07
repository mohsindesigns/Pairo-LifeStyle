import { NextResponse } from "next/server";
import { runAbandonedCartEmails } from "@/lib/cartReminders/run";

/**
 * One check of the abandoned-cart reminder emails (src/lib/cartReminders/engine.js). The server
 * already runs this itself every 5 minutes (src/lib/abandonedCartScheduler.js, started from
 * src/instrumentation.js), so a crontab entry is not required; this route stays as an optional
 * external trigger. Re-running it is always safe: runs never overlap, and each reminder is claimed
 * atomically per cart before it is sent, so nobody gets the same email twice.
 *
 * Gated by a shared secret: set CRON_SECRET and send it as the `x-cron-secret` header (or
 * `?secret=` query param).
 */
function isAuthorized(req) {
  const configuredSecret = process.env.CRON_SECRET;
  // Unlike some lighter-weight internal endpoints, this one is NOT left open when unconfigured —
  // it sends real customer emails and can create a live discount Promotion, so fail closed.
  if (!configuredSecret) return false;

  const { searchParams } = new URL(req.url);
  const headerSecret = req.headers.get("x-cron-secret");
  const queryServer = searchParams.get("secret");
  const provided = headerSecret || queryServer;

  return Boolean(provided) && provided === configuredSecret;
}

export async function POST(req) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const summary = await runAbandonedCartEmails({ trigger: "cron" });
    console.log(`[Cron] Cart reminders: scanned=${summary.scanned || 0} sent=${summary.sent || 0}`);
    return NextResponse.json({ success: true, ...summary });
  } catch (error) {
    console.error("[Cron] Cart reminders failed:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// Also accept GET so a simple `curl` crontab entry (no -X POST needed) works too.
export async function GET(req) {
  return POST(req);
}
