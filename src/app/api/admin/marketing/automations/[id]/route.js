import { NextResponse } from "next/server";
import EmailAutomation from "@/models/EmailAutomation";
import AutomationEnrollment from "@/models/AutomationEnrollment";
import MarketingList from "@/models/MarketingList";
import MarketingContact from "@/models/MarketingContact";
import EmailMessage from "@/models/EmailMessage";
import { validateFlow, computeStepRedirects } from "@/components/admin/marketing/automations/flow-model";
import { applyStepRemovals } from "@/lib/marketing/automations";
import {
  requireMarketing,
  errorResponse,
  readJson,
  HttpError,
  loadAutomation,
  cleanTrigger,
  cleanSteps,
  structuralErrors,
  computeStats,
  computeStepStats,
  serializeFull,
  userCan,
  jsonError,
} from "../_lib/server";

export const dynamic = "force-dynamic";

const MAX_REDIRECTS = 300;

async function pickerData() {
  const [lists, tags] = await Promise.all([
    MarketingList.find({}).select("name type contactCount color").sort({ name: 1 }).limit(500).lean().catch(() => []),
    MarketingContact.aggregate([
      { $match: { "tags.0": { $exists: true } } },
      { $unwind: "$tags" },
      { $group: { _id: "$tags", n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 300 },
    ]).catch(() => []),
  ]);
  return {
    lists: lists.map((l) => ({ _id: String(l._id), name: l.name, type: l.type, contactCount: l.contactCount || 0, color: l.color || null })),
    tags: tags.map((t) => ({ tag: t._id, count: t.n })),
  };
}

// GET /api/admin/marketing/automations/[id]
// -> { automation, validation, stats, stepStats, lists, tags, permissions }
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await loadAutomation(id);
    if (new URL(req.url).searchParams.get("only") === "stats") {
      const [statsMap, stepStats] = await Promise.all([computeStats([doc._id]), computeStepStats(doc._id)]);
      return NextResponse.json({ status: doc.status, version: doc.version || 1, stats: statsMap.get(String(doc._id)), stepStats });
    }
    const [statsMap, stepStats, pickers] = await Promise.all([computeStats([doc._id]), computeStepStats(doc._id), pickerData()]);
    return NextResponse.json({
      automation: serializeFull(doc),
      validation: validateFlow(doc),
      stats: statsMap.get(String(doc._id)),
      stepStats,
      ...pickers,
      permissions: {
        edit: userCan(auth.session, "edit"),
        publish: userCan(auth.session, "publish"),
        delete: userCan(auth.session, "delete"),
      },
    });
  } catch (e) {
    return errorResponse(e, "get");
  }
}

// PUT /api/admin/marketing/automations/[id]
// body: { version, name?, description?, trigger?, steps?, consentMode?, reEnroll?, goal? }
// Saving a live flow requires it to stay valid. People sitting on deleted steps are moved on.
export async function PUT(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const body = await readJson(req);
    const current = await loadAutomation(id);
    const currentVersion = current.version ?? null;
    if (body.version != null && Number(body.version) !== Number(current.version || 1)) {
      throw new HttpError("Someone else saved this flow while you were editing. Reload to see their changes.", 409, { conflict: true });
    }

    const patch = {};
    if ("name" in body) {
      const name = String(body.name || "").trim().slice(0, 120);
      if (!name) throw new HttpError("Give the flow a name.", 400);
      patch.name = name;
    }
    if ("description" in body) patch.description = String(body.description || "").trim().slice(0, 500);
    if ("trigger" in body) patch.trigger = cleanTrigger(body.trigger);
    if ("steps" in body) patch.steps = cleanSteps(body.steps);
    if ("consentMode" in body) {
      if (!["opted_in", "all_eligible"].includes(body.consentMode)) throw new HttpError("Unknown consent mode.", 400);
      patch.consentMode = body.consentMode;
    }
    if ("reEnroll" in body) {
      if (!["never", "after_exit"].includes(body.reEnroll)) throw new HttpError("Unknown re-entry option.", 400);
      patch.reEnroll = body.reEnroll;
    }
    if ("goal" in body) {
      if (!["none", "order_placed"].includes(body.goal)) throw new HttpError("Unknown goal.", 400);
      patch.goal = body.goal;
    }

    const next = { ...current, ...patch };
    const validation = validateFlow(next);
    const broken = structuralErrors(validation);
    if (broken.length) return jsonError(broken[0].message, 400, { issues: broken });
    if (current.status === "active" && !validation.ok) {
      return jsonError("This flow is live, so it has to stay complete. Fix the highlighted steps or pause the flow first.", 400, { issues: validation.errors });
    }

    let redirects = {};
    let stepRedirects = current.stepRedirects || {};
    if (patch.steps) {
      redirects = computeStepRedirects(current.steps || [], patch.steps);
      const merged = {};
      for (const [k, v] of Object.entries(stepRedirects)) merged[k] = v && Object.prototype.hasOwnProperty.call(redirects, v) ? redirects[v] : v;
      Object.assign(merged, redirects);
      const alive = new Set(patch.steps.map((s) => s.id));
      for (const k of Object.keys(merged)) if (alive.has(k)) delete merged[k];
      const keys = Object.keys(merged);
      stepRedirects = Object.fromEntries(keys.slice(Math.max(0, keys.length - MAX_REDIRECTS)).map((k) => [k, merged[k]]));
    }

    const updated = await EmailAutomation.findOneAndUpdate(
      { _id: current._id, version: currentVersion },
      { $set: { ...patch, stepRedirects, updatedBy: auth.staffId }, $inc: { version: 1 } },
      { returnDocument: "after", runValidators: true }
    ).lean();
    if (!updated) throw new HttpError("Someone else saved this flow while you were editing. Reload to see their changes.", 409, { conflict: true });

    const removal = await applyStepRemovals(updated._id, redirects);
    return NextResponse.json({ automation: serializeFull(updated), validation: validateFlow(updated), removal });
  } catch (e) {
    return errorResponse(e, "update");
  }
}

// DELETE /api/admin/marketing/automations/[id]   (not while active; the email log keeps its messages)
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("delete");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const doc = await loadAutomation(id);
    if (doc.status === "active") throw new HttpError("Pause this flow before deleting it.", 409);
    const enr = await AutomationEnrollment.find({ automationId: doc._id }).select("_id").lean();
    if (enr.length) {
      await EmailMessage.updateMany(
        { enrollmentId: { $in: enr.map((e) => e._id) }, status: "queued" },
        { $set: { status: "skipped", skipReason: "automation_deleted" } }
      );
    }
    await AutomationEnrollment.deleteMany({ automationId: doc._id });
    await EmailAutomation.deleteOne({ _id: doc._id });
    return NextResponse.json({ ok: true, removedEnrollments: enr.length });
  } catch (e) {
    return errorResponse(e, "delete");
  }
}
