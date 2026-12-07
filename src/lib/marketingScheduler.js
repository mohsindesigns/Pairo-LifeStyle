// Built-in scheduler for email marketing (src/lib/marketing/queue.js): sends scheduled campaigns,
// works through the send queue and moves automation flows along. Started once per server process
// from src/instrumentation.js, next to the abandoned-cart scheduler. Safe with several processes or
// an external cron calling /api/cron/marketing too: each tick takes a lock in the database first.

const INTERVAL_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

export function startMarketingScheduler() {
  const off = String(process.env.DISABLE_INTERNAL_SCHEDULER || '').toLowerCase();
  if (off === '1' || off === 'true') return false;
  if (globalThis.__pairoMarketingScheduler) return false; // already running in this process
  globalThis.__pairoMarketingScheduler = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { runMarketingTick } = await import('./marketing/queue');
      const r = await runMarketingTick({ deadlineMs: 25_000 });
      const sent = r?.queue?.sent || 0;
      if (sent || r?.errors?.length) console.log(`[Scheduler] Marketing: sent=${sent} errors=${r?.errors?.length || 0}`);
    } catch (err) {
      console.error('[Scheduler] Marketing tick failed:', err && err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_RUN_DELAY_MS);
  const loop = setInterval(tick, INTERVAL_MS);
  if (first.unref) first.unref();
  if (loop.unref) loop.unref();
  console.log('[Scheduler] Email marketing scheduler started (every minute)');
  return true;
}
