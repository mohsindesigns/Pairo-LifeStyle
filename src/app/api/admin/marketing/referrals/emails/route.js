import { getReferralSettings, sendTestInviteEmail, sendTestRewardEmail } from "@/lib/referrals/service";
import { previewReferralEmail } from "@/lib/referrals/design";
import { cleanReferralDesign, EMAIL_KINDS } from "@/lib/referrals/designs";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { logAction } from "@/lib/audit";
import {
  VIEW_PERMISSION,
  MANAGE_PERMISSION,
  EMAIL_RE,
  requireStaff,
  staffOf,
  limit,
  readJson,
  json,
  badRequest,
  errorResponse,
} from "../_lib/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/marketing/referrals/emails   (Marketing › Refer a Friend › Edit email design)
 *   { action: "preview", kind: "invite"|"reward", subject, heading?, body?, design }
 *       -> { subject, preheader, html, from }   the email with sample values, as it is on screen (unsaved)
 *   { action: "test", ...same }                 sends that to the signed-in staff member's own address
 * Preview needs promotions.view, a test promotions.manage (the same as the test buttons on the main screen). The HTML
 * is shown by the admin only inside a sandboxed iframe (no scripts).
 */

const TEXT_LIMITS = { subject: 200, heading: 200, body: 5000 };

function draftFrom(body) {
  const kind = body.kind;
  if (!EMAIL_KINDS.includes(kind)) throw badRequest("Unknown email.");
  const draft = {};
  for (const [k, max] of Object.entries(TEXT_LIMITS)) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "string") throw badRequest("Email texts must be text.");
    if (body[k].length > max) throw badRequest(`An email text is too long (at most ${max} characters).`);
    draft[k] = body[k];
  }
  if (!String(draft.subject || "").trim()) throw badRequest("Add a subject.");
  const d = cleanReferralDesign(body.design, "Email design");
  if (d.error) throw badRequest(d.error);
  draft.design = d.value;
  return { kind, draft };
}

export async function POST(req) {
  const view = await requireStaff(VIEW_PERMISSION);
  if (view.response) return view.response;
  const { session } = view;
  try {
    const body = await readJson(req, 1_000_000);
    const isTest = body.action === "test";
    if (!isTest && body.action !== "preview") throw badRequest("Unknown action.");
    if (isTest) {
      const manage = await requireStaff(MANAGE_PERMISSION);
      if (manage.response) return manage.response;
    }
    const { kind, draft } = draftFrom(body);

    if (!isTest) {
      const limited = await limit(session, "preview", 60, 60, "Too many previews in a minute. Wait a moment and try again.");
      if (limited) return limited;
      const [settings, mkt] = await Promise.all([getReferralSettings(), getMarketingSettings()]);
      const out = await previewReferralEmail(kind, {
        design: draft.design,
        subject: draft.subject,
        heading: draft.heading ?? settings.emailHeading,
        body: draft.body ?? (kind === "reward" ? settings.rewardEmailBody : settings.emailBody),
        settings,
        baseUrl: new URL(req.url).origin,
      });
      return json({ ...out, from: String(mkt?.fromName || "").trim() || "PAIRO Lifestyle" });
    }

    // Always the staff member's own address: this can't be used to email anyone else.
    const to = staffOf(session).email;
    if (!to || !EMAIL_RE.test(to)) throw badRequest("Your account has no email address to send the test to.");
    const minute = await limit(session, "test:m", 5, 60, "Too many test emails in a minute. Wait a moment and try again.");
    if (minute) return minute;
    const hour = await limit(session, "test:h", 40, 3600, "You have sent 40 test emails this hour. Try again later.");
    if (hour) return hour;
    const result = kind === "reward" ? await sendTestRewardEmail(to, draft) : await sendTestInviteEmail(to, draft);
    if (result && (result.sent === false || result.error)) {
      return json({ ok: false, error: String(result.error || "The test email could not be sent.").slice(0, 300) }, 502);
    }
    await logAction(req, session, kind === "reward" ? "REFERRAL_TEST_REWARD" : "REFERRAL_TEST_INVITE", "referrals", {
      message: `Test email sent to own address (${draft.design.mode} design)`,
    }).catch(() => {});
    return json({ ok: true, to });
  } catch (err) {
    return errorResponse(err, "emails");
  }
}
