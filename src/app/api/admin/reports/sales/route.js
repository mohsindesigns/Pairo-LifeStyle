import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { checkRateLimit } from "@/lib/rateLimit";
import { logAction } from "@/lib/audit";
import { loadSalesReport } from "@/lib/salesReport-server";
import { buildSalesReportPdf } from "@/lib/salesReportPdf";
import { salesReportXlsx } from "@/lib/salesReportXlsx";
import { reportFileName } from "@/lib/salesReportText";

// Sales Report (Analytics › Sales Report), for staff with analytics.view:
//   GET /api/admin/reports/sales?range=today|7d|30d|month|lastMonth|year|lastYear|custom[&from&to][&tz]
//       [&format=json|pdf|xlsx]
// json feeds the screen; pdf and xlsx download the same report. Top customers only for customers.view.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const FORMATS = new Set(["json", "pdf", "xlsx"]);

export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  if (!can(session.user, "analytics.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  const { searchParams } = new URL(req.url);
  const format = searchParams.get("format") || "json";
  if (!FORMATS.has(format)) {
    return NextResponse.json({ error: "format must be json, pdf or xlsx" }, { status: 400, headers: NO_STORE });
  }
  // Reports read every order of the period: keep one person from running dozens at once.
  const limit = await checkRateLimit(req, { keyPrefix: "SALES_REPORT", identifier: String(session.user.id), limit: 30, window: 60 });
  if (!limit.success) {
    return NextResponse.json({ error: "Too many reports at once. Wait a minute and try again." }, { status: 429, headers: NO_STORE });
  }

  try {
    const report = await loadSalesReport({
      user: session.user,
      range: searchParams.get("range") || "30d",
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      timeZone: searchParams.get("tz") || undefined,
    });
    if (format === "json") return NextResponse.json({ success: true, data: report }, { headers: NO_STORE });

    const buf = format === "pdf" ? await buildSalesReportPdf(report) : salesReportXlsx(report);
    await logAction(req, session, "EXPORT_SALES_REPORT", "analytics", {
      message: `Downloaded the sales report (${format.toUpperCase()}) for ${report.range.first} to ${report.range.last}`,
      after: { format, from: report.range.first, to: report.range.last, withCustomers: !!report.customers },
    });
    return new NextResponse(buf, {
      headers: {
        ...NO_STORE,
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${reportFileName(report.range, format)}"`,
        "Content-Length": String(buf.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[sales-report] failed:", error);
    return NextResponse.json({ error: "The sales report could not be made. Try again." }, { status: 500, headers: NO_STORE });
  }
}
