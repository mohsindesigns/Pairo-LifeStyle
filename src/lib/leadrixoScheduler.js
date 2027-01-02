// Sends new sales and refunds to Leadrixo (src/lib/leadrixoOrders.js). Started once per server process from
// src/instrumentation.js; does nothing unless LEADRIXO_WEBHOOK_URL is set. What was sent is kept in the database, so a
// restart or deploy never loses or repeats an order.

const INTERVAL_MS = 2 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;
const RECENT_MS = 2 * 24 * 60 * 60 * 1000;
const FULL_SCAN_EVERY_MS = 6 * 60 * 60 * 1000;

export function startLeadrixoScheduler() {
  const off = String(process.env.DISABLE_INTERNAL_SCHEDULER || "").toLowerCase();
  if (off === "1" || off === "true") return false;
  if (!process.env.LEADRIXO_WEBHOOK_URL) return false;
  if (globalThis.__pairoLeadrixoScheduler) return false; // already running in this process
  globalThis.__pairoLeadrixoScheduler = true;

  let running = false;
  let lastFullScan = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { syncLeadrixoOrders, leadrixoWebhookUrl } = await import("./leadrixoOrders");
      if (!leadrixoWebhookUrl()) return console.error("[Scheduler] LEADRIXO_WEBHOOK_URL is not a valid https address; orders are not sent.");
      // Every order on the first run and every 6 hours, recently changed ones in between.
      const full = Date.now() - lastFullScan >= FULL_SCAN_EVERY_MS;
      const r = await syncLeadrixoOrders({ since: full ? null : new Date(Date.now() - RECENT_MS) });
      if (full && !r.more && !r.failed) lastFullScan = Date.now();
      if (r.sent || r.failed) console.log(`[Scheduler] Leadrixo orders: sent=${r.sent} failed=${r.failed}`);
    } catch (err) {
      console.error("[Scheduler] Leadrixo order scan failed:", err && err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_RUN_DELAY_MS);
  const loop = setInterval(tick, INTERVAL_MS);
  if (first.unref) first.unref();
  if (loop.unref) loop.unref();
  console.log("[Scheduler] Leadrixo order scheduler started (every 2 minutes)");
  return true;
}
