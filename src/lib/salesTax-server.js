import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import SiteConfig from "@/models/SiteConfig";
import { IS_SALE, NOT_TRASHED } from "@/lib/adminDashboard";
import { evaluateNexus, resolveTaxSettings, taxWindows, earliestWindowStart, TAX_TIME_ZONE } from "@/lib/salesTax";

// Server side of the US sales tax thresholds (see src/lib/salesTax.js).

const MAX_ORDERS = 300_000;
const ORDER_FIELDS = [
  "createdAt", "financials.total", "payment.refundedAmount",
  "shippingAddress.country", "shippingAddress.state", "shippingAddress.city",
  "customer.ipLocation.country", "customer.ipLocation.countryCode", "customer.ipLocation.state", "customer.ipLocation.city",
].join(" ");

export async function readTaxSettings() {
  await dbConnect();
  const cfg = await SiteConfig.findOne({ key: "main" }).select("commerce.storeCurrency commerce.salesTaxNexus").lean();
  return {
    // US sales tax thresholds are US state law amounts in dollars: this report stays in USD whatever the store
    // currency is (Settings > Site).
    currency: "USD",
    saved: cfg?.commerce?.salesTaxNexus || {},
    settings: resolveTaxSettings(cfg?.commerce?.salesTaxNexus || {}),
  };
}

/** Every US state's sales against its sales tax threshold, as of now. */
export async function loadNexusReport({ now = new Date() } = {}) {
  await dbConnect();
  const win = taxWindows(now, TAX_TIME_ZONE);
  const [{ currency, settings }, orders] = await Promise.all([
    readTaxSettings(),
    Order.find({ ...NOT_TRASHED, createdAt: { $gte: earliestWindowStart(win), $lte: now }, $expr: IS_SALE })
      .select(ORDER_FIELDS).limit(MAX_ORDERS).lean(),
  ]);
  const report = evaluateNexus({ orders, settings, now, tz: TAX_TIME_ZONE, currency });
  report.generatedAt = now.toISOString();
  report.truncated = orders.length >= MAX_ORDERS;
  return report;
}

/** The Dashboard strip: counts, and the states that need action or are close. */
export async function nexusSummary(now = new Date()) {
  const r = await loadNexusReport({ now });
  const pick = (s) => ({ code: s.code, name: s.name, status: s.status, progress: s.progress });
  return {
    ...r.totals,
    alertPercent: r.alertPercent,
    top: r.states.filter((s) => ["over", "soon", "close"].includes(s.status)).slice(0, 4).map(pick),
  };
}
