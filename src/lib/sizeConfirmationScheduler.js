// Built-in scheduler for the automatic size confirmation email (src/lib/sizeConfirmationService.js). New orders only
// get a due time stored on them (30 minutes later by default); this sends the ones that are due. Started once per
// server process from src/instrumentation.js. The due time lives in the database, so a restart or deploy never drops
// a pending email: the next scan after the server is back sends it.

const INTERVAL_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 30 * 1000;

export function startSizeConfirmationScheduler() {
  const off = String(process.env.DISABLE_INTERNAL_SCHEDULER || '').toLowerCase();
  if (off === '1' || off === 'true') return false;
  if (globalThis.__pairoSizeConfirmationScheduler) return false; // already running in this process
  globalThis.__pairoSizeConfirmationScheduler = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { sendDueSizeConfirmations } = await import('./sizeConfirmationService');
      const r = await sendDueSizeConfirmations();
      if (r.due) console.log(`[Scheduler] Size confirmations: due=${r.due} sent=${r.sent} skipped=${r.skipped} failed=${r.failed}`);
    } catch (err) {
      console.error('[Scheduler] Size confirmation scan failed:', err && err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_RUN_DELAY_MS);
  const loop = setInterval(tick, INTERVAL_MS);
  if (first.unref) first.unref();
  if (loop.unref) loop.unref();
  console.log('[Scheduler] Size confirmation scheduler started (every minute)');
  return true;
}
