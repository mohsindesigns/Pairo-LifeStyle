import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { periodText, monthText, dayText, formatReportMoney, pctText, changeText } from "@/lib/salesReportText";

// The Sales Report as an A4 PDF (pdfkit): target, key figures, chart and the top rows of every table.
// The Excel file carries the full lists.

const W = 595.28;
const H = 841.89;
const M = 40; // page margin
const CW = W - M * 2; // content width
const BOTTOM = H - 50;

export const INK = "#2B1D14";
export const BROWN = "#4A2C1E";
export const MUTED = "#7A6E63";
export const FAINT = "#A79C90";
export const LINE = "#E6DED3";
export const CREAM = "#F5F0E8";
export const GREEN = "#2E7D4F";
export const RED = "#B3261E";
export const BAR = "#8A5A3C";

const ASSET_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "assets");
export function readAsset(...parts) {
  try {
    return fs.readFileSync(path.join(ASSET_DIR, ...parts));
  } catch {
    return null;
  }
}

export function setupFonts(doc) {
  const F = { bold: "Helvetica-Bold", semi: "Helvetica-Bold", regular: "Helvetica" };
  for (const [key, file] of [["bold", "Poppins-Bold.ttf"], ["semi", "Poppins-SemiBold.ttf"], ["regular", "Poppins-Regular.ttf"]]) {
    const buf = readAsset("fonts", file);
    if (!buf) continue;
    try {
      doc.registerFont(`sr-${key}`, buf);
      F[key] = `sr-${key}`;
    } catch {
      /* keep the built-in font */
    }
  }
  return F;
}

// Text that fits `width` on one line, cut with "…" when too long.
export function fit(doc, text, width) {
  let s = String(text ?? "");
  if (doc.widthOfString(s) <= width) return s;
  while (s.length > 1 && doc.widthOfString(`${s}…`) > width) s = s.slice(0, -1);
  return `${s}…`;
}

export function buildSalesReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: `Sales Report ${periodText(report.range)}`, Author: "PAIRO Lifestyle" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      draw(doc, report);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

