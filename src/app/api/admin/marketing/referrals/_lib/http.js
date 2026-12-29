import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { rateLimit } from "@/lib/rateLimit";

// Shared helpers of the admin "Refer a Friend" routes (/api/admin/marketing/referrals).
// Same permissions as Coupons: promotions.view to look, promotions.manage to change anything
// (the program creates and switches off coupon codes).

export const VIEW_PERMISSION = "promotions.view";
export const MANAGE_PERMISSION = "promotions.manage";

export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function jsonError(error, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

/** { session } for a signed-in staff member holding `permission`, else { response } (401 / 403). */
export async function requireStaff(permission) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { response: jsonError("Unauthorized", 401) };
  if (!can(session.user, permission)) return { response: jsonError("You don't have permission to do this.", 403) };
  return { session };
}

/** The staff member as handed to the referral service (no secrets, only who did it). */
export function staffOf(session) {
  const u = session?.user || {};
  return { id: u.id ? String(u.id) : null, name: String(u.name || "").slice(0, 200), email: String(u.email || "").toLowerCase().slice(0, 254) };
}

/** Per-staff rate limit; returns a 429 response when used up, else null. */
export async function limit(session, bucket, max, windowSeconds, message) {
  const who = session?.user?.id || session?.user?.email || "staff";
  const r = await rateLimit(`referrals:${bucket}:${who}`, max, windowSeconds);
  return r.success ? null : jsonError(message || "Too many requests. Wait a moment and try again.", 429);
}

/** Parsed JSON object body (max `max` bytes) or throws a 400 / 413 error. */
export async function readJson(req, max = 100_000) {
  const raw = await req.text();
  if (raw.length > max) {
    const e = new Error("The request is too large.");
    e.status = 413;
    throw e;
  }
  let body;
  try {
    body = raw.trim() ? JSON.parse(raw) : null;
  } catch {
    throw badRequest("The request body must be a JSON object.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw badRequest("The request body must be a JSON object.");
  return body;
}

/** 4xx errors keep their (friendly) message; anything else is logged and returned as a generic 500. */
export function errorResponse(err, where) {
  const status = Number(err?.status) || (err?.name === "ValidationError" || err?.name === "CastError" ? 400 : 500);
  if (status >= 400 && status < 500) return jsonError(String(err.message || "Bad request").slice(0, 300), status);
  console.error(`[referrals admin:${where}]`, err?.name || "Error", err?.message || "");
  return jsonError("Something went wrong. Please try again.", 500);
}

/** "jo***@gmail.com": enough for the audit log to tell rows apart without storing the address. */
export function maskEmail(email) {
  const s = String(email || "");
  const at = s.indexOf("@");
  if (at < 1) return "***";
  return `${s.slice(0, Math.min(2, at))}***${s.slice(at)}`;
}
