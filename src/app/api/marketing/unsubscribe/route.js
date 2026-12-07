import { NextResponse } from "next/server";
import { resolvePreferenceToken } from "@/lib/marketing/mailer";
import { unsubscribeContact } from "@/lib/marketing/contacts";
import { isValidTokenShape } from "@/lib/marketing/tokens";
import { rateLimit } from "@/lib/rateLimit";

// List-Unsubscribe target.
// POST /api/marketing/unsubscribe?t=<token>  RFC 8058 one-click (mail providers POST
//   "List-Unsubscribe=One-Click"); also used by the preferences page. Unsubscribes immediately.
// GET  /api/marketing/unsubscribe?t=<token>  a person clicking the link: 303 to the preferences page
//   with the unsubscribe confirmation open. GET never changes anything, so link scanners that
//   prefetch URLs cannot unsubscribe anyone.

export const dynamic = "force-dynamic";

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

async function readBody(req) {
  try {
    const raw = (await req.text()).slice(0, 10_000);
    if (!raw) return {};
    const type = req.headers.get("content-type") || "";
    if (type.includes("application/json")) {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    }
    return Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return {};
  }
}

export async function POST(req) {
  const token = new URL(req.url).searchParams.get("t") || "";
  if (!isValidTokenShape(token)) return json({ error: "This unsubscribe link is not valid." }, 404);
  // Keyed on the token, not the IP: providers send one-click requests from shared server IPs.
  const rl = await rateLimit(`MKT_UNSUB:${token}`, 10, 60);
  if (!rl.success) return json({ error: "Too many requests. Please try again in a minute." }, 429);

  try {
    const r = await resolvePreferenceToken(token);
    if (!r.ok) {
      return r.reason === "expired"
        ? json({ error: "This unsubscribe link has expired. Use the link in a more recent email, or contact us." }, 410)
        : json({ error: "This unsubscribe link is not valid." }, 404);
    }
    if (r.test) return json({ ok: true, test: true, status: r.status, changed: false, message: "This was a test email, so nothing was changed." });

    const body = await readBody(req);
    const oneClick = body["List-Unsubscribe"] === "One-Click";
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : undefined;
    const out = await unsubscribeContact(r.contact?._id || r.email, {
      reason: reason || undefined,
      messageId: r.message._id,
      method: oneClick ? "one_click" : "link",
    });
    return json({ ok: true, status: out.contact?.status || "unsubscribed", changed: out.changed });
  } catch (err) {
    console.error("[marketing] unsubscribe failed:", err?.message || err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

export async function GET(req) {
  const token = new URL(req.url).searchParams.get("t") || "";
  const target = new URL("/email-preferences", req.url);
  if (token) target.searchParams.set("t", token.slice(0, 64));
  target.searchParams.set("action", "unsubscribe");
  return new Response(null, {
    status: 303,
    headers: { Location: target.toString(), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" },
  });
}
