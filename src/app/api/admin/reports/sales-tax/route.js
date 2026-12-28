import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import { can } from "@/lib/rbac";
import { checkRateLimit } from "@/lib/rateLimit";
import { logAction } from "@/lib/audit";
import { loadNexusReport, readTaxSettings } from "@/lib/salesTax-server";
import { cleanAlertPercent, cleanStateRule, cleanRegistration, TAX_STATE_CODES, ruleText } from "@/lib/salesTax";
import { buildSalesTaxPdf } from "@/lib/salesTaxPdf";
import { salesTaxXlsx } from "@/lib/salesTaxXlsx";

// US sales tax thresholds (Analytics › Sales Tax Thresholds):
//   GET [?format=json|pdf|xlsx]   every state's sales against its threshold   (analytics.view)
//   PUT one of                                                               (analytics.view + settings.edit/manage)
//     { alertPercent }                       warn at this % of a threshold (50-99)
//     { state, rule: {amount, transactions, rule, period} | null }   own rule for a state, null = built-in rule
//     { state, registration: {registered, since, note} }             registered to collect tax there
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const FORMATS = new Set(["json", "pdf", "xlsx"]);
const canEdit = (user) => can(user, "analytics.view") && (can(user, "settings.edit") || can(user, "settings.manage"));
const bad = (error, status = 400) => NextResponse.json({ error }, { status, headers: NO_STORE });

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return bad("Unauthorized", 401);
  if (!can(session.user, "analytics.view")) return bad("Forbidden", 403);
  const format = new URL(req.url).searchParams.get("format") || "json";
  if (!FORMATS.has(format)) return bad("format must be json, pdf or xlsx");
  const limit = await checkRateLimit(req, { keyPrefix: "SALES_TAX_REPORT", identifier: String(session.user.id), limit: 30, window: 60 });
  if (!limit.success) return bad("Too many reports at once. Wait a minute and try again.", 429);

  try {
    const report = await loadNexusReport();
    if (format === "json") return NextResponse.json({ success: true, data: report, canEdit: canEdit(session.user) }, { headers: NO_STORE });

    const buf = format === "pdf" ? await buildSalesTaxPdf(report) : salesTaxXlsx(report);
    await logAction(req, session, "EXPORT_SALES_TAX_REPORT", "analytics", {
      message: `Downloaded the US sales tax thresholds report (${format.toUpperCase()})`,
      after: { format, date: report.today },
    });
    return new NextResponse(buf, {
      headers: {
        ...NO_STORE,
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="pairo-sales-tax-thresholds-${report.today}.${format}"`,
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[sales-tax] failed:", error);
    return bad("The sales tax report could not be made. Try again.", 500);
  }
}

export async function PUT(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return bad("Unauthorized", 401);
  if (!canEdit(session.user)) return bad("Only staff who can edit settings can change sales tax thresholds.", 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Nothing to save.");

  let set = null;
  let unset = null;
  let action = "";
  let message = "";
  let after = {};
  try {
    await dbConnect();
    const { saved } = await readTaxSettings();
    const before = {};

    if (Object.hasOwn(body, "alertPercent")) {
      const p = cleanAlertPercent(body.alertPercent);
      if (p === null) return bad("Pick a warning level from 50% to 99%.");
      set = { "commerce.salesTaxNexus.alertPercent": p };
      action = "UPDATE_SALES_TAX_ALERT";
      before.alertPercent = saved.alertPercent ?? 80;
      after = { alertPercent: p };
      message = `Sales tax threshold warning set to ${p}%`;
    } else {
      const state = typeof body.state === "string" ? body.state.toUpperCase() : "";
      if (!TAX_STATE_CODES.includes(state)) return bad("Unknown state.");
      const get = (m) => (m instanceof Map ? m.get(state) : m?.[state]);
      if (Object.hasOwn(body, "rule")) {
        before.rule = get(saved.states) || null;
        if (body.rule === null) {
          unset = { [`commerce.salesTaxNexus.states.${state}`]: "" };
          after = { rule: null };
          message = `${state} sales tax threshold reset to the built-in rule`;
        } else {
          const r = cleanStateRule(body.rule);
          if (r.error) return bad(r.error);
          set = { [`commerce.salesTaxNexus.states.${state}`]: r.value };
          after = { rule: r.value };
          message = `${state} sales tax threshold set to ${ruleText(r.value)} (${r.value.period})`;
        }
        action = "UPDATE_SALES_TAX_THRESHOLD";
      } else if (Object.hasOwn(body, "registration")) {
        const reg = cleanRegistration(body.registration);
        before.registration = get(saved.registrations) || null;
        set = { [`commerce.salesTaxNexus.registrations.${state}`]: reg };
        after = { registration: reg };
        action = "UPDATE_SALES_TAX_REGISTRATION";
        message = reg.registered ? `Marked as registered for ${state} sales tax${reg.since ? ` since ${reg.since}` : ""}` : `Marked as not registered for ${state} sales tax`;
      } else {
        return bad("Nothing to save.");
      }
    }

    const update = { $set: { ...(set || {}), "commerce.salesTaxNexus.updatedAt": new Date() } };
    if (unset) update.$unset = unset;
    await SiteConfig.findOneAndUpdate({ key: "main" }, update, { upsert: true });
    await logAction(req, session, action, "settings", { before, after, message });
    const report = await loadNexusReport();
    return NextResponse.json({ success: true, data: report, canEdit: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("[sales-tax PUT]", error);
    return bad("The change could not be saved. Try again.", 500);
  }
}
