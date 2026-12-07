import dbConnect from "@/lib/db";
import Order from "@/models/Order";
import Product from "@/models/Product";
import Customer from "@/models/Customer";
import AbandonedCart from "@/models/AbandonedCart";
import AnalyticsSession from "@/models/AnalyticsSession";
import AnalyticsEvent from "@/models/AnalyticsEvent";
import SizeConfirmation from "@/models/SizeConfirmation";
import CustomJacketInquiry from "@/models/CustomJacketInquiry";
import CorporateGiftingInquiry from "@/models/CorporateGiftingInquiry";
import ProductQuestion from "@/models/ProductQuestion";
import Review from "@/models/Review";
import AffiliateApplication from "@/models/AffiliateApplication";
import CartReminderSettings from "@/models/CartReminderSettings";
import SiteConfig from "@/models/SiteConfig";
import { can } from "@/lib/rbac";

/*
 * Everything the admin Dashboard home shows (src/app/admin/page.js), for one date range and the
 * period of the same length right before it, computed with MongoDB aggregations in one pass per
 * collection. Served by GET /api/admin/dashboard. Nothing is cached: each call reads live data and
 * only computes the widgets the signed-in staff member may see.
 *
 * Definitions (shared by every widget, see also DATA-SOURCES of the approved mockup):
 *  - Time zone: the viewer's (sent by the browser, checked here), America/New_York when missing.
 *    Days, "today" and the chart buckets are calendar days in that zone.
 *  - A "sale" is an order that is not in the Trash (isDeleted), whose status is not Cancelled or
 *    Refunded, and whose payment.status is not Refunded or Failed (WooCommerce leaves cancelled,
 *    refunded and failed orders out of its sales reports).
 *  - Net sales of a sale = financials.total - payment.refundedAmount (never below 0). As on the
 *    Analytics screen, this is the order total the customer paid (shipping and tax included) less
 *    the refunds recorded on it; it is counted on the day the order was placed.
 *  - Orders = number of sales. Average order value = net sales / orders. Items sold = sum of the
 *    sales' items[].quantity.
 *  - Refunds = sum of the completed Order.refunds[].amounts.total, by the day each was completed,
 *    trashed orders excluded.
 *  - Product net sales = priceAtPurchase * quantity of the product's lines in sales (line value
 *    before order-level discounts, shipping and tax).
 *  - Visitors = distinct AnalyticsSession.visitorId with startedAt in the period (cookie-consented
 *    visitors only, as on Analytics > Visitors); conversion rate = sessions with a purchase /
 *    sessions. (Pairo's analytics also count add-to-cart and sign-up as "conversions"; the
 *    dashboard counts only purchases, by the time of the purchase.)
 */

export const DEFAULT_TIME_ZONE = "America/New_York";
export const RANGE_KEYS = ["today", "7d", "30d", "month", "custom"];
const MAX_CUSTOM_DAYS = 366;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------------------------
// Calendar days in the store's time zone.

const formatters = new Map();
function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
  }
  return formatters.get(tz);
}

