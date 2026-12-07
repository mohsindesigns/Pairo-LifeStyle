import { NextResponse } from "next/server";
import { resolvePreferenceToken } from "@/lib/marketing/mailer";
import { unsubscribeContact, resubscribeContact, captureContact } from "@/lib/marketing/contacts";
import { isValidTokenShape } from "@/lib/marketing/tokens";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

// Email preferences for the person holding a link from one of our emails (no login: the token in
// the link identifies the message, and so the address).
// GET  ?t=<token>                                → { ok, maskedEmail, status, test }
// POST ?t=<token>  { action: "unsubscribe", reason? } | { action: "resubscribe" }

export const dynamic = "force-dynamic";

function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

function tokenError(reason) {
  return reason === "expired"
    ? json({ error: "This link has expired. Use the link in a more recent email from us.", reason: "expired" }, 410)
    : json({ error: "This link is not valid. It may have been copied incompletely.", reason: "invalid" }, 404);
}

function view(r, status) {
  return { ok: true, maskedEmail: r.maskedEmail, status: status || r.status, test: r.test };
}

export async function GET(req) {
  const token = new URL(req.url).searchParams.get("t") || "";
  if (!isValidTokenShape(token)) return tokenError("invalid");
  try {
    const r = await resolvePreferenceToken(token);
    if (!r.ok) return tokenError(r.reason);
    return json(view(r));
  } catch (err) {
    console.error("[marketing] preferences lookup failed:", err?.message || err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

export async function POST(req) {
  const token = new URL(req.url).searchParams.get("t") || "";
  if (!isValidTokenShape(token)) return tokenError("invalid");
  const rl = await rateLimit(`MKT_PREFS:${token}`, 10, 60);
  if (!rl.success) return json({ error: "Too many requests. Please try again in a minute." }, 429);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request body" }, 400);
  const { action } = body;
  if (action !== "unsubscribe" && action !== "resubscribe") return json({ error: 'action must be "unsubscribe" or "resubscribe"' }, 400);
  if (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.length > 300)) {
    return json({ error: "The reason must be text of at most 300 characters" }, 400);
  }

  try {
    const r = await resolvePreferenceToken(token);
    if (!r.ok) return tokenError(r.reason);
    if (r.test) {
      return json({ ...view(r), changed: false, message: "This was a test email, so nothing was changed." });
    }

    if (action === "unsubscribe") {
      const out = await unsubscribeContact(r.contact?._id || r.email, {
        reason: body.reason?.trim() || undefined,
        messageId: r.message._id,
        method: "preferences",
      });
      return json({ ...view(r, out.contact?.status || "unsubscribed"), changed: out.changed });
    }

    const ip = getClientIp(req) || undefined;
    const text = "Resubscribed on the email preferences page";
    if (r.contact) {
      const out = await resubscribeContact(r.contact._id, { method: "preferences", text, ip, messageId: r.message._id });
      return json({ ...view(r, out.contact?.status), changed: out.changed });
    }
    const cap = await captureContact({
      email: r.email,
      source: { type: "newsletter", label: "Email preferences page" },
      consent: { method: "preferences", text, ip },
    });
    return json({ ...view(r, cap.contact?.status), changed: cap.subscribed });
  } catch (err) {
    if (err?.status && err.status < 500) return json({ error: err.message }, err.status);
    console.error("[marketing] preferences update failed:", err?.message || err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
