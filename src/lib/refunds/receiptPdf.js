import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { formatPriceFixed, isWholeCurrency } from "@/lib/money";

// Refund receipt: a one-page A4 PDF the store sends the customer as proof of a completed refund
// (download from the admin order page, or attached to the refund email).

const INK = "#1d1d1b";
const MUTED = "#6b665f";
const LINE = "#e3ded6";
const BRAND = "#3A2B25";
const OK = "#2f6f1a";

const ASSET_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "assets");
function readAsset(...parts) {
  try {
    return fs.readFileSync(path.join(ASSET_DIR, ...parts));
  } catch {
    return null;
  }
}

function setupFonts(doc) {
  const fonts = { bold: "Helvetica-Bold", semi: "Helvetica-Bold", regular: "Helvetica" };
  for (const [key, file] of [["bold", "Poppins-Bold.ttf"], ["semi", "Poppins-SemiBold.ttf"], ["regular", "Poppins-Regular.ttf"]]) {
    const buf = readAsset("fonts", file);
    if (!buf) continue;
    try {
      doc.registerFont(`rr-${key}`, buf);
      fonts[key] = `rr-${key}`;
    } catch {
      /* keep the built-in fallback */
    }
  }
  return fonts;
}

export function formatReceiptMoney(amount, currency = "USD") {
  const code = typeof currency === "string" && currency.trim() ? currency.trim().toUpperCase() : "USD";
  // Whole-number currencies (PKR) read like the rest of the store: "Rs 39,200".
  if (isWholeCurrency(code)) return formatPriceFixed(amount, code);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(amount) || 0);
  } catch {
    return `${code} ${(Number(amount) || 0).toFixed(2)}`;
  }
}

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

export function paymentMethodLabel(refund) {
  if (refund?.cardLast4) {
    const brand = refund.cardBrand ? refund.cardBrand.charAt(0).toUpperCase() + refund.cardBrand.slice(1) : "Card";
    return `${brand} ending in ${refund.cardLast4}`;
  }
  return "Original payment method";
}

/**
 * @param {{ order: object, refund: object }} params  `refund` must be a Completed entry of `order.refunds`.
 * @returns {Promise<Buffer>}
 */
