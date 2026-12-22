// Built-in scheduler for DHL courier pickups (src/lib/dhl/pickupTracking.js): marks a Live pickup as collected after
// DHL's first scan, and flags it when its window closes without one. Started once per server process from
// src/instrumentation.js. Most runs only read the database: DHL is asked about a pickup every half hour at most.

const INTERVAL_MS = 10 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 2 * 60 * 1000;

export function startDhlPickupScheduler() {
  const off = String(process.env.DISABLE_INTERNAL_SCHEDULER || '').toLowerCase();
  if (off === '1' || off === 'true') return false;
  if (globalThis.__pairoDhlPickupScheduler) return false; // already running in this process
  globalThis.__pairoDhlPickupScheduler = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { checkDhlPickups } = await import('./dhl/pickupTracking');
      const r = await checkDhlPickups();
      if (r.checked) console.log(`[Scheduler] DHL pickups: checked=${r.checked} collected=${r.collected} missed=${r.missed}${r.error ? ` error=${r.error}` : ''}`);
    } catch (err) {
      console.error('[Scheduler] DHL pickup check failed:', err && err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_RUN_DELAY_MS);
  const loop = setInterval(tick, INTERVAL_MS);
  if (first.unref) first.unref();
  if (loop.unref) loop.unref();
  console.log('[Scheduler] DHL pickup scheduler started (every 10 minutes)');
  return true;
}
