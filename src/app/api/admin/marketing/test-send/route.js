import { renderEmail } from "@/lib/marketing/render";
import { sendTestEmail } from "@/lib/marketing/mailer";
import { EMAIL_RE } from "@/models/MarketingContact";
import { rateLimit } from "@/lib/rateLimit";
import { requireMarketing, readJson, json, jsonError, errorResponse, badRequest } from "../templates/_lib/http";

export const dynamic = "force-dynamic";

const MAX_HTML = 300 * 1024;

/**
 * POST /api/admin/marketing/test-send
 * { to, subject, preheader?, blocks, design? }  renders the builder blocks, or
 * { to, subject, html }                          sends ready HTML
 * Sends one test email (logged as EmailMessage kind "test"; simulated unless SMTP is configured).
 * Rate limited per staff member: 5 a minute, 40 an hour.
 */
export async function POST(req) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const body = await readJson(req, 1_200_000);
    const to = String(body.to || "").trim().toLowerCase();
    if (!to || to.length > 254 || !EMAIL_RE.test(to)) throw badRequest("Enter one valid email address to send the test to.");
    const subject = String(body.subject || "").trim();
    if (!subject) throw badRequest("Add a subject line before sending a test.");
    if (subject.length > 200) throw badRequest("The subject must be at most 200 characters.");
    const preheader = typeof body.preheader === "string" ? body.preheader.trim().slice(0, 250) : "";

    let html;
    let text;
    if (typeof body.html === "string" && body.html.trim() && !Array.isArray(body.blocks)) {
      if (Buffer.byteLength(body.html, "utf8") > MAX_HTML) throw badRequest("The email is larger than 300 KB.");
      html = body.html;
    } else {
      if (!Array.isArray(body.blocks)) throw badRequest("Send either the email blocks or its HTML.");
      if (body.blocks.length > 200) throw badRequest("An email can have at most 200 blocks.");
      const design = body.design && typeof body.design === "object" && !Array.isArray(body.design) ? body.design : {};
      ({ html, text } = await renderEmail({ blocks: body.blocks, design, subject, preheader, preview: false }));
    }

    const who = auth.staffId || auth.session.user.email || "staff";
    const minute = await rateLimit(`mkt-test-send:m:${who}`, 5, 60);
    if (!minute.success) return jsonError("Too many test emails in a minute. Wait a moment and try again.", 429);
    const hour = await rateLimit(`mkt-test-send:h:${who}`, 40, 3600);
    if (!hour.success) return jsonError("You have sent 40 test emails this hour. Try again later.", 429);

    const result = await sendTestEmail({ to, subject, html, text, preheader, staffId: auth.staffId });
    return json({ ...result, to });
  } catch (e) {
    return errorResponse(e, "test-send");
  }
}
