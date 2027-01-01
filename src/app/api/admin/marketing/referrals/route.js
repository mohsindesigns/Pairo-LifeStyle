import { getReferralSettings, saveReferralSettings, referralOverview } from "@/lib/referrals/service";
import { isSmtpConfigured } from "@/lib/email";
import { logAction } from "@/lib/audit";
import {
  VIEW_PERMISSION,
  MANAGE_PERMISSION,
  requireStaff,
  staffOf,
  limit,
  readJson,
  json,
  badRequest,
  errorResponse,
} from "./_lib/http";
import { cleanSettingsPatch, pickSettings, pickOverview, auditSettings } from "./_lib/settings";

export const dynamic = "force-dynamic";

/**
 * Admin › Marketing › Refer a Friend.
 * GET  ?search=&page=&limit=   settings + numbers + invites / friends' orders tables
 * PUT  { enabled?, delayDays?, friendPercent?, ... }   saves the settings (only the fields below)
 */

function intParam(v, def, min, max) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

export async function GET(req) {
  const auth = await requireStaff(VIEW_PERMISSION);
  if (auth.response) return auth.response;
  try {
    const sp = new URL(req.url).searchParams;
    const search = String(sp.get("search") || "").trim().slice(0, 100);
    const page = intParam(sp.get("page"), 1, 1, 10_000);
    const lim = intParam(sp.get("limit"), 20, 1, 100);
    const [settings, overview] = await Promise.all([getReferralSettings(), referralOverview({ search, page, limit: lim })]);
    return json({ settings: pickSettings(settings), overview: pickOverview(overview), page, limit: lim, smtpConfigured: isSmtpConfigured() });
  } catch (err) {
    return errorResponse(err, "GET");
  }
}

export async function PUT(req) {
  const auth = await requireStaff(MANAGE_PERMISSION);
  if (auth.response) return auth.response;
  try {
    const limited = await limit(auth.session, "save", 30, 60, "Too many saves in a minute. Wait a moment and try again.");
    if (limited) return limited;
    // Room for the two email designs (up to 290 KB of HTML each).
    const body = await readJson(req, 1_000_000);
    const patch = cleanSettingsPatch(body);
    if (!Object.keys(patch).length) throw badRequest("Nothing to save.");

    const before = pickSettings(await getReferralSettings());
    const after = pickSettings(await saveReferralSettings(patch, staffOf(auth.session)));

    let message = "Refer a Friend settings updated";
    if (before.enabled !== after.enabled) message = after.enabled ? "Refer a Friend switched ON" : "Refer a Friend switched OFF";
    await logAction(req, auth.session, "UPDATE_REFERRAL_SETTINGS", "referrals", { before: auditSettings(before), after: auditSettings(after), changed: Object.keys(patch), message }).catch(() => {});
    return json({ settings: after });
  } catch (err) {
    return errorResponse(err, "PUT");
  }
}
