import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";

// Shared helpers for the email-builder APIs (templates, render, test-send, products-lookup).

export function jsonError(error, status = 400, extra = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

export function json(body, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Staff session + `marketing.<action>` permission.
 * Returns { session, staffId } or { response } (401 / 403) to return as-is.
 */
export async function requireMarketing(action) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user?.isStaff) return { response: jsonError("Unauthorized", 401) };
  if (!can(session.user, `marketing.${action}`)) return { response: jsonError("You don't have permission to do this.", 403) };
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

/**
 * Validates the editable fields of a template payload. Returns a $set object.
 * Only the keys present in `body` are validated and returned (partial updates).
 */
export function templateFields(body, { requireName = false } = {}) {
  const set = {};
  const str = (key, max, label) => {
    if (!(key in body)) return;
    const v = body[key];
    if (v !== null && v !== undefined && typeof v !== "string") throw badRequest(`${label} must be text.`);
    const s = String(v ?? "").trim();
    if (s.length > max) throw badRequest(`${label} must be at most ${max} characters.`);
    set[key] = s;
  };
  str("name", 120, "Name");
  str("subject", 200, "Subject");
  str("preheader", 250, "Preview text");
  str("description", 400, "Description");
  if (requireName && !set.name) throw badRequest("Give the template a name.");
  if ("name" in set && !set.name) throw badRequest("The name cannot be empty.");
  if ("category" in body) {
    if (!["campaign", "automation"].includes(body.category)) throw badRequest('Category must be "campaign" or "automation".');
    set.category = body.category;
  }
  if ("blocks" in body) {
    if (!Array.isArray(body.blocks)) throw badRequest("Blocks must be a list.");
    if (body.blocks.length > 200) throw badRequest("An email can have at most 200 blocks.");
    if (JSON.stringify(body.blocks).length > 500_000) throw badRequest("This email is too large to save.");
    set.blocks = body.blocks;
  }
  if ("design" in body) {
    if (!body.design || typeof body.design !== "object" || Array.isArray(body.design)) throw badRequest("Design must be an object.");
    set.design = body.design;
  }
  if ("thumbnail" in body) {
    const t = String(body.thumbnail ?? "");
    if (t.length > 300_000) throw badRequest("The thumbnail is too large.");
    if (t && !/^(data:image\/(png|jpeg|webp);base64,|\/|https?:\/\/)/i.test(t)) throw badRequest("The thumbnail must be an image URL or data URL.");
    set.thumbnail = t;
  }
  return set;
}