function draw(doc, report) {
  const F = setupFonts(doc);
  const cur = report.currency;
  const money = (v, d = 2) => formatReportMoney(v, cur, d);
  const t = report.totals;
  const p = report.previous;
  let y = 0;

  const text = (font, size, str, x, yy, opts = {}) => {
    doc.font(font).fontSize(size).fillColor(opts.color || INK);
    const width = opts.width ?? CW;
    doc.text(opts.noFit ? String(str) : fit(doc, str, width), x, yy, { width, align: opts.align || "left", lineBreak: !!opts.noFit, characterSpacing: opts.spacing || 0 });
  };

  const newPage = () => {
    doc.addPage({ size: "A4", margin: 0 });
    y = M;
  };
  const need = (h) => {
    if (y + h > BOTTOM) newPage();
  };

  // ── Header ──
  doc.rect(0, 0, W, 96).fill(BROWN);
  const logo = readAsset("pairo-wordmark.png");
  let logoDrawn = false;
  if (logo) {
    try {
      // The wordmark is dark; draw it on a light chip so it reads on the brown band.
      doc.roundedRect(M, 30, 118, 36, 4).fill("#FFFFFF");
      doc.image(logo, M + 10, 37, { fit: [98, 22], align: "center", valign: "center" });
      logoDrawn = true;
    } catch {
      /* fall back to text */
    }
  }
  if (!logoDrawn) text(F.bold, 18, "PAIRO", M, 36, { color: "#FFFFFF", spacing: 4 });
  text(F.bold, 18, "Sales Report", M, 26, { color: "#FFFFFF", align: "right" });
  text(F.regular, 10, periodText(report.range), M, 52, { color: "#EADFD3", align: "right" });
  text(F.regular, 8, `Compared with ${periodText({ first: report.range.prevFirst, last: report.range.prevLast })} · amounts in ${cur}`, M, 67, { color: "#CDBBA9", align: "right" });
  y = 116;

  // ── Sales target ──
  const tg = report.target;
  if (tg.monthly > 0) {
    const boxH = 104;
    doc.roundedRect(M, y, CW, boxH, 6).fill(CREAM);
    const half = (CW - 48) / 2;
    const block = (x, title, value, of, ratio, notes) => {
      text(F.semi, 8, title.toUpperCase(), x, y + 14, { color: MUTED, width: half, spacing: 0.8 });
      text(F.bold, 17, value, x, y + 28, { width: half });
      text(F.regular, 9, of, x, y + 51, { color: MUTED, width: half });
      const barY = y + 68;
      doc.roundedRect(x, barY, half, 7, 3.5).fill("#E3D8CA");
      const r = Math.max(0, Math.min(1, ratio || 0));
      if (r > 0) doc.roundedRect(x, barY, Math.max(7, half * r), 7, 3.5).fill(ratio >= 1 ? GREEN : BAR);
      text(F.regular, 8, notes, x, barY + 13, { color: MUTED, width: half });
    };
    const tm = tg.thisMonth;
    block(M + 16, `Target · ${monthText(tm.month)}`, money(tm.net), `of ${money(tg.monthly)} · ${pctText(tm.achieved)} reached`, tm.achieved,
      tm.remaining > 0 ? `${money(tm.remaining)} to go · ${money(tm.perDayNeeded)} a day for ${tm.daysLeft} day${tm.daysLeft === 1 ? "" : "s"}` : `Target reached · on pace for ${money(tm.projected)}`);
    block(M + 32 + half, "Target · this report period", money(t.net), `of ${money(tg.period)} · ${pctText(tg.periodAchieved)} reached`, tg.periodAchieved,
      `Monthly target ${money(tg.monthly)}, part months counted by days`);
    y += boxH + 16;
  } else {
    doc.roundedRect(M, y, CW, 30, 6).fill(CREAM);
    text(F.regular, 9, "No monthly sales target set. Set one in Admin › Analytics › Sales Report.", M + 14, y + 10, { color: MUTED, width: CW - 28 });
    y += 46;
  }

  // ── Key figures ──
  const kpis = [
    ["Net sales", money(t.net), changeText(t.net, p.net)],
    ["Orders", t.orders.toLocaleString("en-US"), changeText(t.orders, p.orders)],
    ["Items sold", t.items.toLocaleString("en-US"), changeText(t.items, p.items)],
    ["Average order", money(t.aov), changeText(t.aov, p.aov)],
    ["Refunds", money(t.refunds), changeText(t.refunds, p.refunds), true],
    ["Discounts given", money(t.discounts), changeText(t.discounts, p.discounts), true],
    ["New customers", t.newCustomers.toLocaleString("en-US"), null],
    ["Returning customers", t.returningCustomers.toLocaleString("en-US"), null],
  ];
  const kw = CW / 4;
  kpis.forEach(([label, value, c, downIsGood], i) => {
    const x = M + (i % 4) * kw;
    const yy = y + Math.floor(i / 4) * 58;
    if (i % 4) doc.moveTo(x, yy + 6).lineTo(x, yy + 48).lineWidth(0.6).strokeColor(LINE).stroke();
    const px = x + (i % 4 ? 12 : 0);
    text(F.regular, 8.5, label, px, yy + 6, { color: MUTED, width: kw - 16 });
    text(F.bold, 14, value, px, yy + 19, { width: kw - 16 });
    if (c) {
      const good = c.dir === 0 || (c.dir > 0) !== !!downIsGood;
      text(F.semi, 8, `${c.text} vs previous`, px, yy + 38, { color: c.dir === 0 ? FAINT : good ? GREEN : RED, width: kw - 16 });
    }
  });
  y += 120;
  doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(0.6).strokeColor(LINE).stroke();
  y += 16;

  // ── Chart ──
  const series = report.series;
  const byMonth = report.range.chartBy === "month";
  text(F.bold, 11, byMonth ? "Net sales by month" : "Net sales by day", M, y);
  if (tg.monthly > 0 && byMonth) text(F.regular, 8, "Dashed line: monthly target", M, y + 2, { color: MUTED, align: "right" });
  y += 22;
  const chartH = 120;
  const targets = byMonth ? report.months.map((m) => m.target) : [];
  const max = Math.max(1, ...series.map((s) => s.net), ...targets);
  const gap = series.length > 60 ? 0.6 : series.length > 31 ? 1 : 2;
  const bw = Math.max(1, (CW - 44 - gap * (series.length - 1)) / Math.max(1, series.length));
  const cx = M + 44;
  doc.font(F.regular).fontSize(7).fillColor(FAINT);
  for (let g = 0; g <= 4; g++) {
    const gy = y + chartH - (chartH * g) / 4;
    doc.moveTo(cx, gy).lineTo(M + CW, gy).lineWidth(0.4).strokeColor(g ? "#EFE9E1" : "#CFC4B6").stroke();
    doc.font(F.regular).fontSize(7).fillColor(FAINT).text(money((max * g) / 4, 0), M, gy - 4, { width: 40, align: "right", lineBreak: false });
  }
  series.forEach((s, i) => {
    const x = cx + i * (bw + gap);
    const h = (s.net / max) * chartH;
    if (h > 0) doc.rect(x, y + chartH - h, bw, h).fill(BAR);
    if (byMonth && targets[i] > 0) {
      const ty = y + chartH - (targets[i] / max) * chartH;
      doc.moveTo(x - 1, ty).lineTo(x + bw + 1, ty).lineWidth(1).dash(2.5, { space: 2 }).strokeColor(GREEN).stroke().undash();
    }
  });
  // Axis labels: first, middle, last.
  const labelOf = (s) => (byMonth ? monthText(s.key).replace(/ (\d{4})$/, " '$1").replace(/'(\d{2})(\d{2})$/, "'$2") : dayText(s.key).replace(/, \d{4}$/, ""));
  if (series.length) {
    const idx = [...new Set([0, Math.floor((series.length - 1) / 2), series.length - 1])];
    for (const i of idx) {
      const mid = cx + i * (bw + gap) + bw / 2;
      const align = i === 0 ? "left" : i === series.length - 1 && i > 0 ? "right" : "center";
      const x = align === "left" ? cx : align === "right" ? M + CW - 80 : mid - 40;
      doc.font(F.regular).fontSize(7).fillColor(MUTED).text(labelOf(series[i]), x, y + chartH + 5, { width: 80, align, lineBreak: false });
    }
  }
  y += chartH + 26;

  // ── Tables ──
  const table = ({ title, note, columns, rows, max: limit = 15, totalRows }) => {
    const shown = rows.slice(0, limit);
    need(60);
    text(F.bold, 11, title, M, y);
    if (note) text(F.regular, 8, note, M, y + 2, { color: MUTED, align: "right" });
    y += 20;
    const widths = columns.map((c) => c.w * CW);
    const header = () => {
      doc.rect(M, y, CW, 18).fill(CREAM);
      let x = M;
      columns.forEach((c, i) => {
        text(F.semi, 7.5, c.label.toUpperCase(), x + 6, y + 5.5, { color: MUTED, width: widths[i] - 12, align: c.align || "left", spacing: 0.4 });
        x += widths[i];
      });
      y += 18;
    };
    header();
    if (!shown.length) {
      text(F.regular, 9, "No sales in this period.", M + 6, y + 6, { color: MUTED });
      y += 26;
      return;
    }
    shown.forEach((row, ri) => {
      if (y + 17 > BOTTOM) {
        newPage();
        text(F.semi, 9, `${title} (continued)`, M, y, { color: MUTED });
        y += 16;
        header();
      }
      let x = M;
      columns.forEach((c, i) => {
        const v = c.get(row, ri);
        text(c.bold ? F.semi : F.regular, 8.5, v, x + 6, y + 4.5, { width: widths[i] - 12, align: c.align || "left", color: c.muted ? MUTED : INK });
        x += widths[i];
      });
      y += 17;
      doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(0.4).strokeColor(LINE).stroke();
    });
    const total = totalRows ?? rows.length;
    if (total > shown.length) {
      text(F.regular, 8, `Top ${shown.length} of ${total}. The Excel file lists all of them.`, M + 6, y + 5, { color: MUTED });
      y += 18;
    }
    y += 16;
  };

  const share = (r) => pctText(r.share);
  const placeTail = [
    { label: "Orders", w: 0.12, align: "right", get: (r) => r.orders.toLocaleString("en-US") },
    { label: "Items", w: 0.1, align: "right", get: (r) => r.units.toLocaleString("en-US") },
    { label: "Net sales", w: 0.18, align: "right", bold: true, get: (r) => money(r.net) },
    { label: "Share", w: 0.1, align: "right", muted: true, get: share },
  ];

  table({
    title: "Best-selling products",
    note: "Sorted by units sold",
    columns: [
      { label: "#", w: 0.06, muted: true, get: (r, i) => String(i + 1) },
      { label: "Product", w: 0.4, bold: true, get: (r) => r.name },
      { label: "SKU", w: 0.14, muted: true, get: (r) => r.sku || "-" },
      { label: "Units", w: 0.1, align: "right", get: (r) => r.units.toLocaleString("en-US") },
      { label: "Sales", w: 0.18, align: "right", bold: true, get: (r) => money(r.sales) },
      { label: "Share", w: 0.12, align: "right", muted: true, get: share },
    ],
    rows: report.products,
    max: 20,
  });
  table({ title: "Sales by country", columns: [{ label: "Country", w: 0.5, bold: true, get: (r) => r.country }, ...placeTail], rows: report.countries });
  table({
    title: "Sales by state / province",
    columns: [{ label: "State / province", w: 0.28, bold: true, get: (r) => r.state }, { label: "Country", w: 0.22, muted: true, get: (r) => r.country }, ...placeTail],
    rows: report.states,
  });
  table({
    title: "Sales by city",
    columns: [{ label: "City", w: 0.18, bold: true, get: (r) => r.city }, { label: "State", w: 0.15, muted: true, get: (r) => r.state || "-" }, { label: "Country", w: 0.17, muted: true, get: (r) => r.country }, ...placeTail],
    rows: report.cities,
    max: 20,
  });
  table({
    title: "Sales by category",
    note: "A product in two categories counts in both",
    columns: [
      { label: "Category", w: 0.5, bold: true, get: (r) => r.category },
      { label: "Orders", w: 0.12, align: "right", get: (r) => r.orders.toLocaleString("en-US") },
      { label: "Units", w: 0.1, align: "right", get: (r) => r.units.toLocaleString("en-US") },
      { label: "Sales", w: 0.18, align: "right", bold: true, get: (r) => money(r.sales) },
      { label: "Share", w: 0.1, align: "right", muted: true, get: share },
    ],
    rows: report.categories,
  });
  table({ title: "Order types", columns: [{ label: "Type", w: 0.5, bold: true, get: (r) => r.type }, ...placeTail], rows: report.orderTypes });
  table({ title: "Payment methods", columns: [{ label: "Method", w: 0.5, bold: true, get: (r) => r.method }, ...placeTail], rows: report.paymentMethods });
  table({
    title: "Monthly sales vs target",
    columns: [
      { label: "Month", w: 0.3, bold: true, get: (r) => monthText(r.month) },
      { label: "Orders", w: 0.12, align: "right", get: (r) => r.orders.toLocaleString("en-US") },
      { label: "Net sales", w: 0.2, align: "right", bold: true, get: (r) => money(r.net) },
      { label: "Target", w: 0.2, align: "right", muted: true, get: (r) => (r.target ? money(r.target) : "-") },
      { label: "Achieved", w: 0.18, align: "right", get: (r) => pctText(r.achieved) },
    ],
    rows: report.months,
    max: 36,
  });
  if (report.customers) {
    table({
      title: "Top customers",
      columns: [
        { label: "Customer", w: 0.32, bold: true, get: (r) => r.name },
        { label: "Country", w: 0.2, muted: true, get: (r) => r.country },
        { label: "Type", w: 0.12, muted: true, get: (r) => (r.returning ? "Returning" : "New") },
        { label: "Orders", w: 0.12, align: "right", get: (r) => r.orders.toLocaleString("en-US") },
        { label: "Net sales", w: 0.24, align: "right", bold: true, get: (r) => money(r.net) },
      ],
      rows: report.customers,
      max: 15,
    });
  }

  need(40);
  text(F.regular, 7.5, "Net sales = order totals (shipping and tax included) less refunds. Cancelled, refunded, failed and trashed orders are left out. Product sales = price × units, before order discounts. Locations come from the shipping address, or the customer's IP location when there is none.", M, y, { color: FAINT, noFit: true });

  // ── Footer on every page ──
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font(F.regular).fontSize(7.5).fillColor(FAINT);
    doc.text(`PAIRO Lifestyle · Sales Report · ${periodText(report.range)}`, M, H - 30, { width: CW / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, M + CW / 2, H - 30, { width: CW / 2, align: "right", lineBreak: false });
  }
}
