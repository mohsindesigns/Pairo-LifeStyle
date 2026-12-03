// Admin "Added to cart" analytics per product, built from the first-party analytics events
// (AnalyticsEvent, written by /api/analytics/collect) and the orders. Server only.
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import AnalyticsEvent from "@/models/AnalyticsEvent";
import Order from "@/models/Order";
import Customer from "@/models/Customer";
import { makeProductMatcher, variantOfItem } from "@/lib/cartStatsMatch";

const DAY = 24 * 60 * 60 * 1000;
const HISTORY_SCAN_LIMIT = 50000; // newest add/remove events scanned for one product's history
const HISTORY_ROWS = 500;          // rows returned in the history table

// Orders that count as "ordered": not deleted, not cancelled, and not a failed / cancelled payment.
const LIVE_ORDER = { isDeleted: { $ne: true }, status: { $ne: "Cancelled" }, "payment.status": { $nin: ["Failed", "Cancelled"] } };

async function loadMatcher() {
  const products = await Product.find({}).select("name sku variantCombinations.sku variantCombinations.title").lean();
  return { match: makeProductMatcher(products), products };
}

/** When first-party tracking started (the oldest stored analytics event), or null. */
async function trackingSince() {
  const first = await AnalyticsEvent.findOne({}).sort({ createdAt: 1 }).select("createdAt").lean();
  return first?.createdAt || null;
}

/** { [productId]: { adds, units, adds30, lastAt, visitors, orderedUnits } } for every product with any activity. */
export async function getCartStats() {
  await dbConnect();
  const now = Date.now();
  const [{ match }, groups, ordered, since] = await Promise.all([
    loadMatcher(),
    AnalyticsEvent.aggregate([
      { $match: { name: "add_to_cart" } },
      { $unwind: "$items" },
      {
        $group: {
          _id: { p: "$items.productId", i: "$items.item_id", n: "$items.item_name" },
          adds: { $sum: 1 },
          units: { $sum: { $ifNull: ["$items.quantity", 1] } },
          adds30: { $sum: { $cond: [{ $gte: ["$createdAt", new Date(now - 30 * DAY)] }, 1, 0] } },
          lastAt: { $max: "$createdAt" },
          visitors: { $addToSet: "$visitorId" },
        },
      },
    ]).allowDiskUse(true),
    Order.aggregate([
      { $match: LIVE_ORDER },
      { $unwind: "$items" },
      { $match: { "items.productId": { $ne: null } } },
      { $group: { _id: "$items.productId", units: { $sum: { $ifNull: ["$items.quantity", 1] } } } },
    ]),
    trackingSince(),
  ]);

  const stats = {};
  const visitorSets = {};
  for (const g of groups) {
    const id = match({ productId: g._id.p, item_id: g._id.i, item_name: g._id.n });
    if (!id) continue;
    const s = (stats[id] ||= { adds: 0, units: 0, adds30: 0, lastAt: null, visitors: 0, orderedUnits: 0 });
    s.adds += g.adds;
    s.units += g.units;
    s.adds30 += g.adds30;
    if (!s.lastAt || g.lastAt > s.lastAt) s.lastAt = g.lastAt;
    const set = (visitorSets[id] ||= new Set());
    for (const v of g.visitors) if (v) set.add(v);
  }
  for (const [id, set] of Object.entries(visitorSets)) stats[id].visitors = set.size;
  for (const o of ordered) {
    const id = String(o._id);
    (stats[id] ||= { adds: 0, units: 0, adds30: 0, lastAt: null, visitors: 0, orderedUnits: 0 }).orderedUnits = o.units;
  }
  return { stats, trackingSince: since };
}

const tally = (rows, key) => {
  const out = {};
  for (const r of rows) { const k = r[key] || "Unknown"; out[k] = (out[k] || 0) + 1; }
  return Object.entries(out).sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count }));
};

/**
 * Complete add-to-cart history of one product: every add (newest first), with size, quantity, price, where the
 * shopper came from, their device, and whether that visit ended in a purchase of this product; plus a summary.
 * Customer names are included only when showCustomers is true (the viewer may see customers).
 */
