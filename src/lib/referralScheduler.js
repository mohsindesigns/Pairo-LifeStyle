// Built-in scheduler for "Refer a friend" (src/lib/referrals/service.js): every 15 minutes it sends the invites that
// are due, records referral orders, and rewards / cancels referrals from the friends' order status. Started once per
// server process from src/instrumentation.js. Everything it acts on lives in the database, so a restart never loses
// anything: the next scan picks it up.

const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

export function startReferralScheduler() {
  const off = String(process.env.DISABLE_INTERNAL_SCHEDULER || '').toLowerCase();
  if (off === '1' || off === 'true') return false;
  if (globalThis.__pairoReferralScheduler) return false; // already running in this process
  globalThis.__pairoReferralScheduler = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { runReferralScan } = await import('./referrals/service');
      const r = await runReferralScan();
      if (r.invitesSent || r.invitesFailed || r.rewardsIssued || r.cancelled) {
        console.log(`[Scheduler] Referrals: invites=${r.invitesSent} failed=${r.invitesFailed} rewards=${r.rewardsIssued} cancelled=${r.cancelled}`);
      }
    } catch (err) {
      console.error('[Scheduler] Referral scan failed:', err && err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, FIRST_RUN_DELAY_MS);
  const loop = setInterval(tick, INTERVAL_MS);
  if (first.unref) first.unref();
  if (loop.unref) loop.unref();
  console.log('[Scheduler] Referral scheduler started (every 15 minutes)');
  return true;
}
