// Text helpers shared by the Sales Report screen, PDF and Excel file (browser-safe).

import { formatPriceFixed, isWholeCurrency } from "./money.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-05" → "Dec 5, 2026" */
export function dayText(key) {
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** "2026-12" → "December 2026" */
export function monthText(ym) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** "Dec 1 – 28, 2026", "Nov 29 – Dec 28, 2026", "Dec 28, 2026" */
export function periodText({ first, last }) {
  if (!first || !last) return "";
  if (first === last) return dayText(first);
  const [y1, m1, d1] = first.split("-").map(Number);
  const [y2, m2, d2] = last.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${MONTHS[m1 - 1]} ${d1} - ${d2}, ${y1}`;
  if (y1 === y2) return `${MONTHS[m1 - 1]} ${d1} - ${MONTHS[m2 - 1]} ${d2}, ${y1}`;
  return `${dayText(first)} - ${dayText(last)}`;
}

/** Money in the store currency: formatMoney(1234.5, "USD") → "$1,234.50" */
export function formatReportMoney(value, currency = "USD", decimals = 2) {
  const n = Number(value) || 0;
  // Whole-number currencies (PKR) read like the rest of the store: "Rs 39,200".
  if (isWholeCurrency(currency)) return formatPriceFixed(n, currency);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  } catch {
    return `${currency} ${n.toFixed(decimals)}`;
  }
}

export const pctText = (v, digits = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : `${(v * 100).toFixed(digits)}%`);

/** Change from b to a as { text, dir }: "+12.5%", "new", "-". */
export function changeText(a, b) {
  if (!b) return a ? { text: "new", dir: 1 } : { text: "-", dir: 0 };
  const v = (a - b) / b;
  if (Math.abs(v) < 0.0005) return { text: "0.0%", dir: 0 };
  return { text: `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`, dir: v > 0 ? 1 : -1 };
}

/** File name for downloads: pairo-sales-report-2026-12-01-to-2026-12-28.pdf */
export const reportFileName = (range, ext) => `pairo-sales-report-${range.first}${range.first === range.last ? "" : `-to-${range.last}`}.${ext}`;
