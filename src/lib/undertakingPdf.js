// Server only: the DHL undertaking letter as a US Letter PDF on the shipper's letterhead (the Farman Traders layout:
// centred logo, navy bar and address at the foot). What it says comes from src/lib/undertaking.js undertakingDocument().
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { fetchImageBuffer } from "./vendorPdf";

const NAVY = "#000080";
const GREEN = "#3a7d22";
const INK = "#1d2327";
const MUTED = "#5f6368";
const RULE = "#c9ccd1";
const ZEBRA = "#f5f6fa";

const PAGE = "LETTER"; // 612 × 792 pt, the letterhead's own size
const M = 56; // side margin
const FOOT_H = 70; // navy bar + address block
const BODY = 9;
const LINE_GAP = 1.5;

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
      doc.registerFont(`ut-${key}`, buf);
      fonts[key] = `ut-${key}`;
    } catch {
      /* keep the built-in fallback */
    }
  }
  return fonts;
}

/** The images the letter may print, fetched safely (vendorPdf's guard: public hosts or our own uploads only). */
export async function loadUndertakingImages(settings, signatory) {
  const logo = settings.letterhead.logoUrl ? await fetchImageBuffer(settings.letterhead.logoUrl) : null;
  const images = { logo: logo || readAsset("farman-traders-logo.png"), signature: null, stamp: null };
  if (settings.useSignatureImages) {
    if (signatory?.signatureUrl) images.signature = await fetchImageBuffer(signatory.signatureUrl);
    if (settings.stampUrl) images.stamp = await fetchImageBuffer(settings.stampUrl);
  }
  return images;
}

/**
 * @param {object} letter  undertakingDocument() output
 * @param {{ logo?: Buffer, signature?: Buffer, stamp?: Buffer }} images
 * @returns {Promise<Buffer>}
 */
