import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import Category from "@/models/Category";
import SiteConfig from "@/models/SiteConfig";
import { can } from "@/lib/rbac";
import { IS_SALE, NOT_TRASHED } from "@/lib/adminDashboard";
import { dayStart } from "@/lib/adminDashboard-dates";
import { resolveReportRange, summarizeSales, orderNet } from "@/lib/salesReport";

// Server side of the Sales Report: loads the period's sale orders and hands them to summarizeSales
// (src/lib/salesReport.js). Used by /api/admin/reports/sales for the screen, the PDF and the Excel file.

const MAX_ORDERS = 200_000;
const ORDER_FIELDS = [
  "orderNumber", "createdAt", "status",
  "payment.method", "payment.status", "payment.refundedAmount",
  "financials.total", "financials.subtotal", "financials.shippingCost", "financials.tax", "financials.discountTotal", "financials.affiliateDiscountAmount",
  "items.productId", "items.name", "items.sku", "items.priceAtPurchase", "items.quantity", "items.refundedQuantity",
  "items.madeToMeasure.enabled", "items.customization.enabled",
  "customer.userId", "customer.email",
  "customer.ipLocation.country", "customer.ipLocation.countryCode", "customer.ipLocation.state", "customer.ipLocation.city",
  "shippingAddress.fullName", "shippingAddress.country", "shippingAddress.state", "shippingAddress.city",
].join(" ");

const saleFilter = (from, to) => ({ ...NOT_TRASHED, createdAt: { $gte: from, $lt: to }, $expr: IS_SALE });

/** The monthly sales target (0 = none) and the store currency. */
export async function readSalesSettings() {
  await dbConnect();
  const cfg = await SiteConfig.findOne({ key: "main" }).select("commerce.storeCurrency commerce.salesTarget").lean();
  return {
    currency: cfg?.commerce?.storeCurrency || "USD",
    monthlyTarget: Number(cfg?.commerce?.salesTarget?.monthly) || 0,
    targetUpdatedAt: cfg?.commerce?.salesTarget?.updatedAt || null,
  };
}

/** Net sales of the current calendar month (in the time zone) up to now. */
export async function thisMonthNetSales(range, now = new Date()) {
  const start = dayStart(`${range.today.slice(0, 7)}-01`, range.tz);
  const rows = await Order.find(saleFilter(start, now)).select("financials.total payment.refundedAmount").lean();
  return rows.reduce((n, o) => n + orderNet(o), 0);
}

// Buyers of this period who had bought before it (by email, else customer id).
async function returningBuyerKeys(orders, before) {
  const emails = new Set();
  const ids = new Set();
  for (const o of orders) {
    const e = (o.customer?.email || "").trim().toLowerCase();
    if (e) emails.add(e);
    else if (o.customer?.userId) ids.add(String(o.customer.userId));
  }
  if (!emails.size && !ids.size) return new Set();
  const or = [];
  if (emails.size) or.push({ "customer.email": { $in: [...emails].map((e) => new RegExp(`^${e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")) } });
  if (ids.size) or.push({ "customer.userId": { $in: [...ids].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id)) } });
  const earlier = await Order.find({ ...NOT_TRASHED, createdAt: { $lt: before }, $expr: IS_SALE, $or: or }).select("customer.email customer.userId").lean();
  const keys = new Set();
  for (const o of earlier) {
    const e = (o.customer?.email || "").trim().toLowerCase();
    if (e) keys.add(e);
    if (o.customer?.userId) keys.add(String(o.customer.userId));
  }
  return keys;
}

async function categoriesFor(orders) {
  const ids = new Set();
  for (const o of orders) for (const i of o.items || []) if (i.productId) ids.add(String(i.productId));
  if (!ids.size) return new Map();
  const products = await Product.find({ _id: { $in: [...ids] } }).select("categories category").lean();
  const catIds = new Set(products.flatMap((p) => (p.categories || []).map(String)));
  const cats = catIds.size ? await Category.find({ _id: { $in: [...catIds] } }).select("name").lean() : [];
  const nameById = new Map(cats.map((c) => [String(c._id), c.name]));
  const out = new Map();
  for (const p of products) {
    const names = (p.categories || []).map((id) => nameById.get(String(id))).filter(Boolean);
    if (!names.length && p.category) names.push(p.category);
    if (names.length) out.set(String(p._id), [...new Set(names)]);
  }
  return out;
}

/**
 * The Sales Report for a signed-in staff member (who must hold analytics.view; checked by the route).
 * Top customers are included only for staff who may see customers.
 */
export async function loadSalesReport({ user, range, from, to, timeZone, now = new Date() } = {}) {
  await dbConnect();
  const r = resolveReportRange({ range, from, to, now, timeZone });
  const [settings, all, thisMonthNet] = await Promise.all([
    readSalesSettings(),
    Order.find(saleFilter(r.prevStart, r.end)).select(ORDER_FIELDS).sort({ createdAt: 1 }).limit(MAX_ORDERS).lean(),
    thisMonthNetSales(r, now),
  ]);
  const orders = all.filter((o) => o.createdAt >= r.start);
  const prevOrders = all.filter((o) => o.createdAt < r.start);
  const [returningBuyers, categoriesByProduct] = await Promise.all([returningBuyerKeys(orders, r.start), categoriesFor(orders)]);

  const report = summarizeSales({
    orders, prevOrders, range: r, returningBuyers, categoriesByProduct,
    monthlyTarget: settings.monthlyTarget, thisMonthNet,
    withCustomers: can(user, "customers.view"),
    currency: settings.currency,
  });
  report.generatedAt = now.toISOString();
  report.truncated = all.length >= MAX_ORDERS;
  return report;
}
