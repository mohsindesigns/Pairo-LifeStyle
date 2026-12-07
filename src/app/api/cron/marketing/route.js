import crypto from "crypto";
import { NextResponse } from "next/server";
import { runMarketingTick } from "@/lib/marketing/queue";

// GET /api/cron/marketing: an optional external trigger for the marketing heartbeat. The server
// already runs it every minute itself (src/lib/marketingScheduler.js, started from
// src/instrumentation.js), and the admin poller runs it while the dashboard is open. Auth: `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends) or `x-cron-secret`.
// Fails closed when CRON_SECRET is not configured. Runs ticks back to back for up to ~50 s.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const header = req.headers.get("x-cron-secret") || "";
  return (bearer && safeEqual(bearer, secret)) || (header && safeEqual(header, secret));
}

async function run(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const started = Date.now();
  const ticks = [];
  try {
    while (Date.now() - started < 42_000 && ticks.length < 6) {
      const r = await runMarketingTick({ deadlineMs: 8000 });
      ticks.push(r);
      if (r.skipped) break;
      const q = r.queue || {};
      const q2 = r.queueAfterAutomations || {};
      const moved = (q.claimed || 0) + (q2.claimed || 0);
      // Stop when there is nothing left to do now, or the per-minute rate is used up.
      if (!moved || q.rateLimited || q2.rateLimited || q.blocker) break;
    }
    const sum = (k) => ticks.reduce((n, t) => n + (t.queue?.[k] || 0) + (t.queueAfterAutomations?.[k] || 0), 0);
    console.log(`[Cron] marketing: ticks=${ticks.length} sent=${sum("sent")} failed=${sum("failed")} skipped=${sum("skipped")}`);
    return NextResponse.json({
      ok: true,
      ticks: ticks.length,
      sent: sum("sent"),
      failed: sum("failed"),
      skipped: sum("skipped"),
      retried: sum("retried"),
      ms: Date.now() - started,
      last: ticks[ticks.length - 1] || null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[Cron] marketing tick failed:", err);
    return NextResponse.json({ ok: false, error: "The marketing tick failed. Check the server log." }, { status: 500 });
  }
}

export async function GET(req) {
  return run(req);
}

export async function POST(req) {
  return run(req);
}
