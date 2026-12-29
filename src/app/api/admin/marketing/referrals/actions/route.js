import { sendInviteForEmail, sendTestInviteEmail, sendTestRewardEmail, setReferralCodeActive } from "@/lib/referrals/service";
import { logAction } from "@/lib/audit";
import {
  MANAGE_PERMISSION,
  EMAIL_RE,
  requireStaff,
  staffOf,
  limit,
  readJson,
  json,
  badRequest,
  errorResponse,
  maskEmail,
} from "../_lib/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/marketing/referrals/actions
 *   { action: "resend", email }                     send this customer's invite again
 *   { action: "send-now", email }                   send the invite now if they haven't had one
 *   { action: "disable-code" | "enable-code", discountId }   stop / allow a referral code
 *   { action: "test-invite" | "test-reward" }       sample email to the signed-in staff member's own address
 * Every action needs promotions.manage (the same as changing coupons) and is written to the audit log.
 */

const ACTIONS = ["resend", "send-now", "disable-code", "enable-code", "test-invite", "test-reward"];
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

function emailFrom(body) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) throw badRequest("Enter the customer's email address.");
  return email;
}

// Only what the screen shows after an invite was (re)sent.
function pickSendResult(r) {
  const out = {};
  if (!r || typeof r !== "object") return out;
  for (const k of ["status", "sent", "skipped", "reason", "code", "error"]) if (r[k] !== undefined) out[k] = r[k];
  return out;
}

export async function POST(req) {
  const auth = await requireStaff(MANAGE_PERMISSION);
  if (auth.response) return auth.response;
  const { session } = auth;
  try {
    const limited = await limit(session, "actions", 30, 60, "Too many actions in a minute. Wait a moment and try again.");
    if (limited) return limited;
    const body = await readJson(req, 10_000);
    const action = body.action;
    if (!ACTIONS.includes(action)) throw badRequest("Unknown action.");
    const staff = staffOf(session);

    if (action === "test-invite" || action === "test-reward") {
      // Always the staff member's own address: this can't be used to email anyone else.
      const to = staff.email;
      if (!to || !EMAIL_RE.test(to)) throw badRequest("Your account has no email address to send the test to.");
      const minute = await limit(session, "test:m", 5, 60, "Too many test emails in a minute. Wait a moment and try again.");
      if (minute) return minute;
      const hour = await limit(session, "test:h", 40, 3600, "You have sent 40 test emails this hour. Try again later.");
      if (hour) return hour;
      const result = action === "test-invite" ? await sendTestInviteEmail(to) : await sendTestRewardEmail(to);
      if (result && (result.sent === false || result.error)) {
        return json({ ok: false, error: String(result.error || "The test email could not be sent.").slice(0, 300) }, 502);
      }
      await logAction(req, session, action === "test-invite" ? "REFERRAL_TEST_INVITE" : "REFERRAL_TEST_REWARD", "referrals", { message: "Test email sent to own address" }).catch(() => {});
      return json({ ok: true, to });
    }

    if (action === "resend" || action === "send-now") {
      const email = emailFrom(body);
      const send = await limit(session, "send", 20, 60, "Too many emails in a minute. Wait a moment and try again.");
      if (send) return send;
      const result = await sendInviteForEmail(email, { force: action === "resend", staff });
      const out = pickSendResult(result);
      await logAction(req, session, action === "resend" ? "REFERRAL_RESEND_INVITE" : "REFERRAL_SEND_INVITE", "referrals", {
        customer: maskEmail(email),
        status: out.status || (out.sent ? "sent" : undefined),
        message: action === "resend" ? "Refer a Friend email resent" : "Refer a Friend email sent now",
      }).catch(() => {});
      return json({ ok: true, ...out });
    }

    // disable-code / enable-code
    const discountId = typeof body.discountId === "string" ? body.discountId.trim() : "";
    if (!OBJECT_ID_RE.test(discountId)) throw badRequest("That referral code was not found.");
    const active = action === "enable-code";
    await setReferralCodeActive(discountId, active, staff);
    await logAction(req, session, active ? "REFERRAL_CODE_ENABLED" : "REFERRAL_CODE_DISABLED", "referrals", {
      message: active ? "Referral code switched back on" : "Referral code switched off",
    }, discountId).catch(() => {});
    return json({ ok: true, discountId, active });
  } catch (err) {
    return errorResponse(err, "actions");
  }
}
