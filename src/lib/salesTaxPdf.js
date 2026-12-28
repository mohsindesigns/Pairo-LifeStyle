import PDFDocument from "pdfkit";
import { INK, BROWN, MUTED, FAINT, LINE, CREAM, GREEN, RED, BAR, readAsset, setupFonts, fit } from "@/lib/salesReportPdf";
import { formatReportMoney, dayText } from "@/lib/salesReportText";
import { PERIODS, ruleText } from "@/lib/salesTax";

// US sales tax thresholds as an A4 PDF: counts, the states that need attention, then every state.

const W = 595.28;
const H = 841.89;
const M = 40;
const CW = W - M * 2;
const BOTTOM = H - 50;
const AMBER = "#9A6700";

export const STATUS_COLOR = { over: RED, soon: RED, close: AMBER, under: MUTED, registered: GREEN, noTax: FAINT };

export function buildSalesTaxPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: `US Sales Tax Thresholds ${report.today}`, Author: "PAIRO Lifestyle" } });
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
  const money = (v, d = 0) => formatReportMoney(v, report.currency, d);
  const t = report.totals;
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
      doc.roundedRect(M, 30, 118, 36, 4).fill("#FFFFFF");
      doc.image(logo, M + 10, 37, { fit: [98, 22], align: "center", valign: "center" });
      logoDrawn = true;
    } catch {
      /* fall back to text */
    }
  }
  if (!logoDrawn) text(F.bold, 18, "PAIRO", M, 36, { color: "#FFFFFF", spacing: 4 });
  text(F.bold, 18, "US Sales Tax Thresholds", M, 26, { color: "#FFFFFF", align: "right" });
  text(F.regular, 10, `As of ${dayText(report.today)}`, M, 52, { color: "#EADFD3", align: "right" });
  text(F.regular, 8, `Warning at ${report.alertPercent}% of a threshold · amounts in ${report.currency}`, M, 67, { color: "#CDBBA9", align: "right" });
  y = 116;

  // ── Counts ──
  const tiles = [
    ["Must register", t.over, RED],
    ["Register soon", t.soon, RED],
    [`Close (${report.alertPercent}%+)`, t.close, AMBER],
    ["Registered", t.registered, GREEN],
    ["US sales (12 mo)", money(t.usNet12), INK],
  ];
  const tw = CW / tiles.length;
  doc.roundedRect(M, y, CW, 62, 6).fill(CREAM);
  tiles.forEach(([label, value, color], i) => {
    const x = M + i * tw + 14;
    text(F.semi, 7.5, label.toUpperCase(), x, y + 14, { color: MUTED, width: tw - 20, spacing: 0.5 });
    text(F.bold, 17, typeof value === "number" ? String(value) : value, x, y + 29, { width: tw - 20, color: typeof value === "number" && value === 0 ? MUTED : color });
  });
  y += 78;

  const attention = report.states.filter((s) => ["over", "soon", "close"].includes(s.status));
  if (!attention.length) {
    doc.roundedRect(M, y, CW, 30, 6).lineWidth(0.6).strokeColor(LINE).stroke();
    text(F.regular, 9, `No state is over or close to its threshold. ${t.registered ? `Registered in ${t.registered} state${t.registered === 1 ? "" : "s"}.` : ""}`, M + 14, y + 10, { color: GREEN, width: CW - 28 });
    y += 46;
  }

  const table = ({ title, note, columns, rows }) => {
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
    rows.forEach((row) => {
      const h = row.message && row.status !== "under" && row.status !== "noTax" ? 27 : 17;
      if (y + h > BOTTOM) {
        newPage();
        text(F.semi, 9, `${title} (continued)`, M, y, { color: MUTED });
        y += 16;
        header();
      }
      let x = M;
      columns.forEach((c, i) => {
        if (c.bar) {
          const bw = widths[i] - 12;
          const r = Math.max(0, Math.min(1, row.progress || 0));
          doc.roundedRect(x + 6, y + 7, bw - 34, 4, 2).fill("#E3D8CA");
          if (r > 0 && row.status !== "noTax") doc.roundedRect(x + 6, y + 7, Math.max(4, (bw - 34) * r), 4, 2).fill(STATUS_COLOR[row.status] === MUTED ? BAR : STATUS_COLOR[row.status]);
          text(F.semi, 8, row.status === "noTax" ? "-" : `${Math.floor((row.progress || 0) * 100)}%`, x + bw - 26, y + 4.5, { width: 32, align: "right" });
        } else {
          const v = c.get(row);
          text(c.bold ? F.semi : F.regular, 8.5, v, x + 6, y + 4.5, { width: widths[i] - 12, align: c.align || "left", color: c.color ? c.color(row) : c.muted ? MUTED : INK });
        }
        x += widths[i];
      });
      if (h > 17) text(F.regular, 7.5, row.message, M + 6, y + 16, { color: STATUS_COLOR[row.status], width: CW - 12 });
      y += h;
      doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(0.4).strokeColor(LINE).stroke();
    });
    y += 16;
  };

  // "$100K" style amounts so a threshold fits its column.
  const short = (v) => (v >= 1000 && v % 1000 === 0 ? `$${(v / 1000).toLocaleString("en-US")}K` : money(v));
  const cols = [
    { label: "State", w: 0.15, bold: true, get: (r) => r.name },
    { label: "Threshold", w: 0.2, get: (r) => (r.rule ? ruleText(r.rule, short) : "No sales tax") },
    { label: "Period", w: 0.15, muted: true, get: (r) => (r.rule ? `${PERIODS[r.rule.period].short}${r.custom ? " *" : ""}` : "-") },
    { label: "Sales", w: 0.14, align: "right", bold: true, get: (r) => money(r.net) },
    { label: "Orders", w: 0.09, align: "right", get: (r) => r.orders.toLocaleString("en-US") },
    { label: "Progress", w: 0.13, bar: true },
    { label: "Status", w: 0.14, bold: true, color: (r) => STATUS_COLOR[r.status], get: (r) => r.statusLabel },
  ];
  if (attention.length) table({ title: "States that need attention", note: "Over or close to the threshold", columns: cols, rows: attention });
  table({ title: "All states", note: "* = rule set by your team", columns: cols, rows: report.states });

  need(70);
  text(F.regular, 7.5,
    `How this is counted: orders shipped to each state (or, with no address, the customer's IP location); sales = order total including shipping and tax, less refunds; cancelled, refunded, failed and trashed orders are left out. "Sales" is the counting window closest to the threshold. ` +
    `Built-in thresholds were checked in ${report.rulesChecked}. State rules change and some states count only retail or taxable sales, so confirm with your accountant or the state's tax department before you register. This report is a tracking aid, not tax advice.` +
    (t.noState12 ? ` ${t.noState12} US order${t.noState12 === 1 ? "" : "s"} in the last 12 months had no state and are not counted in any state.` : ""),
    M, y, { color: FAINT, noFit: true });

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font(F.regular).fontSize(7.5).fillColor(FAINT);
    doc.text(`PAIRO Lifestyle · US Sales Tax Thresholds · ${dayText(report.today)}`, M, H - 30, { width: CW / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, M + CW / 2, H - 30, { width: CW / 2, align: "right", lineBreak: false });
  }
}
