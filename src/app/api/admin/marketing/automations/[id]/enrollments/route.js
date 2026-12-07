import { NextResponse } from "next/server";
import mongoose from "mongoose";
import AutomationEnrollment from "@/models/AutomationEnrollment";
import MarketingContact from "@/models/MarketingContact";
import { enrollContacts } from "@/lib/marketing/automations";
import { requireMarketing, errorResponse, readJson, HttpError, loadAutomation, isObjectId } from "../../_lib/server";

export const dynamic = "force-dynamic";

const STATUSES = ["active", "waiting", "completed", "exited", "failed"];
const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/admin/marketing/automations/[id]/enrollments?status=&stepId=&q=&page=&pageSize=
// status may also be "in_flow" (active + waiting).
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const automation = await loadAutomation(id);
    const sp = new URL(req.url).searchParams;
    const base = { automationId: automation._id };
    const filter = { ...base };
    const status = sp.get("status");
    if (status === "in_flow") filter.status = { $in: ["active", "waiting"] };
    else if (status && status !== "all") {
      if (!STATUSES.includes(status)) throw new HttpError("Unknown status filter.", 400);
      filter.status = status;
    }
    const stepId = sp.get("stepId");
    if (stepId) {
      filter.currentStepId = String(stepId).slice(0, 64);
      if (!filter.status) filter.status = { $in: ["active", "waiting"] };
    }
    const q = String(sp.get("q") || "").trim().toLowerCase().slice(0, 100);
    if (q) filter.email = { $regex: escapeRegex(q) };
    const pageSize = Math.min(100, Math.max(5, int(sp.get("pageSize"), 25)));
    const page = Math.min(10000, Math.max(1, int(sp.get("page"), 1)));

    const [rows, total, grouped] = await Promise.all([
      AutomationEnrollment.find(filter)
        .select("contactId email status currentStepId nextRunAt enrolledAt cycleStartedAt cycle exitReason exitedAt completedAt error source history")
        .slice("history", -1)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      AutomationEnrollment.countDocuments(filter),
      AutomationEnrollment.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);
    const contacts = await MarketingContact.find({ _id: { $in: rows.map((r) => r.contactId) } }).select("email firstName lastName status").lean();
    const byId = new Map(contacts.map((c) => [String(c._id), c]));
    const counts = { all: 0, in_flow: 0, active: 0, waiting: 0, completed: 0, exited: 0, failed: 0 };
    for (const g of grouped) {
      counts[g._id] = g.n;
      counts.all += g.n;
    }
    counts.in_flow = counts.active + counts.waiting;

    return NextResponse.json({
      enrollments: rows.map((r) => {
        const c = byId.get(String(r.contactId));
        return {
          _id: String(r._id),
          contactId: String(r.contactId),
          email: c?.email || r.email || "",
          name: [c?.firstName, c?.lastName].filter(Boolean).join(" "),
          contactStatus: c?.status || null,
          status: r.status,
          currentStepId: r.currentStepId,
          nextRunAt: r.nextRunAt,
          enrolledAt: r.enrolledAt,
          cycleStartedAt: r.cycleStartedAt,
          cycle: r.cycle || 1,
          exitReason: r.exitReason,
          endedAt: r.exitedAt || r.completedAt || null,
          error: r.error,
          source: r.source,
          last: r.history?.[r.history.length - 1] || null,
        };
      }),
      total,
      page,
      pageSize,
      counts,
    });
  } catch (e) {
    return errorResponse(e, "enrollments");
  }
}

// POST /api/admin/marketing/automations/[id]/enrollments   body: { listId } | { segmentId } | { contactIds: [] }
// Manually enrols people (consent rules of the flow apply). Needs marketing.publish: it sends email.
export async function POST(req, { params }) {
  const auth = await requireMarketing("publish");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const automation = await loadAutomation(id);
    const body = await readJson(req);
    const listId = body.listId ? String(body.listId) : null;
    const segmentId = body.segmentId ? String(body.segmentId) : null;
    const contactIds = Array.isArray(body.contactIds) ? body.contactIds.map(String).filter(isObjectId).slice(0, 5000) : null;
    if (listId && !isObjectId(listId)) throw new HttpError("Unknown list.", 400);
    if (segmentId && !isObjectId(segmentId)) throw new HttpError("Unknown segment.", 400);
    if (!listId && !segmentId && !contactIds?.length) throw new HttpError("Choose a list or a segment to enrol.", 400);
    if (automation.status !== "active") throw new HttpError("Activate the flow before enrolling people.", 409);
    if (listId || segmentId) {
      const exists = await mongoose.connection.collection("marketinglists").findOne({ _id: new mongoose.Types.ObjectId(listId || segmentId) }, { projection: { _id: 1 } });
      if (!exists) throw new HttpError("That list or segment no longer exists.", 404);
    }
    const result = await enrollContacts(automation._id, { listId, segmentId, contactIds });
    return NextResponse.json(result);
  } catch (e) {
    return errorResponse(e, "enrol");
  }
}
