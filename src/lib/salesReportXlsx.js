import { buildXlsx } from "@/lib/xlsxWriter";
import { periodText, monthText, dayText } from "@/lib/salesReportText";

// The Sales Report as an Excel workbook: a Summary sheet and one sheet per table.

const pctOrBlank = (v) => (v === null || v === undefined ? "" : v);

export function salesReportXlsx(report) {
  const t = report.totals;
  const p = report.previous;
  const cur = report.currency;
  const tg = report.target;
  const change = (a, b) => (b ? (a - b) / b : "");

  const summary = {
    name: "Summary",
    intro: [
      ["PAIRO Lifestyle - Sales Report"],
      [`Period: ${periodText(report.range)}`],
      [`Compared with: ${periodText({ first: report.range.prevFirst, last: report.range.prevLast })}`],
      [`Amounts in ${cur}. Days counted in ${report.range.tz}. Generated ${new Date(report.generatedAt).toISOString().replace("T", " ").slice(0, 16)} UTC.`],
    ],
    columns: [
      { header: "Measure", width: 34 },
      { header: "This period", width: 18 },
      { header: "Previous period", width: 18 },
      { header: "Change", width: 12, style: "pct" },
    ],
    rows: [
      ["Net sales", { v: t.net, style: "moneyBold" }, { v: p.net, style: "money" }, change(t.net, p.net)],
      ["Orders", { v: t.orders, style: "int" }, { v: p.orders, style: "int" }, change(t.orders, p.orders)],
      ["Items sold", { v: t.items, style: "int" }, { v: p.items, style: "int" }, change(t.items, p.items)],
      ["Average order value", { v: t.aov, style: "money" }, { v: p.aov, style: "money" }, change(t.aov, p.aov)],
      ["Gross sales (order totals)", { v: t.gross, style: "money" }, { v: p.gross, style: "money" }, change(t.gross, p.gross)],
      ["Refunds", { v: t.refunds, style: "money" }, { v: p.refunds, style: "money" }, change(t.refunds, p.refunds)],
      ["Product sales", { v: t.productSales, style: "money" }, { v: p.productSales, style: "money" }, change(t.productSales, p.productSales)],
      ["Discounts", { v: t.discounts, style: "money" }, { v: p.discounts, style: "money" }, change(t.discounts, p.discounts)],
      ["Shipping charged", { v: t.shipping, style: "money" }, { v: p.shipping, style: "money" }, change(t.shipping, p.shipping)],
      ["Tax charged", { v: t.tax, style: "money" }, { v: p.tax, style: "money" }, change(t.tax, p.tax)],
      ["Customers", { v: t.customers, style: "int" }, "", ""],
      ["New customers", { v: t.newCustomers, style: "int" }, "", ""],
      ["Returning customers", { v: t.returningCustomers, style: "int" }, "", ""],
      ["", "", "", ""],
      ["Monthly sales target", tg.monthly ? { v: tg.monthly, style: "money" } : "Not set", "", ""],
      ...(tg.monthly
        ? [
          ["Target for this period", { v: tg.period, style: "money" }, "", ""],
          ["Achieved in this period", { v: pctOrBlank(tg.periodAchieved), style: "pct" }, "", ""],
          [`This month (${monthText(tg.thisMonth.month)}) so far`, { v: tg.thisMonth.net, style: "money" }, "", ""],
          ["This month achieved", { v: pctOrBlank(tg.thisMonth.achieved), style: "pct" }, "", ""],
          ["Still needed this month", { v: tg.thisMonth.remaining, style: "money" }, "", ""],
          ["Needed per day (days left incl. today)", { v: tg.thisMonth.perDayNeeded, style: "money" }, { v: tg.thisMonth.daysLeft, style: "int" }, ""],
          ["Month on current pace", { v: tg.thisMonth.projected, style: "money" }, "", ""],
        ]
        : []),
    ],
  };

  const placeCols = (first) => [
    ...first,
    { header: "Orders", width: 10, style: "int" },
    { header: "Items", width: 10, style: "int" },
    { header: `Net sales (${cur})`, width: 18, style: "money" },
    { header: "Share", width: 10, style: "pct" },
  ];

  const sheets = [
    summary,
    {
      name: "Monthly vs target",
      columns: [
        { header: "Month", width: 18 },
        { header: "Days", width: 22 },
        { header: "Orders", width: 10, style: "int" },
        { header: `Net sales (${cur})`, width: 18, style: "money" },
        { header: `Target (${cur})`, width: 16, style: "money" },
        { header: "Achieved", width: 12, style: "pct" },
      ],
      rows: report.months.map((m) => [monthText(m.month), `${dayText(m.from)} - ${dayText(m.to)}`, m.orders, m.net, m.target || "", pctOrBlank(m.achieved)]),
    },
    {
      name: report.range.chartBy === "month" ? "By month" : "By day",
      columns: [
        { header: report.range.chartBy === "month" ? "Month" : "Day", width: 16 },
        { header: "Orders", width: 10, style: "int" },
        { header: `Net sales (${cur})`, width: 18, style: "money" },
      ],
      rows: report.series.map((d) => [report.range.chartBy === "month" ? monthText(d.key) : d.key, d.orders, d.net]),
    },
    {
      name: "Countries",
      columns: placeCols([{ header: "Country", width: 28 }]),
      rows: report.countries.map((r) => [r.country, r.orders, r.units, r.net, r.share]),
    },
    {
      name: "States",
      columns: placeCols([{ header: "State / province", width: 26 }, { header: "Country", width: 22 }]),
      rows: report.states.map((r) => [r.state, r.country, r.orders, r.units, r.net, r.share]),
    },
    {
      name: "Cities",
      columns: placeCols([{ header: "City", width: 24 }, { header: "State / province", width: 22 }, { header: "Country", width: 22 }]),
      rows: report.cities.map((r) => [r.city, r.state, r.country, r.orders, r.units, r.net, r.share]),
    },
    {
      name: "Products",
      columns: [
        { header: "#", width: 6, style: "int" },
        { header: "Product", width: 42 },
        { header: "SKU", width: 16 },
        { header: "Units sold", width: 12, style: "int" },
        { header: "Orders", width: 10, style: "int" },
        { header: `Product sales (${cur})`, width: 20, style: "money" },
        { header: "Share", width: 10, style: "pct" },
      ],
      rows: report.products.map((r, i) => [i + 1, r.name, r.sku, r.units, r.orders, r.sales, r.share]),
    },
    {
      name: "Categories",
      columns: [
        { header: "Category", width: 30 },
        { header: "Units sold", width: 12, style: "int" },
        { header: "Orders", width: 10, style: "int" },
        { header: `Product sales (${cur})`, width: 20, style: "money" },
        { header: "Share", width: 10, style: "pct" },
      ],
      rows: report.categories.map((r) => [r.category, r.units, r.orders, r.sales, r.share]),
    },
    {
      name: "Payment methods",
      columns: placeCols([{ header: "Payment method", width: 24 }]),
      rows: report.paymentMethods.map((r) => [r.method, r.orders, r.units, r.net, r.share]),
    },
    {
      name: "Order types",
      columns: placeCols([{ header: "Order type", width: 24 }]),
      rows: report.orderTypes.map((r) => [r.type, r.orders, r.units, r.net, r.share]),
    },
    {
      name: "Order status",
      columns: placeCols([{ header: "Status", width: 20 }]),
      rows: report.statuses.map((r) => [r.status, r.orders, r.units, r.net, r.share]),
    },
  ];

  if (report.customers) {
    sheets.push({
      name: "Top customers",
      columns: [
        { header: "Customer", width: 26 },
        { header: "Email", width: 30 },
        { header: "Country", width: 20 },
        { header: "Type", width: 12 },
        { header: "Orders", width: 10, style: "int" },
        { header: "Items", width: 10, style: "int" },
        { header: `Net sales (${cur})`, width: 18, style: "money" },
      ],
      rows: report.customers.map((c) => [c.name, c.email, c.country, c.returning ? "Returning" : "New", c.orders, c.units, c.net]),
    });
  }
  return buildXlsx(sheets);
}
