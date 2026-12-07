import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";

// Shared helpers for the email-builder APIs (render, products-lookup).

export function jsonError(error, status = 400, extra = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

export function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Staff session allowed to use the email builder (render, product lookup). It serves both the
 * Marketing screens (marketing.view / marketing.edit) and the cart reminder emails' editor under
 * Orders (orders.view / orders.update), so either set of permissions is enough.
 * Returns { session, staffId } or { response } (401 / 403) to return as-is.
 */
export async function requireMarketing(action) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) return { response: jsonError("Unauthorized", 401) };
  const allowed = action === "view"
    ? can(session.user, "orders.view") || can(session.user, "marketing.view")
    : can(session.user, "orders.update") || can(session.user, "marketing.edit");
  if (!allowed) return { response: jsonError("You don't have permission to do this.", 403) };
  await dbConnect();
  const staffId = mongoose.isValidObjectId(session.user.id) ? session.user.id : null;
  return { session, staffId };
}

/** Parsed JSON body (max `limit` bytes) or throws an Error with status 400/413. */
export async function readJson(req, limit = 1_000_000) {
  const raw = await req.text();
  if (raw.length > limit) {
    const e = new Error("The request is too large.");
    e.status = 413;
    throw e;
  }
  if (!raw.trim()) return {};
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
    return body;
  } catch {
    const e = new Error("The request body must be a JSON object.");
    e.status = 400;
    throw e;
  }
}

export function errorResponse(e, where) {
  if (e?.status && e.status >= 400 && e.status < 500) return jsonError(e.message, e.status);
  if (e?.name === "ValidationError" || e?.name === "CastError") return jsonError(e.message, 400);
  console.error(`[marketing:builder:${where}]`, e);
  return jsonError("Something went wrong. Please try again.", 500);
}

export function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

export const isObjectId = (v) => typeof v === "string" && /^[0-9a-f]{24}$/i.test(v);
