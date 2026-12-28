import { COUNTRY_NAMES_BY_CODE } from "@/lib/countries";
import { addDays, cleanTimeZone, dayKey, dayStart, DEFAULT_TIME_ZONE } from "@/lib/adminDashboard-dates";

/*
 * The Sales Report (Analytics › Sales Report, PDF and Excel): pure calculations over a list of sale orders.
 * Loading the orders is in src/lib/salesReport-server.js.
 *
 * Definitions match the Dashboard (src/lib/adminDashboard.js):
 *  - A sale is an order not in the Trash, whose status is not Cancelled/Refunded and whose payment is not
 *    Refunded/Failed. It counts on the day it was placed, in the viewer's time zone.
 *  - Net sales = order total (shipping and tax included) less the refunds recorded on it, never below 0.
 *  - Product sales = price x units of the product's lines, units refunded through item refunds left out
 *    (line value before order discounts, shipping and tax).
 *  - Location = the shipping address; when it has none, where the customer's IP was.
 *  - Sales target = one amount per calendar month (Settings saved on SiteConfig.commerce.salesTarget). A period
 *    that covers part of a month gets that month's target in proportion to its days.
 */

export const REPORT_RANGES = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "year", label: "This year" },
  { key: "lastYear", label: "Last year" },
  { key: "custom", label: "Custom" },
];
const RANGE_KEYS = REPORT_RANGES.map((r) => r.key);
export const MAX_REPORT_DAYS = 3660; // ten years
export const MAX_SALES_TARGET = 1_000_000_000;
const DAY_MS = 86_400_000;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const isDayKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const daysInMonth = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const monthAfter = (ym) => {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1));
  return d.toISOString().slice(0, 7);
};

/** The report period and the one of the same length right before it. Days are calendar days in `timeZone`. */
export function resolveReportRange({ range = "30d", from, to, now = new Date(), timeZone = DEFAULT_TIME_ZONE } = {}) {
  const tz = cleanTimeZone(timeZone);
  const today = dayKey(now, tz);
  let key = RANGE_KEYS.includes(range) ? range : "30d";
  let first;
  let last = today;
  const year = today.slice(0, 4);
  if (key === "today") first = today;
  else if (key === "7d") first = addDays(today, -6);
  else if (key === "month") first = `${today.slice(0, 7)}-01`;
  else if (key === "lastMonth") {
    last = addDays(`${today.slice(0, 7)}-01`, -1);
    first = `${last.slice(0, 7)}-01`;
  } else if (key === "year") first = `${year}-01-01`;
  else if (key === "lastYear") {
    first = `${+year - 1}-01-01`;
    last = `${+year - 1}-12-31`;
  } else if (key === "custom" && isDayKey(from) && isDayKey(to)) {
    first = from <= to ? from : to;
    last = from <= to ? to : from;
    if (last > today) last = today;
    if (first > last) first = last;
    if (daysBetween(first, last) + 1 > MAX_REPORT_DAYS) first = addDays(last, -(MAX_REPORT_DAYS - 1));
  } else {
    key = "30d";
    first = addDays(today, -29);
  }
  const days = daysBetween(first, last) + 1;
  const prevFirst = addDays(first, -days);
  const prevLast = addDays(first, -1);
  return {
    key, label: REPORT_RANGES.find((r) => r.key === key).label, today, days, first, last, prevFirst, prevLast, tz,
    start: dayStart(first, tz), end: dayStart(addDays(last, 1), tz),
    prevStart: dayStart(prevFirst, tz), prevEnd: dayStart(first, tz),
    // Long periods are charted by month, shorter ones by day.
    chartBy: days > 92 ? "month" : "day",
  };
}

// ─── Places ──────────────────────────────────────────────────────────────────────────────────

const COUNTRY_ALIASES = { USA: "US", "U.S.": "US", "U.S.A.": "US", "UNITED STATES OF AMERICA": "US", AMERICA: "US", UK: "GB", "GREAT BRITAIN": "GB", ENGLAND: "GB", SCOTLAND: "GB", WALES: "GB", UAE: "AE", KSA: "SA" };
let regionNames = null;
let nameToCode = null;
function regionName(code) {
  if (COUNTRY_NAMES_BY_CODE[code]) return COUNTRY_NAMES_BY_CODE[code];
  try {
    regionNames ||= new Intl.DisplayNames(["en"], { type: "region" });
    const name = regionNames.of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}
function codeForName(name) {
  if (!nameToCode) {
    nameToCode = new Map();
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const n = regionName(code);
        if (n) nameToCode.set(n.toUpperCase(), code);
      }
    }
    for (const [code, n] of Object.entries(COUNTRY_NAMES_BY_CODE)) nameToCode.set(n.toUpperCase(), code);
  }
  return nameToCode.get(name.toUpperCase()) || null;
}