/** A valid IANA time zone, else the default. */
export function cleanTimeZone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return DEFAULT_TIME_ZONE;
  try {
    formatter(tz);
    return tz;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function zoneParts(date, tz = DEFAULT_TIME_ZONE) {
  const p = Object.fromEntries(formatter(tz).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute, s: +p.second };
}

// Offset of the zone from UTC at `date`, in ms (negative in the US).
function zoneOffset(date, tz) {
  const p = zoneParts(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DD" of `date` in the zone. */
export function dayKey(date, tz = DEFAULT_TIME_ZONE) {
  const p = zoneParts(date, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Midnight (in the zone) starting day "YYYY-MM-DD", as a Date. */
export function dayStart(key, tz = DEFAULT_TIME_ZONE) {
  const [y, m, d] = key.split("-").map(Number);
  let t = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) t = Date.UTC(y, m - 1, d) - zoneOffset(new Date(t), tz);
  return new Date(t);
}

/** The day `n` days after "YYYY-MM-DD" (n may be negative). */
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const isDayKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * The selected period and the one before it. `range`: today | 7d | 30d | month | custom (with
 * from/to "YYYY-MM-DD", inclusive). Periods run up to the end of their last day; the previous
 * period has the same number of days and ends where the selected one starts.
 */
export function resolveRange({ range = "30d", from, to, now = new Date(), timeZone = DEFAULT_TIME_ZONE } = {}) {
  const tz = cleanTimeZone(timeZone);
  const today = dayKey(now, tz);
  let key = RANGE_KEYS.includes(range) ? range : "30d";
  let first;
  let last = today;
  if (key === "today") first = today;
  else if (key === "7d") first = addDays(today, -6);
  else if (key === "month") first = `${today.slice(0, 7)}-01`;
  else if (key === "custom" && isDayKey(from) && isDayKey(to)) {
    first = from <= to ? from : to;
    last = from <= to ? to : from;
    if (last > today) last = today;
    if (first > last) first = last;
    if (daysBetween(first, last) + 1 > MAX_CUSTOM_DAYS) first = addDays(last, -(MAX_CUSTOM_DAYS - 1));
  } else {
    key = "30d";
    first = addDays(today, -29);
  }
  const days = daysBetween(first, last) + 1;
  const prevFirst = addDays(first, -days);
  const prevLast = addDays(first, -1);
  return {
    key, today, days, first, last, prevFirst, prevLast, tz,
    start: dayStart(first, tz), end: dayStart(addDays(last, 1), tz),
    prevStart: dayStart(prevFirst, tz), prevEnd: dayStart(first, tz),
    // A single day is charted by hour, anything longer by day.
    hourly: days === 1,
  };
}

// Bucket keys of the period and of the previous one, position by position.
function bucketKeys(r) {
  if (r.hourly) {
    const hours = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
    return { cur: hours.map((h) => `${r.first} ${h}`), prev: hours.map((h) => `${r.prevFirst} ${h}`) };
  }
  return {
    cur: Array.from({ length: r.days }, (_, i) => addDays(r.first, i)),
    prev: Array.from({ length: r.days }, (_, i) => addDays(r.prevFirst, i)),
  };
}

// ---------------------------------------------------------------------------------------------
// Aggregation pieces.

const NOT_TRASHED = { isDeleted: { $ne: true } };
const IS_SALE = {
  $and: [
    { $not: [{ $in: ["$status", ["Cancelled", "Refunded"]] }] },
    { $not: [{ $in: [{ $ifNull: ["$payment.status", "Pending"] }, ["Refunded", "Failed"]] }] },
  ],
};
const NET = { $max: [0, { $subtract: [{ $ifNull: ["$financials.total", 0] }, { $ifNull: ["$payment.refundedAmount", 0] }] }] };
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const bucketExpr = (field, hourly, tz) => ({
  $dateToString: { format: hourly ? "%Y-%m-%d %H" : "%Y-%m-%d", date: field, timezone: tz },
});
const periodExpr = (field, start) => ({ $cond: [{ $gte: [field, start] }, "cur", "prev"] });

// Payment method as recorded on the order ("Card", "Cash on Delivery", "Custom Order", ...).
const METHOD_LABEL = { $ifNull: ["$payment.method", "Other"] };

/** Mongo filters of the "Needs your attention" counts (exported for the test). */
export const ATTENTION_FILTERS = {
  awaitingProcessing: { ...NOT_TRASHED, status: { $in: ["Pending", "Confirmed", "Processing"] } },
  packedNoTracking: { ...NOT_TRASHED, status: "Packed", "tracking.number": { $in: [null, ""] } },
  // Refund requests waiting for someone allowed to approve them (Orders > Refund Approvals).
  refundRequests: { ...NOT_TRASHED, "refunds.status": "Pending" },
};

// A cart some reminder email went to: the reminder sequence, or Pairo's earlier recovery email.
const REMINDED = {
  $or: [
    { $in: ["sent", { $ifNull: ["$reminders.status", []] }] },
    { $eq: ["$recoveryEmail.sent", true] },
  ],
};

function seriesFrom(rows, keys, field) {
  const map = new Map(rows.map((r) => [r._id, r]));
  return keys.map((k) => round2(map.get(k)?.[field] || 0));
}

// ---------------------------------------------------------------------------------------------

/** Which widgets this staff member may see: each follows the screen it links to. */
export function dashboardAccess(user) {
  return {
    sales: can(user, "analytics.view"),        // KPIs, chart, top products, payment methods
    visitors: can(user, "analytics.view"),     // Visitors, conversion rate (Analytics > Visitors)
    orders: can(user, "orders.view"),          // order numbers, statuses, refunds, carts, size replies
    submissions: can(user, "submissions.view"), // custom jacket and corporate gifting inquiries
    customers: can(user, "customers.view"),
    products: can(user, "products.view"),      // stock, product questions
    reviews: can(user, "reviews.view"),
    affiliates: can(user, "affiliates.view"),
  };
}

/** Orders menu badge: orders awaiting processing (null when the user may not see orders). */
export async function awaitingProcessingCount(user) {
  if (!can(user, "orders.view")) return null;
  await dbConnect();
  return Order.countDocuments(ATTENTION_FILTERS.awaitingProcessing);
}

export async function computeDashboard({ user, range, from, to, timeZone, now = new Date() } = {}) {
  await dbConnect();
  const access = dashboardAccess(user);
  const r = resolveRange({ range, from, to, now, timeZone });
  const keys = bucketKeys(r);
  const { start, end, prevStart } = r;
  const since7 = new Date(now.getTime() - 7 * DAY_MS);

  const none = Promise.resolve(null);
  const orderFacets = {};
  if (access.sales || access.customers) {
    if (access.sales) {
      orderFacets.totals = [
        { $match: { _isSale: true } },
        { $group: { _id: "$_period", net: { $sum: "$_net" }, orders: { $sum: 1 }, items: { $sum: { $sum: "$items.quantity" } } } },
      ];
      orderFacets.series = [
        { $match: { _isSale: true } },
        { $group: { _id: "$_bucket", net: { $sum: "$_net" }, orders: { $sum: 1 } } },
      ];
      orderFacets.products = [
        { $match: { _isSale: true } },
        { $unwind: "$items" },
        {
          $group: {
            _id: { p: "$_period", id: { $ifNull: ["$items.productId", "$items.name"] } },
            name: { $last: "$items.name" },
            units: { $sum: { $ifNull: ["$items.quantity", 0] } },
            sales: { $sum: { $multiply: [{ $ifNull: ["$items.priceAtPurchase", 0] }, { $ifNull: ["$items.quantity", 0] }] } },
          },
        },
      ];
      orderFacets.payments = [
        { $match: { _isSale: true, _period: "cur" } },
        { $group: { _id: METHOD_LABEL, orders: { $sum: 1 }, net: { $sum: "$_net" } } },
        { $sort: { net: -1 } },
      ];
    }
    if (access.customers) {
      orderFacets.buyers = [
        { $match: { _isSale: true, _period: "cur" } },
        {
          $group: {
            _id: { $toLower: { $ifNull: ["$customer.email", { $toString: "$customer.userId" }] } },
            email: { $first: "$customer.email" },
            guest: { $max: { $cond: [{ $eq: ["$customer.isGuest", true] }, 1, 0] } },
          },
        },
      ];
    }
  }

  const [cfg, orderAgg, refundAgg, visitAgg, statusAgg, recent, cartAgg, cart7, attention, stock, customerCounts] = await Promise.all([
    SiteConfig.findOne({ key: "main" }).select("commerce.storeCurrency").lean(),

    Object.keys(orderFacets).length
      ? Order.aggregate([
        { $match: { ...NOT_TRASHED, createdAt: { $gte: prevStart, $lt: end } } },
        { $project: { status: 1, payment: 1, financials: 1, items: 1, customer: 1, createdAt: 1 } },
        {
          $addFields: {
            _isSale: IS_SALE,
            _period: periodExpr("$createdAt", start),
            _bucket: bucketExpr("$createdAt", r.hourly, r.tz),
          },
        },
        { $addFields: { _net: { $cond: ["$_isSale", NET, 0] } } },
        { $facet: orderFacets },
      ]).then((x) => x[0])
      : none,

    access.orders
      ? Order.aggregate([
        { $match: { ...NOT_TRASHED, refunds: { $elemMatch: { status: "Completed", completedAt: { $gte: prevStart, $lt: end } } } } },
        { $project: { refunds: { status: 1, completedAt: 1, amounts: { total: 1 } } } },
        { $unwind: "$refunds" },
        { $match: { "refunds.status": "Completed", "refunds.completedAt": { $gte: prevStart, $lt: end } } },
        {
          $group: {
            _id: { p: periodExpr("$refunds.completedAt", start), b: bucketExpr("$refunds.completedAt", r.hourly, r.tz) },
            amount: { $sum: { $ifNull: ["$refunds.amounts.total", 0] } },
          },
        },
      ])
      : none,

    access.visitors
      ? Promise.all([
        AnalyticsSession.aggregate([
          { $match: { startedAt: { $gte: prevStart, $lt: end } } },
          { $project: { visitorId: 1, _period: periodExpr("$startedAt", start), _bucket: bucketExpr("$startedAt", r.hourly, r.tz) } },
          {
            $facet: {
              totals: [
                { $group: { _id: { p: "$_period", v: "$visitorId" }, sessions: { $sum: 1 } } },
                { $group: { _id: "$_id.p", visitors: { $sum: 1 }, sessions: { $sum: "$sessions" } } },
              ],
              series: [
                { $group: { _id: { b: "$_bucket", v: "$visitorId" }, sessions: { $sum: 1 } } },
                { $group: { _id: "$_id.b", visitors: { $sum: 1 }, sessions: { $sum: "$sessions" } } },
              ],
            },
          },
        ]).then((x) => x[0]),
        // Sessions with a purchase, by when it happened.
        AnalyticsEvent.aggregate([
          { $match: { name: "purchase", createdAt: { $gte: prevStart, $lt: end } } },
          { $group: { _id: "$sessionId", at: { $min: "$createdAt" } } },
          { $project: { _period: periodExpr("$at", start), _bucket: bucketExpr("$at", r.hourly, r.tz) } },
          {
            $facet: {
              totals: [{ $group: { _id: "$_period", converted: { $sum: 1 } } }],
              series: [{ $group: { _id: "$_bucket", converted: { $sum: 1 } } }],
            },
          },
        ]).then((x) => x[0]),
      ]).then(([visits, buys]) => {
        const merge = (rows, extra) => {
          const conv = new Map((extra || []).map((x) => [x._id, x.converted]));
          const ids = new Set([...(rows || []).map((x) => x._id), ...conv.keys()]);
          const byId = new Map((rows || []).map((x) => [x._id, x]));
          return [...ids].map((id) => ({ _id: id, visitors: byId.get(id)?.visitors || 0, sessions: byId.get(id)?.sessions || 0, converted: conv.get(id) || 0 }));
        };
        return { totals: merge(visits?.totals, buys?.totals), series: merge(visits?.series, buys?.series) };
      })
      : none,

    access.orders
      ? Order.aggregate([{ $match: NOT_TRASHED }, { $group: { _id: "$status", count: { $sum: 1 } } }])
      : none,

    access.orders
      ? Order.find(NOT_TRASHED)
        .sort({ createdAt: -1 })
        .limit(6)
        .select("orderNumber status createdAt financials.total financials.currency payment.method shippingAddress.fullName customer.email")
        .lean()
      : none,

    access.orders
      ? AbandonedCart.aggregate([
        { $match: { isDeleted: { $ne: true }, createdAt: { $gte: start, $lt: end } } },
        {
          $facet: {
            all: [{
              $group: {
                _id: null,
                carts: { $sum: 1 },
                reminded: { $sum: { $cond: [REMINDED, 1, 0] } },
                remindedOpen: { $sum: { $cond: [{ $and: [REMINDED, { $ne: ["$status", "recovered"] }] }, 1, 0] } },
                recovered: { $sum: { $cond: [{ $eq: ["$status", "recovered"] }, 1, 0] } },
                openValue: { $sum: { $cond: [{ $eq: ["$status", "active"] }, { $ifNull: ["$cartTotal", 0] }, 0] } },
              },
            }],
            recovered: [
              { $match: { status: "recovered" } },
              { $lookup: { from: "orders", localField: "orderId", foreignField: "_id", as: "o", pipeline: [{ $project: { "financials.total": 1 } }] } },
              {
                $group: {
                  _id: null,
                  value: { $sum: { $ifNull: ["$reminderRecovery.total", { $ifNull: [{ $first: "$o.financials.total" }, 0] }] } },
                },
              },
            ],
          },
        },
      ]).then((x) => x[0])
      : none,

    access.orders
      ? AbandonedCart.aggregate([
        { $match: { status: "active", isDeleted: { $ne: true }, createdAt: { $gte: since7 } } },
        { $group: { _id: null, carts: { $sum: 1 }, value: { $sum: { $ifNull: ["$cartTotal", 0] } } } },
      ]).then(async (x) => ({
        ...(x[0] || { carts: 0, value: 0 }),
        remindersOn: Boolean((await CartReminderSettings.findOne({ key: "main" }).select("enabled").lean())?.enabled),
      }))
      : none,

    Promise.all([
      access.orders ? Order.countDocuments(ATTENTION_FILTERS.refundRequests) : null,
      access.orders ? Order.countDocuments(ATTENTION_FILTERS.packedNoTracking) : null,
      access.orders ? SizeConfirmation.countDocuments({ unreadReplies: { $gt: 0 }, isDeleted: { $ne: true } }) : null,
      access.products ? ProductQuestion.countDocuments({ status: "Pending", isDeleted: { $ne: true } }) : null,
      access.reviews ? Review.countDocuments({ status: "Pending", isDeleted: { $ne: true } }) : null,
      // Only email-verified applications, as Affiliates > Applications lists them.
      access.affiliates ? AffiliateApplication.countDocuments({ status: { $in: ["Pending", "Under Review"] } }) : null,
      access.submissions ? CustomJacketInquiry.countDocuments({ status: "New", isDeleted: { $ne: true } }) : null,
      access.submissions ? CorporateGiftingInquiry.countDocuments({ status: "New", isDeleted: { $ne: true } }) : null,
    ]),

    access.products
      ? Product.aggregate([
        { $match: { status: "Published", isDeleted: { $ne: true } } },
        {
          $group: {
            _id: null,
            low: {
              $sum: {
                $cond: [{
                  $and: [
                    { $eq: ["$manageStock", true] },
                    { $gt: [{ $ifNull: ["$stock", 0] }, 0] },
                    // Same rule as the Products list's "Low stock" filter (threshold, 5 when unset).
                    { $lte: [{ $ifNull: ["$stock", 0] }, { $cond: [{ $gt: [{ $ifNull: ["$lowStockThreshold", 0] }, 0] }, "$lowStockThreshold", 5] }] },
                  ],
                }, 1, 0],
              },
            },
            out: {
              $sum: {
                $cond: [{
                  // Same rule as the Products list's "Out of stock" filter.
                  $and: [{ $eq: ["$manageStock", true] }, { $lte: [{ $ifNull: ["$stock", 0] }, 0] }],
                }, 1, 0],
              },
            },
          },
        },
      ]).then((x) => x[0] || { low: 0, out: 0 })
      : none,

    access.customers
      ? Promise.all([
        Customer.countDocuments({ role: { $ne: "admin" }, isDeleted: { $ne: true } }),
        Customer.countDocuments({ role: { $ne: "admin" }, isDeleted: { $ne: true }, createdAt: { $gte: start, $lt: end } }),
      ])
      : none,
  ]);

  const out = {
    generatedAt: now.toISOString(),
    timeZone: r.tz,
    currency: cfg?.commerce?.storeCurrency || "USD",
    access,
    range: {
      key: r.key, today: r.today, days: r.days, hourly: r.hourly,
      first: r.first, last: r.last, prevFirst: r.prevFirst, prevLast: r.prevLast,
      buckets: keys.cur, prevBuckets: keys.prev,
    },
  };

  // Sales: KPIs, chart, top products, payment methods.
  if (access.sales && orderAgg) {
    const t = Object.fromEntries((orderAgg.totals || []).map((x) => [x._id, x]));
    const tot = (p) => ({ net: round2(t[p]?.net), orders: t[p]?.orders || 0, items: t[p]?.items || 0 });
    out.sales = {
      cur: tot("cur"),
      prev: tot("prev"),
      series: {
        net: seriesFrom(orderAgg.series || [], keys.cur, "net"),
        orders: seriesFrom(orderAgg.series || [], keys.cur, "orders"),
        prevNet: seriesFrom(orderAgg.series || [], keys.prev, "net"),
        prevOrders: seriesFrom(orderAgg.series || [], keys.prev, "orders"),
      },
    };
    const prevById = new Map((orderAgg.products || []).filter((p) => p._id.p === "prev").map((p) => [String(p._id.id), p]));
    out.topProducts = (orderAgg.products || [])
      .filter((p) => p._id.p === "cur")
      .sort((a, b) => b.sales - a.sales || b.units - a.units)
      .slice(0, 5)
      .map((p) => {
        const id = String(p._id.id);
        const prev = prevById.get(id);
        return {
          id: /^[a-f0-9]{24}$/.test(id) ? id : null,
          name: p.name || "Product",
          units: p.units,
          sales: round2(p.sales),
          prevSales: round2(prev?.sales),
        };
      });
    out.payments = (orderAgg.payments || []).map((p) => ({ method: p._id || "Other", orders: p.orders, net: round2(p.net) }));
  }

  if (access.visitors && visitAgg) {
    const t = Object.fromEntries((visitAgg.totals || []).map((x) => [x._id, x]));
    const tot = (p) => ({ visitors: t[p]?.visitors || 0, sessions: t[p]?.sessions || 0, converted: t[p]?.converted || 0 });
    out.visitors = {
      cur: tot("cur"),
      prev: tot("prev"),
      series: {
        visitors: seriesFrom(visitAgg.series || [], keys.cur, "visitors"),
        sessions: seriesFrom(visitAgg.series || [], keys.cur, "sessions"),
        converted: seriesFrom(visitAgg.series || [], keys.cur, "converted"),
      },
    };
  }

  if (access.orders) {
    const rows = refundAgg || [];
    const sum = (p) => round2(rows.filter((x) => x._id.p === p).reduce((n, x) => n + x.amount, 0));
    const curRows = rows.filter((x) => x._id.p === "cur").map((x) => ({ _id: x._id.b, amount: x.amount }));
    out.refunds = { cur: sum("cur"), prev: sum("prev"), series: seriesFrom(curRows, keys.cur, "amount") };

    const byStatus = Object.fromEntries((statusAgg || []).map((s) => [s._id, s.count]));
    out.statusCounts = byStatus;
    out.totalOrders = Object.values(byStatus).reduce((n, c) => n + c, 0);
    out.recentOrders = (recent || []).map((o) => ({
      id: String(o._id),
      number: o.orderNumber,
      name: o.shippingAddress?.fullName || o.customer?.email || "Guest",
      status: o.status,
      method: o.payment?.method || "",
      total: round2(o.financials?.total),
      createdAt: o.createdAt,
    }));

    const a = cartAgg?.all?.[0] || {};
    out.abandoned = {
      carts: a.carts || 0,
      reminded: a.reminded || 0,
      remindedOpen: a.remindedOpen || 0,
      recovered: a.recovered || 0,
      recoveredValue: round2(cartAgg?.recovered?.[0]?.value),
      openValue: round2(a.openValue),
    };
  }

  // "Needs your attention": counts right now (not tied to the range).
  const [refundRequests, packedNoTracking, sizeReplies, questions, reviews, applications, customInquiries, giftingInquiries] = attention;
  out.attention = {};
  if (access.orders) {
    out.attention.awaitingProcessing = {
      count: ["Pending", "Confirmed", "Processing"].reduce((n, s) => n + (out.statusCounts[s] || 0), 0),
      pending: out.statusCounts.Pending || 0,
      confirmed: out.statusCounts.Confirmed || 0,
      processing: out.statusCounts.Processing || 0,
    };
    out.attention.packedNoTracking = { count: packedNoTracking };
    out.attention.refundRequests = { count: refundRequests };
    out.attention.sizeReplies = { count: sizeReplies };
  }
  if (access.products) out.attention.productQuestions = { count: questions };
  if (access.reviews) out.attention.reviews = { count: reviews };
  if (access.affiliates) out.attention.affiliateApplications = { count: applications };
  if (access.submissions) {
    out.attention.customInquiries = { count: customInquiries };
    out.attention.giftingInquiries = { count: giftingInquiries };
  }
  if (access.orders) out.attention.abandonedCarts = { count: cart7?.carts || 0, value: round2(cart7?.value), remindersOn: !!cart7?.remindersOn };
  if (access.products) {
    out.attention.lowStock = { count: stock?.low || 0 };
    out.attention.outOfStock = { count: stock?.out || 0 };
  }

  // Customers: new vs returning among the customers who bought in the period.
  if (access.customers && orderAgg) {
    const buyers = orderAgg.buyers || [];
    const emails = buyers.map((b) => b.email).filter(Boolean);
    const earlier = emails.length
      ? await Order.distinct("customer.email", { ...NOT_TRASHED, "customer.email": { $in: emails }, createdAt: { $lt: start } })
      : [];
    const seen = new Set(earlier.map((e) => String(e).toLowerCase()));
    const returning = buyers.filter((b) => seen.has(b._id)).length;
    out.customers = {
      ordering: buyers.length,
      new: buyers.length - returning,
      returning,
      guests: buyers.filter((b) => b.guest).length,
      newAccounts: customerCounts?.[1] || 0,
      total: customerCounts?.[0] || 0,
    };
  }

  return out;
}