export function buildUndertakingPdf(letter, images = {}) {
  const doc = new PDFDocument({ size: PAGE, margin: 0, bufferPages: true, info: { Title: `Undertaking ${letter.reference}`, Author: letter.letterhead.companyName } });
  const F = setupFonts(doc);
  const W = doc.page.width;
  const H = doc.page.height;
  const CW = W - 2 * M; // content width
  const bottom = H - FOOT_H - 10; // lowest y the body may reach

  // ── Letterhead (every page) ──
  const drawLetterhead = () => {
    let drawn = false;
    if (images.logo) {
      try {
        doc.image(images.logo, (W - 104) / 2, 22, { fit: [104, 54], align: "center", valign: "center" });
        drawn = true;
      } catch { /* fall through to the name */ }
    }
    if (!drawn) doc.font(F.bold).fontSize(20).fillColor(NAVY).text(letter.letterhead.companyName, M, 46, { width: CW, align: "center" });

    const fy = H - FOOT_H;
    doc.rect(0, fy, W, 5).fill(NAVY);
    doc.font(F.semi).fontSize(8.5).fillColor(INK);
    if (letter.letterhead.address) doc.text(letter.letterhead.address, M, fy + 16, { width: CW, align: "center", lineBreak: false });
    const contact = [
      letter.letterhead.phone ? `Tel : ${letter.letterhead.phone}` : "",
      letter.letterhead.email ? `Email : ${letter.letterhead.email}` : "",
    ].filter(Boolean).join("        ");
    if (contact) doc.text(contact, M, fy + 31, { width: CW, align: "center", lineBreak: false });
  };
  drawLetterhead();
  const TOP = 94; // first body line, under the logo
  let y = TOP;
  const newPage = () => {
    doc.addPage({ size: PAGE, margin: 0 });
    drawLetterhead();
    y = TOP;
  };
  const ensure = (h) => { if (y + h > bottom) newPage(); };

  // ── Addressee, date and reference ──
  const label = (t, x, yy, opts = {}) => doc.font(F.semi).fontSize(7).fillColor(MUTED).text(t.toUpperCase(), x, yy, { characterSpacing: 0.6, ...opts });
  const half = CW / 2;
  label("To", M, y);
  doc.font(F.regular).fontSize(BODY).fillColor(INK).text(letter.addressee || "DHL Express", M, y + 10, { width: half - 12 });
  const metaX = M + half;
  const metaRow = (k, v, yy) => {
    label(k, metaX, yy + 1.5, { width: half - 110, align: "right" });
    doc.font(F.regular).fontSize(BODY).fillColor(INK).text(v, W - M - 104, yy, { width: 104, align: "right" });
  };
  metaRow("Date", letter.date, y + 2);
  metaRow("Reference", letter.reference, y + 17);
  y += 36;

  // ── Title ──
  doc.font(F.bold).fontSize(14).fillColor(NAVY).text(letter.title, M, y, { width: CW, align: "center", characterSpacing: 0.8 });
  y += 21;
  doc.rect((W - 48) / 2, y, 48, 2).fill(GREEN);
  y += 14;

  // ── Shipment details (2 × 2 grid) ──
  const cells = [
    ["Waybill (AWB)", letter.waybill || "—"],
    ["Order", [letter.orderNumber ? `#${letter.orderNumber}` : "", letter.orderDate].filter(Boolean).join("  ·  ")],
    ["Shipper", letter.shipper],
    ["Consignee", letter.consignee || "—"],
  ];
  const cellW = CW / 2;
  const pad = 7;
  doc.font(F.regular).fontSize(BODY);
  const rowH = [0, 1].map((r) =>
    Math.max(...[0, 1].map((c) => 12 + doc.heightOfString(cells[r * 2 + c][1] || "—", { width: cellW - 2 * pad }))) + 2 * pad - 2,
  );
  const gridH = rowH[0] + rowH[1];
  doc.lineWidth(0.75).strokeColor(RULE).rect(M, y, CW, gridH).stroke();
  doc.moveTo(M + cellW, y).lineTo(M + cellW, y + gridH).stroke();
  doc.moveTo(M, y + rowH[0]).lineTo(M + CW, y + rowH[0]).stroke();
  cells.forEach(([k, v], i) => {
    const cx = M + (i % 2) * cellW + pad;
    const cy = y + (i < 2 ? 0 : rowH[0]) + pad;
    label(k, cx, cy);
    doc.font(F.regular).fontSize(BODY).fillColor(INK).text(v || "—", cx, cy + 11, { width: cellW - 2 * pad });
  });
  y += gridH + 14;

  // ── Opening ──
  const paragraph = (t, gapAfter = 8) => {
    doc.font(F.regular).fontSize(BODY);
    const h = doc.heightOfString(t, { width: CW, lineGap: LINE_GAP });
    ensure(h);
    doc.fillColor(INK).text(t, M, y, { width: CW, lineGap: LINE_GAP });
    y += h + gapAfter;
  };
  paragraph("Dear Sir/Madam,", 5);
  paragraph(letter.intro, 12);

  // ── Items ──
  const cols = [
    { key: "name", title: "Item", w: 178 },
    { key: "hsCode", title: "HS code", w: 66 },
    { key: "quantity", title: "Qty", w: 36, align: "center" },
    { key: "declared", title: "Material declared", w: CW - 178 - 66 - 36 },
  ];
  const cpad = 6;
  const drawHeader = () => {
    doc.rect(M, y, CW, 20).fill(NAVY);
    let x = M;
    for (const c of cols) {
      doc.font(F.semi).fontSize(8).fillColor("#ffffff").text(c.title, x + cpad, y + 6, { width: c.w - 2 * cpad, align: c.align || "left", lineBreak: false });
      x += c.w;
    }
    y += 20;
  };
  ensure(20 + 28);
  drawHeader();
  letter.items.forEach((item, i) => {
    doc.font(F.regular).fontSize(8.8);
    const h = Math.max(...cols.map((c) => doc.heightOfString(String(item[c.key] ?? "—") || "—", { width: c.w - 2 * cpad }))) + 2 * cpad;
    if (y + h > bottom) { newPage(); drawHeader(); }
    if (i % 2 === 1) doc.rect(M, y, CW, h).fill(ZEBRA);
    let x = M;
    for (const c of cols) {
      const value = String(item[c.key] ?? "") || "—";
      doc.font(c.key === "name" ? F.semi : F.regular).fontSize(8.8).fillColor(INK).text(value, x + cpad, y + cpad, { width: c.w - 2 * cpad, align: c.align || "left" });
      x += c.w;
    }
    doc.lineWidth(0.5).strokeColor(RULE).moveTo(M, y + h).lineTo(M + CW, y + h).stroke();
    y += h;
  });
  y += 12;

  // ── Declaration points ──
  const indent = 18;
  letter.points.forEach((point, i) => {
    doc.font(F.regular).fontSize(BODY);
    const h = doc.heightOfString(point, { width: CW - indent, lineGap: LINE_GAP });
    ensure(h);
    doc.font(F.semi).fillColor(NAVY).text(`${i + 1}.`, M, y, { width: indent, lineBreak: false });
    doc.font(F.regular).fillColor(INK).text(point, M + indent, y, { width: CW - indent, lineGap: LINE_GAP });
    y += h + 4;
  });

  // ── Signature and stamp, kept together near the foot of the last page ──
  const SIG_H = 86;
  if (y + 12 + SIG_H > bottom) newPage();
  const sy = Math.max(y + 12, bottom - SIG_H);
  const sigW = 210;
  if (images.signature) {
    try { doc.image(images.signature, M, sy, { fit: [sigW - 20, 40], valign: "bottom" }); } catch { /* blank space to sign */ }
  }
  const lineY = sy + 44;
  doc.lineWidth(0.75).strokeColor(INK).moveTo(M, lineY).lineTo(M + sigW, lineY).stroke();
  let ty = lineY + 6;
  if (letter.signatory) {
    doc.font(F.semi).fontSize(BODY).fillColor(INK).text(letter.signatory.name, M, ty, { width: sigW });
    ty += 13;
    if (letter.signatory.title) { doc.font(F.regular).fontSize(8.5).fillColor(MUTED).text(letter.signatory.title, M, ty, { width: sigW }); ty += 12; }
  } else {
    doc.font(F.regular).fontSize(8.5).fillColor(MUTED).text("Name and signature", M, ty, { width: sigW });
    ty += 12;
  }
  doc.font(F.regular).fontSize(8.5).fillColor(MUTED).text(letter.onBehalfOf, M, ty, { width: sigW + 60 });

  const stampD = 80;
  const stampX = W - M - stampD;
  const stampY = sy + 4;
  if (images.stamp) {
    try { doc.image(images.stamp, stampX, stampY, { fit: [stampD, stampD], align: "center", valign: "center" }); } catch { /* leave it blank */ }
  } else {
    doc.save().lineWidth(0.75).dash(3, { space: 3 }).strokeColor(RULE).circle(stampX + stampD / 2, stampY + stampD / 2, stampD / 2).stroke().restore();
    doc.font(F.regular).fontSize(7.5).fillColor(MUTED).text("Company stamp", stampX, stampY + stampD / 2 - 5, { width: stampD, align: "center" });
  }

  // ── Page numbers when the letter runs over ──
  const range = doc.bufferedPageRange();
  if (range.count > 1) {
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.font(F.regular).fontSize(7.5).fillColor(MUTED).text(`Page ${i + 1} of ${range.count}`, M, H - FOOT_H + 48, { width: CW, align: "right", lineBreak: false });
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}
