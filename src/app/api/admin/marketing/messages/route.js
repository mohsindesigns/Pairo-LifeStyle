import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import EmailMessage from "@/models/EmailMessage";
import { MESSAGE_KINDS, MESSAGE_STATUSES } from "@/lib/marketing/sources";

// GET /api/admin/marketing/messages: the email log (every marketing, direct, test and
// transactional email). Filters: kind, status, to (contains), q (subject / label / recipient
// contains), campaignId, automationId, contactId, from / until (ISO dates). Pagination: page
// (from 1), pageSize (1-100, default 25). counts=1 adds totals per status and per kind for the
// other filters. Never returns the HTML body or the message token (see /messages/[id]).

export const dynamic = "force-dynamic";

const LIST_FIELDS = "kind campaignId automationId contactId to subject label status skipReason error attempts scheduledFor sentAt sandbox openedAt openCount clickedAt clickCount unsubscribedAt bouncedAt createdAt updatedAt";

function bad(message) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "marketing.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const filter = {};

  const kind = sp.get("kind");
  if (kind && kind !== "all") {
    const kinds = kind.split(",").map((k) => k.trim()).filter(Boolean);
    if (kinds.some((k) => !MESSAGE_KINDS.includes(k))) return bad(`kind must be one of: ${MESSAGE_KINDS.join(", ")}`);
    filter.kind = kinds.length === 1 ? kinds[0] : { $in: kinds };
  }
  const status = sp.get("status");
  if (status && status !== "all") {
    const statuses = status.split(",").map((s) => s.trim()).filter(Boolean);
    if (statuses.some((s) => !MESSAGE_STATUSES.includes(s))) return bad(`status must be one of: ${MESSAGE_STATUSES.join(", ")}`);
    filter.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
  }
  for (const key of ["campaignId", "automationId", "contactId"]) {
    const v = sp.get(key);
    if (!v) continue;
    if (!/^[a-f0-9]{24}$/i.test(v)) return bad(`${key} is not a valid id`);
    filter[key] = new mongoose.Types.ObjectId(v);
  }
  const to = (sp.get("to") || "").trim().toLowerCase();
  if (to) {
    if (to.length > 120) return bad("to is too long");
    filter.to = { $regex: escapeRegex(to) };
  }
  const q = (sp.get("q") || "").trim();
  if (q) {
    if (q.length > 120) return bad("q is too long");
    const rx = { $regex: escapeRegex(q), $options: "i" };
    filter.$or = [{ subject: rx }, { label: rx }, { to: { $regex: escapeRegex(q.toLowerCase()) } }];
  }
  const range = {};
  for (const [param, op] of [["from", "$gte"], ["until", "$lte"]]) {
    const v = sp.get(param);
    if (!v) continue;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return bad(`${param} is not a valid date`);
    range[op] = d;
  }
  if (Object.keys(range).length) filter.createdAt = range;

  const page = Math.max(1, Math.min(10_000, parseInt(sp.get("page") || "1", 10) || 1));
  const pageSize = Math.max(1, Math.min(100, parseInt(sp.get("pageSize") || "25", 10) || 25));

  try {
    await dbConnect();
    const [rows, total] = await Promise.all([
      EmailMessage.find(filter).select(LIST_FIELDS).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      EmailMessage.countDocuments(filter),
    ]);

    let counts;
    if (sp.get("counts") === "1") {
      const withoutStatus = { ...filter };
      delete withoutStatus.status;
      const withoutKind = { ...filter };
      delete withoutKind.kind;
      const [byStatus, byKind] = await Promise.all([
        Promise.all(MESSAGE_STATUSES.map((s) => EmailMessage.countDocuments({ ...withoutStatus, status: s }))),
        Promise.all(MESSAGE_KINDS.map((k) => EmailMessage.countDocuments({ ...withoutKind, kind: k }))),
      ]);
      counts = {
        status: Object.fromEntries(MESSAGE_STATUSES.map((s, i) => [s, byStatus[i]])),
        kind: Object.fromEntries(MESSAGE_KINDS.map((k, i) => [k, byKind[i]])),
      };
    }

    return NextResponse.json(
      { messages: rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), ...(counts ? { counts } : {}) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[marketing] messages list failed:", err);
    return NextResponse.json({ error: "Could not load the email log" }, { status: 500 });
  }
}
