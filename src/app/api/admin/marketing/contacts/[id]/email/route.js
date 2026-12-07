import { NextResponse } from "next/server";
import MarketingContact from "@/models/MarketingContact";
import { sendDirectEmail } from "@/lib/marketing/mailer";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { SUPPRESSED_STATUSES, CONTACT_STATUS_LABELS } from "@/lib/marketing/sources";
import { ERASED_REASON } from "@/lib/marketing/segments";
import { requireMarketing, errorResponse, jsonError, isObjectId } from "../../_lib/audience-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_HTML = 200 * 1024;

// POST /api/admin/marketing/contacts/[id]/email  { subject, html }
// A one-off email from an admin to this contact (EmailMessage kind "direct"), delivered right away
// through mailer.sendDirectEmail (sandbox / live rules apply). Allowed for not_subscribed contacts
// (it is a 1:1 email), refused for unsubscribed / bounced / complained ones.
export async function POST(req, { params }) {
  const auth = await requireMarketing("publish");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    if (!isObjectId(id)) return jsonError("Contact not found.", 404);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("The request body must be JSON.", 400);

    const subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim();
    if (!subject) return jsonError("Add a subject.", 400, { field: "subject" });
    if (subject.length > 200) return jsonError("The subject can be at most 200 characters.", 400, { field: "subject" });
    const rawHtml = String(body.html || "");
    if (Buffer.byteLength(rawHtml, "utf8") > MAX_HTML) return jsonError("The message is too long.", 400, { field: "html" });
    const html = sanitizeRichHtml(rawHtml).trim();
    const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    if (!text) return jsonError("Write a message.", 400, { field: "html" });

    const contact = await MarketingContact.findById(id).select("email status unsubscribeReason").lean();
    if (!contact || contact.unsubscribeReason === ERASED_REASON) return jsonError("Contact not found.", 404);
    if (SUPPRESSED_STATUSES.includes(contact.status)) {
      return jsonError(`This contact is ${CONTACT_STATUS_LABELS[contact.status].toLowerCase()}, so they can't be emailed from here.`, 409, { code: "suppressed" });
    }

    // -> { ok, status, sandbox, messageId, skipReason?, error? }; throws 4xx (with .code) for refusals
    // A plain readable letter wrapper (the composer's HTML is bare paragraphs).
    const letter = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1d2327;max-width:600px">${html}</div>`;
    const r = await sendDirectEmail({ contactId: id, subject, html: letter, staffId: auth.staffId });
    const message = { _id: r?.messageId ? String(r.messageId) : undefined, status: r?.status, sandbox: !!r?.sandbox, skipReason: r?.skipReason, error: r?.error };
    if (r?.status === "failed") return jsonError(r.error || "The email could not be sent.", 502, { message });
    if (r?.status === "skipped") return jsonError(`The email was not sent (${String(r.skipReason || "skipped").replace(/_/g, " ")}).`, 409, { message });
    return NextResponse.json({ success: true, message });
  } catch (e) {
    if (e?.status && e.status >= 400 && e.status < 500) return jsonError(e.message, e.status, e.code ? { code: e.code } : {});
    return errorResponse(e, "contacts.email");
  }
}