export function buildRefundReceiptPdf({ order, refund }) {
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `Refund receipt ${refund.receiptNumber || ""}` } });
  const F = setupFonts(doc);
  const W = doc.page.width; // 595.28
  const M = 48;
  const currency = order.financials?.currency || "USD";
  const money = (n) => formatReceiptMoney(n, currency);
  const storeName = process.env.STORE_NAME || "PAIRO Lifestyle";
  const storeUrl = (process.env.NEXT_PUBLIC_BASE_URL || "https://pairolifestyle.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const storeEmail = process.env.STORE_EMAIL || process.env.FROM_EMAIL || "";

  // ── Header ──
  const logo = readAsset("pairo-wordmark.png");
  if (logo) {
    try { doc.image(logo, M, 44, { height: 26 }); } catch { doc.font(F.bold).fontSize(18).fillColor(BRAND).text(storeName, M, 46); }
  } else {
    doc.font(F.bold).fontSize(18).fillColor(BRAND).text(storeName, M, 46);
  }
  doc.font(F.bold).fontSize(20).fillColor(INK).text("Refund Receipt", M, 40, { width: W - 2 * M, align: "right" });
  doc.font(F.regular).fontSize(9).fillColor(MUTED).text(refund.receiptNumber || "", M, 66, { width: W - 2 * M, align: "right" });

  doc.moveTo(M, 92).lineTo(W - M, 92).lineWidth(1).strokeColor(LINE).stroke();

  // ── Refunded banner ──
  const bannerY = 108;
  doc.roundedRect(M, bannerY, W - 2 * M, 62, 6).fillColor("#f3f7f1").fill();
  doc.font(F.semi).fontSize(9).fillColor(OK).text("REFUND COMPLETED", M + 16, bannerY + 13);
  doc.font(F.bold).fontSize(22).fillColor(INK).text(money(refund.amounts?.total), M + 16, bannerY + 26);
  doc.font(F.regular).fontSize(9).fillColor(MUTED)
    .text(`Refunded to: ${paymentMethodLabel(refund)}`, M + 230, bannerY + 16, { width: W - 2 * M - 246, align: "right" })
    .text(`Date: ${formatDate(refund.completedAt)}`, M + 230, bannerY + 30, { width: W - 2 * M - 246, align: "right" });

  // ── Details grid ──
  let y = bannerY + 86;
  const colW = (W - 2 * M) / 2;
  const kv = (label, value, x, yy) => {
    doc.font(F.semi).fontSize(8).fillColor(MUTED).text(label.toUpperCase(), x, yy, { width: colW - 12, characterSpacing: 0.5 });
    doc.font(F.regular).fontSize(10).fillColor(INK).text(value || "—", x, yy + 12, { width: colW - 12 });
  };
  kv("Customer", order.shippingAddress?.fullName || order.customer?.email, M, y);
  kv("Order number", `#${order.orderNumber}`, M + colW, y);
  y += 38;
  kv("Email", order.customer?.email, M, y);
  kv("Order date", formatDate(order.createdAt), M + colW, y);
  y += 38;
  kv("Refund reason", refund.reason || "—", M, y);
  kv("Payment reference", refund.stripeRefundId || "—", M + colW, y);
  y += 50;

  // ── Items table ──
  const cols = { item: M, qty: M + 300, unit: M + 360, amount: W - M - 90 };
  doc.font(F.semi).fontSize(8).fillColor(MUTED);
  doc.text("ITEM", cols.item, y);
  doc.text("QTY", cols.qty, y, { width: 40, align: "center" });
  doc.text("UNIT PRICE", cols.unit, y, { width: 90, align: "right" });
  doc.text("AMOUNT", cols.amount, y, { width: 90, align: "right" });
  y += 14;
  doc.moveTo(M, y).lineTo(W - M, y).lineWidth(1.2).strokeColor(INK).stroke();
  y += 8;

  const lines = refund.items || [];
  if (!lines.length) {
    doc.font(F.regular).fontSize(10).fillColor(INK).text(refund.amounts?.shipping > 0 ? "Shipping refund" : "Refund adjustment", cols.item, y, { width: 290 });
    doc.text(money(refund.amounts?.total), cols.amount, y, { width: 90, align: "right" });
    y += 24;
  }
  for (const line of lines) {
    doc.font(F.semi).fontSize(10).fillColor(INK).text(line.name || "Item", cols.item, y, { width: 290 });
    const nameH = doc.heightOfString(line.name || "Item", { width: 290 });
    const sub = [line.variantTitle, line.sku ? `SKU ${line.sku}` : ""].filter(Boolean).join(" · ");
    if (sub) doc.font(F.regular).fontSize(8.5).fillColor(MUTED).text(sub, cols.item, y + nameH + 1, { width: 290 });
    doc.font(F.regular).fontSize(10).fillColor(INK);
    doc.text(String(line.quantity), cols.qty, y, { width: 40, align: "center" });
    doc.text(money(line.unitPrice), cols.unit, y, { width: 90, align: "right" });
    doc.text(money(line.amount), cols.amount, y, { width: 90, align: "right" });
    y += nameH + (sub ? 16 : 6) + 8;
    doc.moveTo(M, y - 4).lineTo(W - M, y - 4).lineWidth(0.6).strokeColor(LINE).stroke();
  }

  // ── Totals ──
  y += 8;
  const tx = W - M - 220;
  const totalRow = (label, value, { bold = false, color = INK } = {}) => {
    doc.font(bold ? F.bold : F.regular).fontSize(bold ? 12 : 10).fillColor(bold ? INK : MUTED).text(label, tx, y, { width: 120 });
    doc.font(bold ? F.bold : F.regular).fontSize(bold ? 12 : 10).fillColor(color).text(value, tx + 120, y, { width: 100, align: "right" });
    y += bold ? 22 : 17;
  };
  const a = refund.amounts || {};
  if (lines.length) totalRow("Items", money(a.items));
  if (a.discount > 0) totalRow("Discount share", `-${money(a.discount)}`);
  if (a.tax > 0) totalRow("Tax", money(a.tax));
  if (a.shipping > 0) totalRow("Shipping", money(a.shipping));
  if (refund.amountOverridden && lines.length) totalRow("Adjustment", money(a.total - (a.items - a.discount + a.tax + a.shipping)));
  doc.moveTo(tx, y).lineTo(W - M, y).lineWidth(1.2).strokeColor(INK).stroke();
  y += 8;
  totalRow("Total refunded", money(a.total), { bold: true });

  // ── Order summary ──
  y += 14;
  const paid = Number(order.financials?.total) || 0;
  const refundedToDate = Number(order.payment?.refundedAmount) || 0;
  doc.roundedRect(M, y, W - 2 * M, 58, 6).fillColor("#f7f5f1").fill();
  const third = (W - 2 * M) / 3;
  const summary = [["Order total paid", money(paid)], ["Refunded to date", money(refundedToDate)], ["Net amount paid", money(Math.max(0, paid - refundedToDate))]];
  summary.forEach(([label, value], i) => {
    doc.font(F.semi).fontSize(8).fillColor(MUTED).text(label.toUpperCase(), M + 16 + i * third, y + 14, { width: third - 20 });
    doc.font(F.bold).fontSize(12).fillColor(INK).text(value, M + 16 + i * third, y + 28, { width: third - 20 });
  });
  y += 80;

  doc.font(F.regular).fontSize(9).fillColor(MUTED).text(
    "This refund has been sent to your original payment method. Depending on your bank, it usually appears on your statement within 5–10 business days. Keep this receipt for your records; quote the payment reference above if you contact your bank.",
    M, y, { width: W - 2 * M, lineGap: 2 }
  );

  // ── Footer ──
  const fy = doc.page.height - 56;
  doc.moveTo(M, fy).lineTo(W - M, fy).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.font(F.regular).fontSize(8.5).fillColor(MUTED).text(
    [storeName, storeUrl, storeEmail].filter(Boolean).join("  ·  "),
    M, fy + 12, { width: W - 2 * M, align: "center" }
  );

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}
