import { buildXlsx } from "@/lib/xlsxWriter";
import { dayText } from "@/lib/salesReportText";
import { PERIODS, RULE_TESTS } from "@/lib/salesTax";

// US sales tax thresholds as an Excel workbook: every state with its rule and sales, and the sales in each
// counting window.

export function salesTaxXlsx(report) {
  const cur = report.currency;
  const t = report.totals;
  const blank = (v) => (v === null || v === undefined ? "" : v);
  const done = (s) => ["over", "soon", "registered", "noTax"].includes(s.status);

  const states = {
    name: "States",
    intro: [
      ["PAIRO Lifestyle - US Sales Tax Thresholds"],
      [`As of ${dayText(report.today)}. Warning at ${report.alertPercent}% of a threshold. Amounts in ${cur}.`],
      [`Must register: ${t.over} · Register soon: ${t.soon} · Close: ${t.close} · Registered: ${t.registered} · US sales last 12 months: ${t.usNet12.toFixed(2)} (${t.usOrders12} orders)`],
      [`Built-in thresholds checked in ${report.rulesChecked}. Confirm with your accountant before registering; this is a tracking aid, not tax advice.`],
    ],
    columns: [
      { header: "State", width: 22 },
      { header: "Code", width: 7 },
      { header: "Status", width: 15 },
      { header: "What to do", width: 56 },
      { header: `Amount threshold (${cur})`, width: 18, style: "money" },
      { header: "Sales threshold", width: 14, style: "int" },
      { header: "Test", width: 12 },
      { header: "Counting period", width: 28 },
      { header: "Rule", width: 12 },
      { header: "Counted in", width: 20 },
      { header: `Sales counted (${cur})`, width: 18, style: "money" },
      { header: "Orders counted", width: 14, style: "int" },
      { header: "Progress", width: 11, style: "pct" },
      { header: `Amount left (${cur})`, width: 16, style: "money" },
      { header: "Sales left", width: 11, style: "int" },
      { header: "Registered", width: 11 },
      { header: "Registered since", width: 15 },
      { header: "Notes", width: 50 },
    ],
    rows: report.states.map((s) => [
      s.name, s.code, s.statusLabel, s.message,
      s.rule?.amount || "", s.rule?.transactions || "", s.rule ? RULE_TESTS[s.rule.rule] : "", s.rule ? PERIODS[s.rule.period].label : "",
      s.noTax ? "" : s.custom ? "Your own" : "Built-in",
      s.shown.label, s.net, s.orders, s.noTax ? "" : s.progress, done(s) ? "" : blank(s.remaining), done(s) ? "" : blank(s.salesLeft),
      s.registered ? "Yes" : "No", s.since, [s.ruleNote, s.note].filter(Boolean).join(" "),
    ]),
  };

  const windows = {
    name: "Counting windows",
    columns: [
      { header: "State", width: 22 },
      { header: "Window", width: 22 },
      { header: "From", width: 12 },
      { header: "To", width: 12 },
      { header: "Used for", width: 22 },
      { header: `Sales (${cur})`, width: 16, style: "money" },
      { header: "Orders", width: 10, style: "int" },
      { header: "Progress", width: 11, style: "pct" },
    ],
    rows: report.states.flatMap((s) => s.windows.map((w) => [
      s.name, w.label, w.first, w.last, w.role === "decides" ? "Decides now" : "Decides next period", w.net, w.orders, s.noTax ? "" : w.progress,
    ])),
  };

  return buildXlsx([states, windows]);
}
