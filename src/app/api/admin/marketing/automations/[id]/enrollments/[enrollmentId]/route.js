import { NextResponse } from "next/server";
import AutomationEnrollment from "@/models/AutomationEnrollment";
import MarketingContact from "@/models/MarketingContact";
import EmailMessage from "@/models/EmailMessage";
import { removeEnrollment } from "@/lib/marketing/automations";
import { requireMarketing, errorResponse, HttpError, isObjectId } from "../../../_lib/server";

export const dynamic = "force-dynamic";

async function loadEnrollment(id, enrollmentId) {
  if (!isObjectId(id) || !isObjectId(enrollmentId)) throw new HttpError("Enrollment not found", 404);
  const enr = await AutomationEnrollment.findOne({ _id: enrollmentId, automationId: id }).lean();
  if (!enr) throw new HttpError("Enrollment not found", 404);
  return enr;
}

// GET /api/admin/marketing/automations/[id]/enrollments/[enrollmentId]
// -> { enrollment (with full history), contact, messages }
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id, enrollmentId } = await params;
    const enr = await loadEnrollment(id, enrollmentId);
    const [contact, messages] = await Promise.all([
      MarketingContact.findById(enr.contactId).select("email firstName lastName status tags sources.type stats.orders stats.lastOrderAt").lean(),
      EmailMessage.find({ enrollmentId: enr._id })
        .select("stepId subject status skipReason error sentAt openedAt clickedAt openCount clickCount sandbox createdAt")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);
    return NextResponse.json({
      enrollment: {
        _id: String(enr._id),
        status: enr.status,
        currentStepId: enr.currentStepId,
        nextRunAt: enr.nextRunAt,
        enrolledAt: enr.enrolledAt,
        cycleStartedAt: enr.cycleStartedAt,
        cycle: enr.cycle || 1,
        source: enr.source,
        exitReason: enr.exitReason,
        exitedAt: enr.exitedAt,
        completedAt: enr.completedAt,
        error: enr.error,
        history: [...(enr.history || [])].reverse(),
        context: { cart: enr.context?.cart || null, order: enr.context?.order || null, wait: enr.context?.wait || null },
      },
      contact: contact
        ? {
            _id: String(contact._id),
            email: contact.email,
            name: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
            status: contact.status,
            tags: contact.tags || [],
            categories: [...new Set((contact.sources || []).map((s) => s.type))],
            orders: contact.stats?.orders || 0,
          }
        : null,
      messages: messages.map((m) => ({ ...m, _id: String(m._id) })),
    });
  } catch (e) {
    return errorResponse(e, "enrollment");
  }
}

// DELETE /api/admin/marketing/automations/[id]/enrollments/[enrollmentId]  -> removes the person from the flow
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id, enrollmentId } = await params;
    const enr = await loadEnrollment(id, enrollmentId);
    if (!["active", "waiting"].includes(enr.status)) throw new HttpError("This person is no longer in the flow.", 409);
    const updated = await removeEnrollment(enr._id);
    if (!updated) throw new HttpError("This person is no longer in the flow.", 409);
    return NextResponse.json({ ok: true, status: updated.status });
  } catch (e) {
    return errorResponse(e, "remove-enrollment");
  }
}