export async function getProductCartHistory(productId, { showCustomers = false } = {}) {
  await dbConnect();
  const product = await Product.findById(productId).select("name sku variantCombinations.sku variantCombinations.title").lean();
  if (!product) return null;
  const id = String(product._id);
  const { match } = await loadMatcher();

  const fields = "name sessionId visitorId userId createdAt items path pageType device browser os country source medium campaign segment value currency";
  const raw = await AnalyticsEvent.find({ name: { $in: ["add_to_cart", "remove_from_cart"] } })
    .sort({ createdAt: -1 }).limit(HISTORY_SCAN_LIMIT).select(fields).lean();

  const adds = [];
  let removes = 0;
  for (const e of raw) {
    const item = (e.items || []).find((i) => match(i) === id);
    if (!item) continue;
    if (e.name === "remove_from_cart") { removes += 1; continue; }
    adds.push({ e, item });
  }

  // Did the visit (session) that added it go on to buy this product?
  const sessionIds = [...new Set(adds.map((a) => a.e.sessionId).filter(Boolean))];
  const purchases = sessionIds.length
    ? await AnalyticsEvent.find({ name: "purchase", sessionId: { $in: sessionIds } }).select("sessionId items createdAt transaction_id").lean()
    : [];
  const boughtIn = new Map(); // sessionId -> { at, transactionId }
  for (const p of purchases) {
    if ((p.items || []).some((i) => match(i) === id)) {
      const prev = boughtIn.get(p.sessionId);
      if (!prev || p.createdAt < prev.at) boughtIn.set(p.sessionId, { at: p.createdAt, transactionId: p.transaction_id || "" });
    }
  }

  let customers = new Map();
  if (showCustomers) {
    const userIds = [...new Set(adds.map((a) => a.e.userId && String(a.e.userId)).filter(Boolean))];
    if (userIds.length) {
      const rows = await Customer.find({ _id: { $in: userIds } }).select("name email").lean();
      customers = new Map(rows.map((c) => [String(c._id), { name: c.name || "", email: c.email || "" }]));
    }
  }

  const rows = adds.map(({ e, item }) => {
    const bought = boughtIn.get(e.sessionId);
    const customer = e.userId ? customers.get(String(e.userId)) : null;
    return {
      at: e.createdAt,
      quantity: Number(item.quantity) || 1,
      variant: variantOfItem(item, product),
      price: Number(item.price) || 0,
      page: e.pageType || "",
      path: e.path || "",
      device: e.device || "",
      browser: e.browser || "",
      os: e.os || "",
      country: e.country || "",
      source: [e.source || "direct", e.medium].filter(Boolean).join(" / "),
      campaign: e.campaign || "",
      shopper: e.userId ? (customer ? customer.name || customer.email : "Customer") : "Guest",
      visitor: e.visitorId ? String(e.visitorId).slice(0, 8) : "",
      purchased: !!(bought && bought.at >= e.createdAt),
      orderNumber: bought && bought.at >= e.createdAt ? bought.transactionId : "",
    };
  });

  const now = Date.now();
  const orderedAgg = await Order.aggregate([
    { $match: { ...LIVE_ORDER, "items.productId": product._id } },
    { $unwind: "$items" },
    { $match: { "items.productId": product._id } },
    { $group: { _id: null, units: { $sum: { $ifNull: ["$items.quantity", 1] } }, orders: { $addToSet: "$_id" } } },
  ]);
  const purchasedSessions = new Set(adds.filter((_, i) => rows[i].purchased).map((a) => a.e.sessionId)).size;

  const summary = {
    adds: rows.length,
    units: rows.reduce((n, r) => n + r.quantity, 0),
    visitors: new Set(adds.map((a) => a.e.visitorId).filter(Boolean)).size,
    adds7: rows.filter((r) => now - new Date(r.at).getTime() <= 7 * DAY).length,
    adds30: rows.filter((r) => now - new Date(r.at).getTime() <= 30 * DAY).length,
    removes,
    purchasedAdds: rows.filter((r) => r.purchased).length,
    purchasedVisits: purchasedSessions,
    orderedUnits: orderedAgg[0]?.units || 0,
    orders: orderedAgg[0]?.orders?.length || 0,
    firstAt: rows.length ? rows[rows.length - 1].at : null,
    lastAt: rows.length ? rows[0].at : null,
    bySize: tally(rows.filter((r) => r.variant), "variant"),
    bySource: tally(rows, "source"),
    byDevice: tally(rows, "device"),
    byCountry: tally(rows, "country"),
  };

  return {
    product: { _id: id, name: product.name, sku: product.sku || "" },
    trackingSince: await trackingSince(),
    summary,
    events: rows.slice(0, HISTORY_ROWS),
    truncated: rows.length > HISTORY_ROWS,
  };
}