function cleanText(v) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 120) : "";
}
function titleCase(v) {
  // Leave mixed case ("McAllen", "St. John's") as typed; fix all-lower / all-upper input.
  if (v !== v.toLowerCase() && v !== v.toUpperCase()) return v;
  return v.toLowerCase().replace(/(^|[\s\-'(./])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

/** { code, name } for a country given as a code ("US") or a name ("united states"). */
export function normalizeCountry(value) {
  const raw = cleanText(value);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const alias = COUNTRY_ALIASES[upper];
  if (alias) return { code: alias, name: regionName(alias) };
  if (/^[A-Z]{2}$/.test(upper)) {
    const name = regionName(upper);
    if (name) return { code: upper, name };
  }
  const code = codeForName(raw);
  if (code) return { code, name: regionName(code) };
  return { code: "", name: titleCase(raw) };
}

export const US_STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico" };
const CA_PROVINCES = { AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon" };
const AU_STATES = { NSW: "New South Wales", VIC: "Victoria", QLD: "Queensland", WA: "Western Australia", SA: "South Australia", TAS: "Tasmania", ACT: "Australian Capital Territory", NT: "Northern Territory" };
const STATE_CODES = { US: US_STATES, CA: CA_PROVINCES, AU: AU_STATES };

/** A state/province written out in full ("TX" in the US → "Texas"), else the text tidied up. */
export function normalizeState(value, countryCode) {
  const raw = cleanText(value);
  if (!raw) return "";
  const table = STATE_CODES[countryCode];
  const code = raw.toUpperCase().replace(/\./g, "");
  if (table?.[code]) return table[code];
  return titleCase(raw);
}

export const normalizeCity = (value) => titleCase(cleanText(value));

/** Where an order went: the shipping address, else the customer's IP location. */
export function orderPlace(order) {
  const a = order.shippingAddress || {};
  const ip = order.customer?.ipLocation || {};
  const useAddress = cleanText(a.country) || cleanText(a.city);
  const country = normalizeCountry(useAddress ? a.country : ip.countryCode || ip.country) || normalizeCountry(ip.countryCode || ip.country);
  const cc = country?.code || "";
  return {
    country: country?.name || "Unknown",
    countryCode: cc,
    state: normalizeState(useAddress ? a.state : ip.state, cc),
    city: normalizeCity(useAddress ? a.city : ip.city),
  };
}

// ─── Orders ──────────────────────────────────────────────────────────────────────────────────

export function orderNet(order) {
  const total = num(order.financials?.total);
  return Math.max(0, total - num(order.payment?.refundedAmount));
}
export function lineUnits(item) {
  return Math.max(0, num(item.quantity) - num(item.refundedQuantity));
}

/** What kind of order this is, for the "Order types" table. */
export function orderType(order) {
  const method = order.payment?.method;
  if (method === "Custom Inquiry") return "Custom inquiry";
  if (method === "Custom Order") return "Custom jacket order";
  const items = order.items || [];
  if (items.some((i) => i.madeToMeasure?.enabled)) return "Made to Measure";
  if (items.some((i) => i.customization?.enabled)) return "Customized product";
  return "Standard";
}

function buyerKey(order) {
  const email = cleanText(order.customer?.email).toLowerCase();
  if (email) return email;
  return order.customer?.userId ? String(order.customer.userId) : `order:${order._id || order.orderNumber}`;
}

function share(rows, field = "net") {
  const total = rows.reduce((n, r) => n + r[field], 0);
  for (const r of rows) r.share = total > 0 ? r[field] / total : 0;
  return rows;
}

function tally(map, key, init, order, extra) {
  if (!map.has(key)) map.set(key, { ...init, orders: 0, units: 0, net: 0 });
  const row = map.get(key);
  row.orders += 1;
  row.units += (order.items || []).reduce((n, i) => n + lineUnits(i), 0);
  row.net += orderNet(order);
  if (extra) extra(row);
  return row;
}

const finish = (map, sortField = "net") =>
  share([...map.values()].map((r) => ({ ...r, net: round2(r.net) })))
    .sort((a, b) => b[sortField] - a[sortField] || b.orders - a.orders);

/** Sales target for the months the period covers, part months in proportion to their days. */
export function targetForPeriod(monthly, first, last) {
  const target = num(monthly);
  if (target <= 0) return 0;
  let total = 0;
  for (let ym = first.slice(0, 7); ym <= last.slice(0, 7); ym = monthAfter(ym)) {
    const dim = daysInMonth(ym);
    const from = ym === first.slice(0, 7) ? +first.slice(8) : 1;
    const to = ym === last.slice(0, 7) ? +last.slice(8) : dim;
    total += (target * (to - from + 1)) / dim;
  }
  return round2(total);
}

function totalsOf(orders) {
  const t = { orders: 0, gross: 0, refunds: 0, net: 0, items: 0, productSales: 0, discounts: 0, shipping: 0, tax: 0 };
  for (const o of orders) {
    const f = o.financials || {};
    t.orders += 1;
    t.gross += num(f.total);
    t.refunds += Math.min(num(f.total), num(o.payment?.refundedAmount));
    t.net += orderNet(o);
    t.discounts += num(f.discountTotal) + num(f.affiliateDiscountAmount);
    t.shipping += num(f.shippingCost);
    t.tax += num(f.tax);
    for (const i of o.items || []) {
      t.items += lineUnits(i);
      t.productSales += num(i.priceAtPurchase) * lineUnits(i);
    }
  }
  for (const k of Object.keys(t)) if (k !== "orders" && k !== "items") t[k] = round2(t[k]);
  t.aov = t.orders ? round2(t.net / t.orders) : 0;
  return t;
}

/**
 * The whole report from the period's sale orders.
 * @param {object} p
 * @param {object[]} p.orders sale orders placed in the period (lean)
 * @param {object[]} [p.prevOrders] sale orders of the previous period
 * @param {object} p.range from resolveReportRange
 * @param {Set<string>} [p.returningBuyers] buyer keys (email or id) who bought before the period
 * @param {Map<string,string[]>} [p.categoriesByProduct] product id → category names
 * @param {number} [p.monthlyTarget]
 * @param {number} [p.thisMonthNet] net sales of the current calendar month (for the target box)
 * @param {boolean} [p.withCustomers] include the top customers table
 */
export function summarizeSales({ orders = [], prevOrders = [], range, returningBuyers = new Set(), categoriesByProduct = new Map(), monthlyTarget = 0, thisMonthNet = 0, withCustomers = false, currency = "USD" }) {
  const totals = totalsOf(orders);
  const previous = totalsOf(prevOrders);

  const countries = new Map();
  const states = new Map();
  const cities = new Map();
  const products = new Map();
  const categories = new Map();
  const methods = new Map();
  const types = new Map();
  const statuses = new Map();
  const buyers = new Map();
  const days = new Map();

  for (const o of orders) {
    const place = orderPlace(o);
    tally(countries, place.country, { country: place.country, code: place.countryCode }, o);
    tally(states, `${place.country}|${place.state.toLowerCase()}`, { country: place.country, state: place.state || "Not given" }, o);
    tally(cities, `${place.country}|${place.state.toLowerCase()}|${place.city.toLowerCase()}`, { country: place.country, state: place.state, city: place.city || "Not given" }, o);
    tally(methods, o.payment?.method || "Other", { method: o.payment?.method || "Other" }, o);
    tally(types, orderType(o), { type: orderType(o) }, o);
    tally(statuses, o.status || "Pending", { status: o.status || "Pending" }, o);
    const bk = buyerKey(o);
    tally(buyers, bk, {
      key: bk,
      name: cleanText(o.shippingAddress?.fullName) || cleanText(o.customer?.email) || "Guest",
      email: cleanText(o.customer?.email),
      country: place.country,
      returning: returningBuyers.has(bk),
    }, o);
    const day = dayKey(new Date(o.createdAt), range.tz);
    const bucket = range.chartBy === "month" ? day.slice(0, 7) : day;
    const d = days.get(bucket) || { net: 0, orders: 0 };
    d.net += orderNet(o);
    d.orders += 1;
    days.set(bucket, d);

    const seenCats = new Set();
    for (const i of o.items || []) {
      const units = lineUnits(i);
      const sales = num(i.priceAtPurchase) * units;
      const pk = i.productId ? String(i.productId) : `name:${cleanText(i.name).toLowerCase()}`;
      if (!products.has(pk)) products.set(pk, { name: cleanText(i.name) || "Unnamed product", sku: cleanText(i.sku), units: 0, sales: 0, orders: new Set() });
      const p = products.get(pk);
      p.units += units;
      p.sales += sales;
      p.orders.add(String(o._id || o.orderNumber));
      if (!p.sku && i.sku) p.sku = cleanText(i.sku);
      const cats = (i.productId && categoriesByProduct.get(String(i.productId))) || ["Uncategorized"];
      for (const c of cats) {
        if (!categories.has(c)) categories.set(c, { category: c, units: 0, sales: 0, orders: new Set() });
        const row = categories.get(c);
        row.units += units;
        row.sales += sales;
        row.orders.add(String(o._id || o.orderNumber));
        seenCats.add(c);
      }
    }
  }

  const productRows = share([...products.values()].map((p) => ({ name: p.name, sku: p.sku, units: p.units, sales: round2(p.sales), orders: p.orders.size })), "sales")
    .sort((a, b) => b.units - a.units || b.sales - a.sales);
  const categoryRows = share([...categories.values()].map((c) => ({ category: c.category, units: c.units, sales: round2(c.sales), orders: c.orders.size })), "sales")
    .sort((a, b) => b.sales - a.sales);

  // Chart / monthly series with empty buckets filled in.
  const series = [];
  if (range.chartBy === "month") {
    for (let ym = range.first.slice(0, 7); ym <= range.last.slice(0, 7); ym = monthAfter(ym)) {
      series.push({ key: ym, net: round2(days.get(ym)?.net), orders: days.get(ym)?.orders || 0 });
    }
  } else {
    for (let i = 0; i < range.days; i++) {
      const k = addDays(range.first, i);
      series.push({ key: k, net: round2(days.get(k)?.net), orders: days.get(k)?.orders || 0 });
    }
  }

  const monthMap = new Map();
  for (const o of orders) {
    const ym = dayKey(new Date(o.createdAt), range.tz).slice(0, 7);
    const m = monthMap.get(ym) || { net: 0, orders: 0 };
    m.net += orderNet(o);
    m.orders += 1;
    monthMap.set(ym, m);
  }
  const months = [];
  for (let ym = range.first.slice(0, 7); ym <= range.last.slice(0, 7); ym = monthAfter(ym)) {
    const from = ym === range.first.slice(0, 7) ? range.first : `${ym}-01`;
    const to = ym === range.last.slice(0, 7) ? range.last : `${ym}-${String(daysInMonth(ym)).padStart(2, "0")}`;
    const target = targetForPeriod(monthlyTarget, from, to);
    const net = round2(monthMap.get(ym)?.net);
    months.push({ month: ym, from, to, net, orders: monthMap.get(ym)?.orders || 0, target, achieved: target > 0 ? net / target : null });
  }

  const periodTarget = targetForPeriod(monthlyTarget, range.first, range.last);
  const thisMonth = range.today.slice(0, 7);
  const dim = daysInMonth(thisMonth);
  const dayOfMonth = +range.today.slice(8);
  const remaining = Math.max(0, num(monthlyTarget) - num(thisMonthNet));
  const daysLeft = dim - dayOfMonth + 1; // today still counts

  const buyerRows = [...buyers.values()];
  const newBuyers = buyerRows.filter((b) => !b.returning).length;

  return {
    currency,
    range: { key: range.key, label: range.label, first: range.first, last: range.last, days: range.days, prevFirst: range.prevFirst, prevLast: range.prevLast, tz: range.tz, today: range.today, chartBy: range.chartBy },
    totals: { ...totals, customers: buyerRows.length, newCustomers: newBuyers, returningCustomers: buyerRows.length - newBuyers },
    previous,
    target: {
      monthly: round2(monthlyTarget),
      period: periodTarget,
      periodAchieved: periodTarget > 0 ? totals.net / periodTarget : null,
      thisMonth: {
        month: thisMonth,
        net: round2(thisMonthNet),
        achieved: monthlyTarget > 0 ? num(thisMonthNet) / monthlyTarget : null,
        remaining: round2(remaining),
        daysLeft,
        perDayNeeded: monthlyTarget > 0 && remaining > 0 ? round2(remaining / daysLeft) : 0,
        // Where the month is heading at its current daily pace.
        projected: round2((num(thisMonthNet) / dayOfMonth) * dim),
      },
    },
    series,
    months,
    countries: finish(countries),
    states: finish(states),
    cities: finish(cities),
    products: productRows,
    categories: categoryRows,
    paymentMethods: finish(methods),
    orderTypes: finish(types),
    statuses: finish(statuses, "orders"),
    customers: withCustomers ? share(buyerRows.map((b) => ({ ...b, net: round2(b.net) }))).sort((a, b) => b.net - a.net).slice(0, 50) : null,
  };
}

/** Clean a monthly target sent by the browser: a number from 0 to MAX_SALES_TARGET, two decimals. */
export function cleanSalesTarget(value) {
  if (value === "" || value === null || value === undefined) return 0;
  const n = typeof value === "string" ? Number(value.replace(/[,\s]/g, "")) : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_SALES_TARGET) return null;
  return round2(n);
}
