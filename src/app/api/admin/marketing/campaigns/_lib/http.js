// Shared helpers for the campaign API routes: staff session + marketing permission, JSON replies.
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";

const NO_STORE = { "Cache-Control": "no-store" };

/** → { session, staffId } or { res } (a 401/403 response to return as is). */
export async function guard(permission) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { res: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE }) };
  if (permission && !can(session.user, permission)) {
    return { res: NextResponse.json({ error: `Forbidden: your role needs the "${permission}" permission.` }, { status: 403, headers: NO_STORE }) };
  }
  const staffId = mongoose.isValidObjectId(session.user.id) ? session.user.id : undefined;
  return { session, staffId, user: session.user };
}

export function ok(data, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function bad(message, status = 400, extra = {}) {
  return NextResponse.json({ error: message, ...extra }, { status, headers: NO_STORE });
}

/** Map an engine result ({ ok } or { ok: false, code, error, status }) to a response. */
export function fromResult(result, okStatus = 200) {
  if (result?.ok) return ok(result, okStatus);
  const extra = {};
  if (result?.code) extra.code = result.code;
  if (result?.readiness) extra.readiness = result.readiness;
  return bad(result?.error || "Request failed", result?.status || 400, extra);
}

export async function readJson(req) {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

export async function idFrom(params) {
  const { id } = await params;
  return mongoose.isValidObjectId(id) ? String(id) : null;
}

export function serverError(err, where) {
  console.error(`[campaigns api] ${where}:`, err);
  return bad(err?.status === 400 ? err.message : "Something went wrong. Please try again.", err?.status === 400 ? 400 : 500);
}
