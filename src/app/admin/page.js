"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { currencySymbol } from "@/lib/money";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { menuPerms } from "@/components/admin/Sidebar";
import { WP } from "@/components/admin/wp";
import { Notice } from "@/components/admin/wp-list";
import Select from "@/components/ui/Select";
import { StatusPill, formatMoney } from "@/components/admin/ui";
import SalesChart from "@/components/admin/dashboard/SalesChart";
import DatePicker from "@/components/ui/DatePicker";

/*
 * The store's home: a date range (Today / 7 days / 30 days / This month / Custom, compared with
 * the period of the same length before it) drives the KPI tiles, the net sales chart, top
 * products, payment methods, abandoned carts and customers; "Needs your attention", recent orders
 * and orders by status are live counts. Every number comes from GET /api/admin/dashboard
 * (src/lib/adminDashboard.js, where each figure is defined); a widget the user may not see is
 * left out. Phones get the condensed layout of the approved mockup.
 */

const RANGES = [
  { key: "today", label: "Today", long: "Today" },
  { key: "7d", label: "7 days", long: "Last 7 days" },
  { key: "30d", label: "30 days", long: "Last 30 days" },
  { key: "month", label: "This month", long: "This month" },
];

const G = "#008a20";
const R = "#d63638";
const MUTED = "#646970";

const STATUS_ROWS = [
  { label: "Pending payment", keys: ["Pending"], color: "#a7aaad", href: "/admin/orders?status=Pending" },
  { label: "Confirmed", keys: ["Confirmed"], color: "#72aee6", href: "/admin/orders?status=Confirmed" },
  { label: "Processing", keys: ["Processing"], color: "#68de7c", href: "/admin/orders?status=Processing" },
  { label: "Packed", keys: ["Packed"], color: "#f0c33c", href: "/admin/orders?status=Packed" },
  { label: "Shipped / out for delivery", keys: ["Shipped", "Out for Delivery"], color: "#2271b1", href: "/admin/orders?status=Shipped" },
  { label: "Completed", keys: ["Delivered"], color: "#2e4453", href: "/admin/orders?status=Delivered" },
  { label: "Cancelled", keys: ["Cancelled"], color: "#c3c4c7", href: "/admin/orders?status=Cancelled" },
  { label: "Refunded", keys: ["Refunded"], color: R, href: "/admin/orders?status=Refunded" },
];
const PAY_COLORS = ["#2271b1", "#72aee6", "#c5d9ed", "#a7aaad", "#dcdcde", "#50575e"];
const PAY_SHORT = { "Cash on Delivery": "Cash on delivery", "Manual/Gift": "Manual / gift" };

const BOXES = [
  { key: "kpis", label: "Key figures" },
  { key: "target", label: "Sales target" },
  { key: "salesTax", label: "Sales tax thresholds" },
  { key: "chart", label: "Net sales" },
  { key: "attention", label: "Needs your attention" },
  { key: "products", label: "Top products" },
  { key: "orders", label: "Recent orders" },
  { key: "payments", label: "Sales by payment method" },
  { key: "statuses", label: "Orders by status" },
  { key: "carts", label: "Abandoned carts" },
  { key: "customers", label: "Customers" },
];
const HIDDEN_KEY = "admin_dashboard_hidden_widgets";

// The viewer's time zone: the dashboard counts days the way the person looking at it does.
function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";
  } catch {
    return "America/New_York";
  }
}

// ---- formatting -------------------------------------------------------------------------------

const dayDate = (key) => new Date(`${key.slice(0, 10)}T12:00:00Z`);
const fmtDay = (key, opts) => dayDate(key).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
const shortDay = (key) => fmtDay(key, { month: "short", day: "numeric" });
const hourLabel = (key) => {
  const h = Number(key.slice(11, 13));
  return `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
};

function spanText(a, b, withYear) {
  const y = (k) => k.slice(0, 4);
  if (a === b) return withYear ? fmtDay(a, { month: "short", day: "numeric", year: "numeric" }) : shortDay(a);
  if (!withYear) return `${shortDay(a)} – ${shortDay(b)}`;
  if (y(a) === y(b)) return `${shortDay(a)} – ${shortDay(b)}, ${y(b)}`;
  return `${fmtDay(a, { month: "short", day: "numeric", year: "numeric" })} – ${fmtDay(b, { month: "short", day: "numeric", year: "numeric" })}`;
}

const orderDate = (iso, tz) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${day}, ${time}`;
};

/** % change: { text: "+30.2%", dir: 1 | -1 | 0 }. A rise from nothing is "new". */
function change(cur, prev) {
  if (!prev) return cur ? { text: "new", plain: "new", dir: 1 } : { text: "0%", plain: "0%", dir: 0 };
  const v = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(v) < 0.05) return { text: "0%", plain: "0%", dir: 0 };
  const abs = Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1);
  return { text: `${v > 0 ? "+" : "-"}${abs}%`, plain: `${abs}%`, dir: v > 0 ? 1 : -1 };
}

function deltaNode(c, goodWhenUp = true, withSign = true) {
  if (c.dir === 0) return <span className="text-[12px]! font-semibold" style={{ color: MUTED }}>{c.text}</span>;
  const good = c.dir > 0 === goodWhenUp;
  return (
    <span className="text-[12px]! font-semibold" style={{ color: good ? G : R }}>
      {c.dir > 0 ? "▲ " : "▼ "}{withSign ? c.text : c.plain}
    </span>
  );
}

// 96 x 26 sparkline path.
function sparkPath(values) {
  const n = values.length;
  if (!n) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  return values.map((v, i) => {
    const x = n > 1 ? (i * 96) / (n - 1) : 48;
    const y = max === min ? 24 : 24 - ((v - min) / (max - min)) * 22;
    return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
}
const cumulative = (a) => { let s = 0; return a.map((v) => (s += v)); };
const runningRatio = (num, den, k = 1) => {
  let a = 0; let b = 0;
  return num.map((v, i) => { a += v; b += den[i]; return b ? (a / b) * k : 0; });
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- small pieces -----------------------------------------------------------------------------

const BOX = "bg-white border border-[#c3c4c7] shadow-[0_1px_1px_rgba(0,0,0,.04)] min-w-0";
const H2 = "m-0! px-3 py-[10px] border-b border-[#c3c4c7] text-[14px]! font-semibold! text-[#1d2327]! flex items-center gap-2 leading-[1.4]!";

function CalendarIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#50575e" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" />
    </svg>
  );
}
function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
  );
}
function Legend({ phone = false }) {
  const w = phone ? 12 : 14;
  return (
    <>
      <span className="inline-flex items-center gap-[5px]"><span style={{ width: w, height: 2, background: "#2271b1" }} />Net sales</span>
      <span className="inline-flex items-center gap-[5px]"><span style={{ width: w, borderTop: "2px dashed #8c8f94" }} />{phone ? "Previous" : "Previous period"}</span>
      <span className="inline-flex items-center gap-[5px]"><span style={{ width: phone ? 7 : 8, height: phone ? 9 : 10, background: "#c5d9ed" }} />{phone ? "Orders" : "Orders (right axis)"}</span>
    </>
  );
}

// ---- page -------------------------------------------------------------------------------------

export default function AdminDashboard() {
  const { data: session } = useSession();
  const perms = menuPerms(session?.user);

  const [range, setRange] = useState({ key: "30d", from: "", to: "" });
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState({ from: "", to: "" });
  const [interval, setInterval_] = useState("day");
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [panel, setPanel] = useState(""); // "", "options", "help"
  const [hidden, setHidden] = useState([]);
  const customRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a per-browser preference the server render cannot know.
      if (Array.isArray(saved)) setHidden(saved);
    } catch { /* storage unavailable */ }
  }, []);
  const toggleBox = (key) => setHidden((prev) => {
    const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    return next;
  });
  const show = (key) => !hidden.includes(key);

  const userKey = session?.user?.id || session?.user?.email || "";
  useEffect(() => {
    if (!userKey) return;
    if (range.key === "custom" && (!range.from || !range.to)) return;
    const ctl = new AbortController();
    const qs = new URLSearchParams({ range: range.key, tz: browserTimeZone() });
    if (range.key === "custom") { qs.set("from", range.from); qs.set("to", range.to); }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows the loading state of the new range.
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetch(`/api/admin/dashboard?${qs}`, { signal: ctl.signal, cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok || !j?.success) throw new Error(j?.error || "The dashboard could not be loaded.");
        setState({ loading: false, data: j.data, error: "" });
      })
      .catch((e) => { if (e.name !== "AbortError") setState((s) => ({ ...s, loading: false, error: e.message })); });
    return () => ctl.abort();
  }, [userKey, range.key, range.from, range.to]);

  // Close the custom-range box on an outside click or Escape.
  useEffect(() => {
    if (!customOpen) return;
    const down = (e) => { if (customRef.current && !customRef.current.contains(e.target)) setCustomOpen(false); };
    const key = (e) => { if (e.key === "Escape") setCustomOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [customOpen]);

  const d = state.data;
  // Money in the store currency ("$1,234.50" / "Rs 39,200").
  const storeCurrency = useStoreCurrency();
  const currency = d?.currency || storeCurrency;
  const money = useMemo(() => (v) => formatMoney(Number(v) || 0, currency), [currency]);
  const symbol = currencySymbol(currency);

  const pickRange = (key) => {
    if (key === "custom") {
      const today = d?.range?.today || new Date().toISOString().slice(0, 10);
      setDraft({ from: range.from || d?.range?.first || today, to: range.to || d?.range?.last || today });
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setRange({ key, from: "", to: "" });
  };
  const applyCustom = (e) => {
    e?.preventDefault();
    if (!draft.from || !draft.to) return;
    setRange({ key: "custom", from: draft.from, to: draft.to });
    setCustomOpen(false);
  };

  const quick = [
    perms.ordersCreate && { href: "/admin/orders/new", label: "Add New Order" },
    perms.productsCreate && { href: "/admin/products/new", label: "Add New Product" },
    perms.promotionsManage && { href: "/admin/discounts?action=new", label: "Create Coupon" },
    perms.pagesCreate && { href: "/admin/pages/new", label: "Add New Page" },
  ].filter(Boolean);

  // ---- derived view data ----
  const r = d?.range;
  const rangeName = r ? (r.key === "custom" ? spanText(r.first, r.last, false) : RANGES.find((x) => x.key === r.key)?.label) : "";
  const canWeek = r && !r.hourly && r.days >= 14;
  const byWeek = canWeek && interval === "week";

  const points = useMemo(() => {
    if (!d?.sales || !r) return [];
    const s = d.sales.series;
    const daily = r.buckets.map((k, i) => ({
      key: k, prevKey: r.prevBuckets[i], net: s.net[i], orders: s.orders[i], prevNet: s.prevNet[i],
    }));
    if (r.hourly) {
      return daily.map((p) => ({
        ...p, label: hourLabel(p.key),
        tip: `${hourLabel(p.key)}, ${shortDay(p.key)}`, prevTip: `${hourLabel(p.prevKey)}, ${shortDay(p.prevKey)}`,
      }));
    }
    if (byWeek) {
      const out = [];
      for (let i = 0; i < daily.length; i += 7) {
        const chunk = daily.slice(i, i + 7);
        const sum = (f) => Math.round(chunk.reduce((n, p) => n + p[f], 0) * 100) / 100;
        out.push({
          key: chunk[0].key, net: sum("net"), orders: sum("orders"), prevNet: sum("prevNet"),
          label: shortDay(chunk[0].key), tip: `Week of ${shortDay(chunk[0].key)}`, prevTip: shortDay(chunk[0].prevKey),
        });
      }
      return out;
    }
    return daily.map((p) => ({
      ...p, label: shortDay(p.key),
      tip: fmtDay(p.key, { weekday: "short", month: "short", day: "numeric" }), prevTip: shortDay(p.prevKey),
    }));
  }, [d, r, byWeek]);

  const kpis = [];
  if (d?.sales) {
    const { cur, prev, series } = d.sales;
    const aov = (t) => (t.orders ? t.net / t.orders : 0);
    kpis.push({ label: "Net sales", value: money(cur.net), c: change(cur.net, prev.net), prev: `vs ${money(prev.net)}`, spark: cumulative(series.net), href: "/admin/analytics" });
    kpis.push({ label: "Orders", value: cur.orders.toLocaleString("en-US"), c: change(cur.orders, prev.orders), prev: `vs ${prev.orders.toLocaleString("en-US")}`, spark: cumulative(series.orders), href: perms.ordersView ? "/admin/orders" : "/admin/analytics" });
    kpis.push({ label: "Average order value", value: money(aov(cur)), c: change(aov(cur), aov(prev)), prev: `vs ${money(aov(prev))}`, spark: runningRatio(series.net, series.orders), href: "/admin/analytics" });
  }
  if (d?.visitors) {
    const { cur, prev, series } = d.visitors;
    const rate = (t) => (t.sessions ? (t.converted / t.sessions) * 100 : 0);
    const diff = rate(cur) - rate(prev);
    const pts = Math.abs(diff) < 0.005 ? { text: "0.00 pts", plain: "0.00 pts", dir: 0 } : { text: `${diff > 0 ? "+" : "-"}${Math.abs(diff).toFixed(2)} pts`, plain: `${Math.abs(diff).toFixed(2)} pts`, dir: diff > 0 ? 1 : -1 };
    kpis.push({ label: "Visitors", value: cur.visitors.toLocaleString("en-US"), c: change(cur.visitors, prev.visitors), prev: `vs ${prev.visitors.toLocaleString("en-US")}`, spark: series.visitors, href: "/admin/site-analytics" });
    kpis.push({ label: "Conversion rate", value: `${rate(cur).toFixed(2)}%`, c: pts, prev: `vs ${rate(prev).toFixed(2)}%`, spark: runningRatio(series.converted, series.sessions, 100), href: "/admin/site-analytics" });
  }
  if (d?.refunds) {
    kpis.push({ label: "Refunds", value: money(d.refunds.cur), c: change(d.refunds.cur, d.refunds.prev), prev: `vs ${money(d.refunds.prev)}`, spark: cumulative(d.refunds.series), href: "/admin/orders?status=Refunded", downIsGood: true });
  }
  kpis.forEach((k) => {
    const good = k.c.dir === 0 || (k.c.dir > 0) !== !!k.downIsGood;
    k.sparkColor = good ? "#2271b1" : "#8c8f94";
    k.path = sparkPath(k.spark);
  });

  const at = d?.attention || {};
  const attention = [
    at.awaitingProcessing && { label: "Orders awaiting processing", count: at.awaitingProcessing.count, hint: `Pending ${at.awaitingProcessing.pending} · Confirmed ${at.awaitingProcessing.confirmed} · Processing ${at.awaitingProcessing.processing}`, href: "/admin/orders" },
    at.packedNoTracking && { label: "Packed, no tracking number yet", count: at.packedNoTracking.count, hint: "Add tracking so customers get the email", href: "/admin/orders?status=Packed" },
    at.refundRequests && { label: "Refund requests to approve", count: at.refundRequests.count, hint: "Requested by staff, waiting for approval", href: "/admin/orders/refunds" },
    at.sizeReplies && { label: "Size confirmation replies", count: at.sizeReplies.count, hint: "Customers answered about their size", href: "/admin/size-confirmations" },
    at.customInquiries && { label: "New custom jacket inquiries", count: at.customInquiries.count, hint: "Not contacted yet", href: "/admin/custom-jacket-inquiries" },
    at.giftingInquiries && { label: "New corporate gifting inquiries", count: at.giftingInquiries.count, hint: "Not contacted yet", href: "/admin/corporate-gifting-inquiries" },
    at.productQuestions && { label: "Product questions to answer", count: at.productQuestions.count, hint: "Shown on product pages once approved", href: "/admin/product-questions?status=Pending" },
    at.reviews && { label: "Reviews to moderate", count: at.reviews.count, hint: "Shown on product pages once approved", href: "/admin/reviews?status=Pending" },
    at.affiliateApplications && { label: "Affiliate applications", count: at.affiliateApplications.count, hint: "Pending review", href: "/admin/affiliates?view=requests" },
    at.abandonedCarts && { label: "Abandoned carts, last 7 days", count: at.abandonedCarts.count, hint: `${money(at.abandonedCarts.value)} left in carts · reminders ${at.abandonedCarts.remindersOn ? "on" : "off"}`, href: "/admin/abandoned-carts", color: "#72aee6" },
    at.lowStock && { label: "Low in stock", count: at.lowStock.count, hint: "At or below each product’s threshold", href: "/admin/products?stock=low" },
    at.outOfStock && { label: "Out of stock", count: at.outOfStock.count, hint: "Customers can’t order these", href: "/admin/products?stock=out" },
  ].filter(Boolean);
  const attnOpen = attention.filter((a) => a.count > 0);
  const attnClear = attention.filter((a) => !a.count).map((a) => a.label);

  const top = d?.topProducts || [];
  const maxTop = Math.max(0, ...top.map((t) => t.sales));
  const trend = (t) => {
    if (!t.prevSales) return { text: "new", color: "#50575e" };
    const v = Math.round(((t.sales - t.prevSales) / t.prevSales) * 100);
    return { text: `${v > 0 ? "+" : ""}${v}%`, color: v > 0 ? G : v < 0 ? R : "#50575e" };
  };
  const pays = d?.payments || [];
  const payTotal = pays.reduce((n, p) => n + p.net, 0);
  const statusRows = d?.statusCounts ? STATUS_ROWS.map((s) => ({ ...s, count: s.keys.reduce((n, k) => n + (d.statusCounts[k] || 0), 0) })) : [];
  const statusTotal = statusRows.reduce((n, s) => n + s.count, 0);
  const ab = d?.abandoned;
  const abPct = ab && ab.carts ? (ab.recovered / ab.carts) * 100 : 0;
  const cu = d?.customers;
  const newPct = cu && cu.ordering ? Math.round((cu.new / cu.ordering) * 100) : 0;
  const tz = d?.timeZone || browserTimeZone();

  const nothing = d && !d.access.sales && !d.access.orders && !d.access.customers && !d.access.products && !d.access.reviews && !d.access.affiliates;
  const chartTitle = r?.hourly ? "by hour" : byWeek ? "by week" : "by day";
  const chartAria = r ? `Net sales ${chartTitle}, ${spanText(r.first, r.last, false)}, with the previous period dashed and orders as bars` : "Net sales";
  const dim = state.loading && d ? "opacity-60 transition-opacity" : "";

  // ---- widgets (shared by both layouts where the mockup shows the same thing) ----
  const showChart = show("chart") && d?.sales;
  const showAttn = show("attention") && attention.length > 0;
  const showTop = show("products") && d?.topProducts;
  const showOrders = show("orders") && d?.recentOrders;
  const bottom = [
    show("payments") && d?.payments && "payments",
    show("statuses") && d?.statusCounts && "statuses",
    show("carts") && ab && "carts",
    show("customers") && cu && "customers",
  ].filter(Boolean);

  const rangeButtons = (
    <div className="relative" ref={customRef}>
      <div role="group" aria-label="Date range" className="inline-flex border border-[#c3c4c7] border-l-0 rounded-[3px] overflow-hidden text-[13px]!">
        {RANGES.map((x) => (
          <button key={x.key} type="button" aria-pressed={range.key === x.key} onClick={() => pickRange(x.key)}
            className={`px-3 leading-[28px]! border-l border-[#c3c4c7] cursor-pointer focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_#72aee6] ${range.key === x.key ? "bg-[#2271b1] text-white" : "bg-white text-[#2c3338]! hover:bg-[#f6f7f7]"}`}>
            {x.label}
          </button>
        ))}
        <button type="button" aria-pressed={range.key === "custom"} aria-expanded={customOpen} onClick={() => (customOpen ? setCustomOpen(false) : pickRange("custom"))}
          className={`px-[10px] leading-[28px]! border-l border-[#c3c4c7] inline-flex items-center gap-[6px] cursor-pointer focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_#72aee6] ${range.key === "custom" ? "bg-[#2271b1] text-white" : "bg-white text-[#2c3338]! hover:bg-[#f6f7f7]"}`}>
          <CalendarIcon />Custom
        </button>
      </div>
      {customOpen && (
        <form onSubmit={applyCustom} className={`${BOX} absolute left-0 top-[calc(100%+4px)] z-30 p-3 flex flex-wrap items-end gap-2 w-max shadow-[0_3px_6px_rgba(0,0,0,.12)]`}>
          <label className="text-[13px]! text-[#1d2327]!">From<DatePicker required value={draft.from} max={draft.to || r?.today} onChange={(e) => setDraft((v) => ({ ...v, from: e.target.value }))} className={`${WP.input} block w-[150px] mt-1`} /></label>
          <label className="text-[13px]! text-[#1d2327]!">To<DatePicker required value={draft.to} min={draft.from} max={r?.today} onChange={(e) => setDraft((v) => ({ ...v, to: e.target.value }))} className={`${WP.input} block w-[150px] mt-1`} /></label>
          <button type="submit" className={WP.btnPrimary}>Apply</button>
        </form>
      )}
    </div>
  );

  const kpiTile = (k, i, phone) => (
    <Link key={k.label} href={k.href}
      className={phone
        ? `${BOX} flex flex-col gap-[2px] px-3 py-[10px] text-[#3c434a]!`
        : `flex flex-col gap-1 pt-[14px] px-[14px] pb-[10px] text-[#3c434a]! hover:bg-[#f6f7f7] ${i < kpis.length - 1 ? "border-r border-[#f0f0f1]" : ""}`}>
      <span className={`${phone ? "text-[12px]!" : "text-[13px]!"} text-[#50575e]!`}>{k.label}</span>
      <span className={`${phone ? "text-[20px]! leading-[1.25]!" : "text-[22px]! leading-[1.2]!"} text-[#1d2327]! [font-variant-numeric:tabular-nums]`}>{k.value}</span>
      {phone ? deltaNode(k.c, !k.downIsGood) : (
        <span className="flex items-baseline gap-[6px] flex-wrap">{deltaNode(k.c, !k.downIsGood)}<span className="text-[12px]! text-[#646970]!">{k.prev}</span></span>
      )}
      {phone ? (
        <svg width="96" height="26" viewBox="0 0 96 26" aria-hidden="true" preserveAspectRatio="none" style={{ width: "100%", height: 16, marginTop: 2 }}>
          <path d={k.path} fill="none" stroke={k.sparkColor} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : (
        <svg width="96" height="26" viewBox="0 0 96 26" aria-hidden="true" style={{ marginTop: 4 }}>
          <path d={k.path} fill="none" stroke={k.sparkColor} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )}
    </Link>
  );

  // Monthly sales target (set in Analytics > Sales Report): this calendar month, whatever range is picked.
  const st = d?.salesTarget;
  const targetBox = (phone) => {
    if (!show("target") || !st) return null;
    if (!st.monthly) {
      return (
        <Link href="/admin/reports/sales" className={`${BOX} flex items-center gap-2 px-3 py-[9px] text-[#50575e]! hover:bg-[#f6f7f7]`}>
          <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0 bg-[#c3c4c7]" />
          <span className="flex-1">No monthly sales target set.</span>
          <span className="text-[#2271b1]! font-semibold">Set a target</span>
        </Link>
      );
    }
    const pct = Math.max(0, Math.min(1, st.achieved || 0));
    const done = st.achieved >= 1;
    const monthName = new Date(`${st.month}-15T00:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
    return (
      <Link href="/admin/reports/sales" className={`${BOX} flex ${phone ? "flex-col gap-[6px]" : "items-center gap-4"} px-3 py-[10px] text-[#3c434a]! hover:bg-[#f6f7f7]`}>
        <span className={`flex flex-col ${phone ? "" : "w-[260px] shrink-0"}`}>
          <span className="text-[12px]! text-[#646970]!">Sales target · {monthName}</span>
          <span className="text-[18px]! text-[#1d2327]! [font-variant-numeric:tabular-nums]">{money(st.net)} <span className="text-[13px]! text-[#646970]!">of {money(st.monthly)}</span></span>
        </span>
        <span className="flex-1 flex flex-col gap-[5px] min-w-0">
          <span aria-hidden="true" className="block h-2 rounded bg-[#f0f0f1] overflow-hidden">
            <span className="block h-2 rounded" style={{ width: `${pct * 100}%`, background: done ? G : "#2271b1" }} />
          </span>
          <span className="text-[12px]! text-[#50575e]!">
            <strong style={{ color: done ? G : "#1d2327" }}>{Math.round((st.achieved || 0) * 100)}% reached</strong>
            {st.remaining > 0 ? ` · ${money(st.remaining)} to go · ${money(st.perDayNeeded)} a day for ${st.daysLeft} day${st.daysLeft === 1 ? "" : "s"}` : " · target reached"}
          </span>
        </span>
        {!phone && <span className="text-[#2271b1]! font-semibold whitespace-nowrap">Sales report</span>}
      </Link>
    );
  };

  // US sales tax thresholds (Analytics > Sales Tax Thresholds): states over or close to their threshold.
  const tx = d?.salesTax;
  const taxBox = (phone) => {
    if (!show("salesTax") || !tx) return null;
    const act = tx.over + tx.soon;
    const color = act ? "#d63638" : tx.close ? "#dba617" : G;
    const names = tx.top.map((s) => `${s.name} ${Math.floor(s.progress * 100)}%`).join(" · ");
    const head = act
      ? `Sales tax: ${act} state${act === 1 ? "" : "s"} over the threshold, register to collect tax`
      : tx.close
        ? `Sales tax: ${tx.close} state${tx.close === 1 ? " is" : "s are"} close to the threshold`
        : "Sales tax: no state is close to its threshold";
    return (
      <Link href="/admin/reports/sales-tax" className={`${BOX} flex ${phone ? "flex-col gap-1" : "items-center gap-3"} px-3 py-[9px] text-[#3c434a]! hover:bg-[#f6f7f7]`} style={act ? { borderLeft: `4px solid ${color}` } : undefined}>
        <span className="flex items-center gap-2 min-w-0">
          <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
          <strong className="font-semibold" style={{ color: act ? "#8a2424" : "#1d2327" }}>{head}</strong>
        </span>
        {names && <span className="flex-1 min-w-0 text-[12px]! text-[#50575e]! truncate">{names}</span>}
        {!names && <span className="flex-1 text-[12px]! text-[#646970]!">{tx.registered ? `Registered in ${tx.registered} state${tx.registered === 1 ? "" : "s"}` : ""}</span>}
        {!phone && <span className="text-[#2271b1]! font-semibold whitespace-nowrap">Thresholds</span>}
      </Link>
    );
  };

  const dot = (a) => <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: a.count ? a.color || "#dba617" : "#00a32a" }} />;
  const countStyle = (a) => ({ color: a.count ? "#2271b1" : "#8c8f94" });

  return (
    <div className="min-w-0 max-w-full text-[13px]! text-[#3c434a]!">
      {/* ================= desktop ================= */}
      <div className="hidden min-[782px]:flex flex-col gap-4 px-5 pt-[10px] pb-5">
        <div className="flex items-center gap-2 pt-[9px] flex-wrap">
          <h1 className="m-0! mr-[6px]! text-[23px]! font-normal! leading-[1.3]! text-[#1d2327]!">Dashboard</h1>
          {quick.map((q) => <Link key={q.href} href={q.href} className={`${WP.btn} h-[30px] whitespace-nowrap`}>{q.label}</Link>)}
          <span className="ml-auto flex gap-[6px]">
            {[["options", "Screen Options"], ["help", "Help"]].map(([k, label]) => (
              <button key={k} type="button" aria-expanded={panel === k} onClick={() => setPanel((p) => (p === k ? "" : k))}
                className="inline-flex items-center gap-[5px] h-[30px] px-[10px] rounded-[3px] border border-[#c3c4c7] bg-white text-[#50575e]! text-[13px]! whitespace-nowrap cursor-pointer hover:text-[#1d2327] focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_#2271b1]">
                {label} <span className={panel === k ? "rotate-180" : ""}><Chevron /></span>
              </button>
            ))}
          </span>
        </div>

        {panel === "options" && (
          <fieldset className={`${BOX} px-4 py-3`}>
            <legend className="sr-only">Boxes</legend>
            <p className="m-0 mb-2 text-[13px]! font-semibold text-[#1d2327]!">Boxes</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {BOXES.map((b) => (
                <label key={b.key} className="inline-flex items-center gap-[6px] cursor-pointer">
                  <input type="checkbox" checked={show(b.key)} onChange={() => toggleBox(b.key)} />{b.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {panel === "help" && (
          <div className={`${BOX} px-4 py-3 space-y-2 max-w-full`}>
            <p className="m-0">The range buttons set the period for the figures, the chart, top products, payment methods, abandoned carts and customers; each is compared with the period of the same length just before it. Days are counted in your computer&rsquo;s time zone ({tz}).</p>
            <p className="m-0"><strong>Net sales</strong> are order totals less refunds, counting orders that are not cancelled, refunded, failed or in the Trash. <strong>Refunds</strong> are the refunds paid out in the period. <strong>Conversion rate</strong> is the share of visits that ended in a purchase (visitors who accepted analytics cookies).</p>
            <p className="m-0"><strong>Needs your attention</strong>, <strong>Recent orders</strong> and <strong>Orders by status</strong> show the store right now; each line opens the list it counts.</p>
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap">
          {rangeButtons}
          {r && (
            <span className="text-[#50575e]!">
              {spanText(r.first, r.last, true)} <span className="text-[#8c8f94]!">compared to</span> {spanText(r.prevFirst, r.prevLast, true)} (previous period)
            </span>
          )}
          {perms.analyticsView && (
            <Link href="/admin/analytics" className="ml-auto inline-flex items-center gap-1 font-semibold text-[#2271b1]! hover:text-[#135e96]">
              View reports
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </Link>
          )}
        </div>

        {state.error && <Notice type="error">{state.error}</Notice>}
        {!d && !state.error && <div className={`${BOX} px-3 py-3 text-[#646970]!`}>Loading…</div>}
        {nothing && <Notice type="info">Your role has no store data to show here. Use the menu on the left to reach the screens you can open.</Notice>}

        {d && (
          <div className={`flex flex-col gap-4 ${dim}`}>
            {show("kpis") && kpis.length > 0 && (
              <div className={`${BOX} grid grid-cols-3 min-[1180px]:[grid-template-columns:var(--kpi-cols)]`} style={{ "--kpi-cols": `repeat(${kpis.length}, minmax(0, 1fr))` }}>
                {kpis.map((k, i) => kpiTile(k, i, false))}
              </div>
            )}
            {targetBox(false)}
            {taxBox(false)}

            {(showChart || showAttn) && (
              <div className={`grid gap-4 items-start ${showChart && showAttn ? "min-[1100px]:grid-cols-[minmax(0,1fr)_352px]" : ""}`}>
                {showChart && (
                  <section className={BOX}>
                    <h2 className={H2}>
                      Net sales <span className="font-normal text-[#646970]! text-[13px]!">{chartTitle}</span>
                      <span className="ml-auto flex flex-wrap gap-[14px] text-[12px]! font-normal text-[#50575e]!"><Legend /></span>
                    </h2>
                    <div className="flex gap-6 px-3 pt-3">
                      {[["Net sales", money(d.sales.cur.net), change(d.sales.cur.net, d.sales.prev.net)],
                        ["Orders", d.sales.cur.orders.toLocaleString("en-US"), change(d.sales.cur.orders, d.sales.prev.orders)],
                        ["Items sold", d.sales.cur.items.toLocaleString("en-US"), change(d.sales.cur.items, d.sales.prev.items)]].map(([label, v, c]) => (
                        <div key={label}>
                          <div className="text-[12px]! text-[#646970]!">{label}</div>
                          <div className="text-[18px]! text-[#1d2327]!">{v} {deltaNode(c, true, false)}</div>
                        </div>
                      ))}
                      {canWeek && (
                        <div role="group" aria-label="Chart interval" className="ml-auto self-end inline-flex border border-[#c3c4c7] rounded-[3px] overflow-hidden text-[12px]!">
                          {["day", "week"].map((k, i) => (
                            <button key={k} type="button" aria-pressed={interval === k} onClick={() => setInterval_(k)}
                              className={`px-2 py-[2px] cursor-pointer ${i ? "border-l border-[#c3c4c7]" : ""} ${interval === k ? "bg-[#2271b1] text-white" : "bg-white text-[#2c3338]! hover:bg-[#f6f7f7]"}`}>
                              {k === "day" ? "Day" : "Week"}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 px-1 pb-[6px]">
                      <SalesChart points={points} money={money} symbol={symbol} ariaLabel={chartAria} />
                    </div>
                  </section>
                )}
                {showAttn && (
                  <section className={BOX}>
                    <h2 className={H2}>Needs your attention <span className="ml-auto text-[12px]! font-normal text-[#646970]!">right now</span></h2>
                    <ul className="list-none m-0 p-0">
                      {attention.map((a) => (
                        <li key={a.label} className="border-t border-[#f0f0f1] first:border-t-0">
                          <Link href={a.href} className="flex items-center gap-[10px] px-3 py-[7px] text-[#3c434a]! hover:bg-[#f6f7f7]">
                            {dot(a)}
                            <span className="flex-1 min-w-0 flex flex-col">
                              <span style={{ color: a.count ? "#1d2327" : MUTED, fontWeight: a.count ? 600 : 400 }}>{a.label}</span>
                              <span className="text-[12px]! text-[#646970]!">{a.count ? a.hint : "All clear"}</span>
                            </span>
                            <span className="min-w-[28px] text-right text-[15px]! font-semibold [font-variant-numeric:tabular-nums]" style={countStyle(a)}>{a.count}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}

            {(showTop || showOrders) && (
              <div className={`grid gap-4 items-start ${showTop && showOrders ? "min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" : ""}`}>
                {showTop && (
                  <section className={BOX}>
                    <h2 className={H2}>Top products <span className="font-normal text-[#646970]! text-[13px]!">by net sales</span>{perms.productsView && <Link href="/admin/products" className="ml-auto text-[13px]! font-normal text-[#2271b1] hover:text-[#135e96]">All products</Link>}</h2>
                    {top.length === 0 ? <p className="m-0 px-3 py-3 text-[#646970]!">No sales in this period.</p> : (
                      <table className="w-full border-collapse text-[13px]!">
                        <thead><tr className="text-left text-[#50575e]!">
                          <th className="text-[13px]! font-normal! px-3 py-2 font-normal">Product</th>
                          <th className="text-[13px]! font-normal! px-[6px] py-2 font-normal text-right">Units</th>
                          <th className="text-[13px]! font-normal! px-[6px] py-2 font-normal text-right">Net sales</th>
                          <th className="text-[13px]! font-normal! py-2 pl-[10px] pr-3 font-normal">Share</th>
                          <th className="text-[13px]! font-normal! py-2 pl-0 pr-3 font-normal text-right whitespace-nowrap">vs prev.</th>
                        </tr></thead>
                        <tbody>
                          {top.map((t, i) => {
                            const tr = trend(t);
                            return (
                              <tr key={`${t.id || t.name}`} className={`border-t border-[#f0f0f1] ${i % 2 ? "bg-[#f6f7f7]" : "bg-white"}`}>
                                <td className="px-3 py-[9px] whitespace-nowrap max-w-0 w-full overflow-hidden text-ellipsis">
                                  <span className="text-[#8c8f94]! mr-2 [font-variant-numeric:tabular-nums]">{i + 1}</span>
                                  {t.id && perms.productsView ? <Link href={`/admin/products/${t.id}`} className="font-semibold text-[#2271b1]! hover:text-[#135e96]!">{t.name}</Link> : <span className="font-semibold text-[#1d2327]!">{t.name}</span>}
                                </td>
                                <td className="px-[6px] py-[9px] text-right [font-variant-numeric:tabular-nums]">{t.units}</td>
                                <td className="px-[6px] py-[9px] text-right [font-variant-numeric:tabular-nums] text-[#1d2327]!">{money(t.sales)}</td>
                                <td className="py-[9px] pl-[10px] pr-3"><div className="bg-[#f0f0f1] rounded-[3px] w-[64px]"><div className="h-[6px] rounded-[3px] bg-[#2271b1]" style={{ width: `${maxTop ? Math.round((t.sales / maxTop) * 100) : 0}%` }} /></div></td>
                                <td className="py-[9px] pl-0 pr-3 text-right"><span className="text-[12px]! font-semibold" style={{ color: tr.color }}>{tr.text}</span></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </section>
                )}
                {showOrders && (
                  <section className={BOX}>
                    <h2 className={H2}>Recent orders<Link href="/admin/orders" className="ml-auto text-[13px]! font-normal text-[#2271b1] hover:text-[#135e96]">All orders ({d.totalOrders.toLocaleString("en-US")})</Link></h2>
                    {d.recentOrders.length === 0 ? <p className="m-0 px-3 py-3 text-[#646970]!">No orders yet.</p> : (
                      <div className="overflow-x-auto"><table className="w-full border-collapse text-[13px]!">
                        <thead><tr className="text-left text-[#50575e]!">
                          <th className="text-[13px]! font-normal! px-3 py-2 font-normal">Order</th>
                          <th className="text-[13px]! font-normal! px-[6px] py-2 font-normal">Date</th>
                          <th className="text-[13px]! font-normal! px-[6px] py-2 font-normal">Status</th>
                          <th className="text-[13px]! font-normal! px-[6px] py-2 font-normal">Paid with</th>
                          <th className="text-[13px]! font-normal! py-2 pl-[6px] pr-3 font-normal text-right">Total</th>
                        </tr></thead>
                        <tbody>
                          {d.recentOrders.map((o, i) => (
                            <tr key={o.id} className={`border-t border-[#f0f0f1] ${i % 2 ? "bg-[#f6f7f7]" : "bg-white"}`}>
                              <td className="px-3 py-2"><Link href={`/admin/orders/${o.id}`} className="font-semibold whitespace-nowrap text-[#2271b1]! hover:text-[#135e96]!">#{o.number} {o.name}</Link></td>
                              <td className="px-[6px] py-2 text-[#50575e]! whitespace-nowrap">{orderDate(o.createdAt, tz)}</td>
                              <td className="px-[6px] py-2"><StatusPill small status={o.status} /></td>
                              <td className="px-[6px] py-2 text-[#50575e]! whitespace-nowrap">{PAY_SHORT[o.method] || o.method}</td>
                              <td className="py-2 pl-[6px] pr-3 text-right [font-variant-numeric:tabular-nums] text-[#1d2327]!">{money(o.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table></div>
                    )}
                  </section>
                )}
              </div>
            )}

            {bottom.length > 0 && (
              <div className={`grid gap-4 items-stretch grid-cols-2 ${bottom.length >= 4 ? "min-[1180px]:grid-cols-4" : bottom.length === 3 ? "min-[1180px]:grid-cols-3" : ""}`}>
                {bottom.includes("payments") && (
                  <section className={BOX}>
                    <h2 className={H2}>Sales by payment method</h2>
                    <div className="px-3 pt-[10px] pb-3 flex flex-col gap-3">
                      {pays.length === 0 && <p className="m-0 text-[#646970]!">No sales in this period.</p>}
                      {pays.map((p, i) => (
                        <div key={p.method} className="flex flex-col gap-1">
                          <div className="flex gap-[6px]"><span className="text-[#1d2327]! font-semibold">{p.method}</span><span className="ml-auto [font-variant-numeric:tabular-nums] text-[#1d2327]!">{money(p.net)}</span></div>
                          <div className="bg-[#f0f0f1] rounded-[4px]"><div className="h-2 rounded-[4px]" style={{ background: PAY_COLORS[i % PAY_COLORS.length], width: `${payTotal ? ((p.net / payTotal) * 100).toFixed(1) : 0}%` }} /></div>
                          <div className="flex text-[12px]! text-[#646970]!"><span>{plural(p.orders, "order", "orders")}</span><span className="ml-auto">{payTotal ? Math.round((p.net / payTotal) * 100) : 0}%</span></div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {bottom.includes("statuses") && (
                  <section className={BOX}>
                    <h2 className={H2}>Orders by status<span className="ml-auto text-[12px]! font-normal text-[#646970]!">all time</span></h2>
                    <div className="p-3">
                      <div className="flex h-[10px] rounded-[5px] overflow-hidden bg-[#f0f0f1] mb-[10px]" aria-hidden="true">
                        {statusRows.map((s) => <span key={s.label} className="h-full" style={{ background: s.color, width: `${statusTotal ? ((s.count / statusTotal) * 100).toFixed(2) : 0}%` }} />)}
                      </div>
                      <ul className="list-none m-0 p-0 flex flex-col gap-1">
                        {statusRows.map((s) => (
                          <li key={s.label}><Link href={s.href} className="flex items-center gap-2 text-[#3c434a]! hover:bg-[#f6f7f7]">
                            <span aria-hidden="true" className="w-[10px] h-[10px] rounded-[2px] shrink-0" style={{ background: s.color }} />
                            <span>{s.label}</span>
                            <span className="ml-auto [font-variant-numeric:tabular-nums] text-[#2271b1]!">{s.count.toLocaleString("en-US")}</span>
                          </Link></li>
                        ))}
                      </ul>
                    </div>
                  </section>
                )}
                {bottom.includes("carts") && (
                  <section className={BOX}>
                    <h2 className={H2}>Abandoned carts<span className="ml-auto text-[12px]! font-normal text-[#646970]!">{rangeName}</span></h2>
                    <div className="p-3 grid grid-cols-2 gap-x-[10px] gap-y-3">
                      <div><div className="text-[20px]! text-[#1d2327]!">{ab.carts}</div><div className="text-[12px]! text-[#646970]!">carts left</div></div>
                      <div><div className="text-[20px]! text-[#1d2327]!">{ab.reminded}</div><div className="text-[12px]! text-[#646970]!">got a reminder email</div></div>
                      <div><div className="text-[20px]! text-[#1d2327]!">{ab.recovered} <span className="text-[12px]! text-[#646970]!">({abPct.toFixed(1)}%)</span></div><div className="text-[12px]! text-[#646970]!">recovered</div></div>
                      <div><div className="text-[20px]!" style={{ color: G }}>{money(ab.recoveredValue)}</div><div className="text-[12px]! text-[#646970]!">recovered sales</div></div>
                    </div>
                    <div className="px-3 pb-3">
                      <div className="flex h-2 rounded-[4px] overflow-hidden bg-[#f0f0f1]" aria-hidden="true">
                        <span style={{ width: `${abPct.toFixed(1)}%`, background: "#00a32a" }} />
                        <span style={{ width: `${ab.carts ? ((ab.remindedOpen / ab.carts) * 100).toFixed(1) : 0}%`, background: "#c5d9ed" }} />
                      </div>
                      <div className="text-[12px]! text-[#646970]! mt-[6px]">{money(ab.openValue)} still in open carts · <Link href="/admin/abandoned-carts" className="text-[#2271b1]! hover:text-[#135e96]!">View carts</Link></div>
                    </div>
                  </section>
                )}
                {bottom.includes("customers") && (
                  <section className={BOX}>
                    <h2 className={H2}>Customers<span className="ml-auto text-[12px]! font-normal text-[#646970]!">{rangeName}</span></h2>
                    <div className="p-3 flex flex-col gap-[10px]">
                      <div className="flex items-center gap-[14px]">
                        <svg width="78" height="78" viewBox="0 0 42 42" role="img" aria-label={`${cu.new} new and ${cu.returning} returning customers`} className="shrink-0">
                          <circle cx="21" cy="21" r="15.9" fill="none" stroke={cu.ordering ? "#c5d9ed" : "#f0f0f1"} strokeWidth="6" />
                          {cu.new > 0 && <circle cx="21" cy="21" r="15.9" fill="none" stroke="#2271b1" strokeWidth="6" strokeDasharray={`${((cu.new / cu.ordering) * 100).toFixed(1)} ${(100 - (cu.new / cu.ordering) * 100).toFixed(1)}`} strokeDashoffset="25" />}
                          <text x="21" y="24" textAnchor="middle" fontSize="9" fill="#1d2327">{cu.ordering}</text>
                        </svg>
                        <div className="flex flex-col gap-[6px]">
                          <span className="flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-[2px] bg-[#2271b1]" />New <strong className="text-[#1d2327]!">{cu.new}</strong> <span className="text-[#646970]!">({newPct}%)</span></span>
                          <span className="flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-[2px] bg-[#c5d9ed]" />Returning <strong className="text-[#1d2327]!">{cu.returning}</strong> <span className="text-[#646970]!">({cu.ordering ? 100 - newPct : 0}%)</span></span>
                        </div>
                      </div>
                      <div className="border-t border-[#f0f0f1] pt-2 flex flex-col gap-[3px] text-[12px]! text-[#50575e]!">
                        <span>Ordering customers: <strong className="text-[#1d2327]!">{cu.ordering}</strong>{cu.guests > 0 && ` (${plural(cu.guests, "guest checkout", "guest checkouts")})`}</span>
                        <span>New accounts: <strong className="text-[#1d2327]!">{cu.newAccounts}</strong> · total <Link href="/admin/customers" className="text-[#2271b1]! hover:text-[#135e96]!">{plural(cu.total, "customer", "customers")}</Link></span>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ================= phone ================= */}
      <div className="min-[782px]:hidden flex flex-col gap-[10px] pt-2 px-[10px] pb-[6px] text-[14px]!">
        <h1 className="m-0! mt-1! text-[23px]! font-normal! leading-[1.3]! text-[#1d2327]!">Dashboard</h1>
        {quick.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {quick.map((q) => <Link key={q.href} href={q.href} className={`${WP.btn} h-9 text-[14px]! whitespace-nowrap`}>{q.label}</Link>)}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-[1]"><CalendarIcon size={16} /></span>
            <Select aria-label="Date range" value={range.key === "custom" || customOpen ? "custom" : range.key}
              onChange={(e) => pickRange(e.target.value)}
              className="w-full h-10 min-h-10 pl-[36px] pr-3 rounded-[4px] border border-[#8c8f94] bg-white text-[14px]! text-[#2c3338]!">
              {RANGES.map((x) => <option key={x.key} value={x.key}>{x.long}</option>)}
              <option value="custom">Custom range</option>
            </Select>
          </div>
          {customOpen && (
            <form onSubmit={applyCustom} className="grid grid-cols-2 gap-2 items-end">
              <label className="text-[13px]! text-[#1d2327]!">From<DatePicker required value={draft.from} max={draft.to || r?.today} onChange={(e) => setDraft((v) => ({ ...v, from: e.target.value }))} className={`${WP.input} block mt-1 min-h-10`} /></label>
              <label className="text-[13px]! text-[#1d2327]!">To<DatePicker required value={draft.to} min={draft.from} max={r?.today} onChange={(e) => setDraft((v) => ({ ...v, to: e.target.value }))} className={`${WP.input} block mt-1 min-h-10`} /></label>
              <button type="submit" className={`${WP.btnPrimary} col-span-2 h-9`}>Apply</button>
            </form>
          )}
          {r && (
            <span className="text-[12px]! text-[#646970]!">
              {spanText(r.first, r.last, false)} vs {spanText(r.prevFirst, r.prevLast, false)}
              {perms.analyticsView && <> · <Link href="/admin/analytics" className="text-[#2271b1]!">View reports</Link></>}
            </span>
          )}
        </div>

        {state.error && <Notice type="error">{state.error}</Notice>}
        {!d && !state.error && <div className={`${BOX} px-3 py-3 text-[#646970]!`}>Loading…</div>}
        {nothing && <Notice type="info">Your role has no store data to show here. Use the menu to reach the screens you can open.</Notice>}

        {d && (
          <div className={`flex flex-col gap-[10px] ${dim}`}>
            {show("kpis") && kpis.length > 0 && <div className="grid grid-cols-2 gap-2">{kpis.map((k, i) => kpiTile(k, i, true))}</div>}
            {targetBox(true)}
            {taxBox(true)}

            {showChart && (
              <section className={BOX}>
                <h2 className={H2}>Net sales {chartTitle}</h2>
                <div className="pt-2 px-[6px] pb-1"><SalesChart compact points={points} money={money} symbol={symbol} ariaLabel={chartAria} /></div>
                <div className="flex gap-3 px-3 pb-[10px] text-[12px]! text-[#50575e]!"><Legend phone /></div>
              </section>
            )}

            {showAttn && (
              <section className={BOX}>
                <h2 className={H2}>Needs your attention</h2>
                <ul className="list-none m-0 p-0">
                  {attnOpen.map((a) => (
                    <li key={a.label} className="border-t border-[#f0f0f1] first:border-t-0">
                      <Link href={a.href} className="flex items-center gap-[10px] px-3 min-h-[42px] text-[#3c434a]!">
                        {dot(a)}
                        <span className="flex-1 text-[#1d2327]! font-semibold">{a.label}</span>
                        <span className="min-w-[28px] text-right text-[15px]! font-semibold [font-variant-numeric:tabular-nums]" style={countStyle(a)}>{a.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {attnClear.length > 0 && (
                  <div className={`${attnOpen.length ? "border-t border-[#f0f0f1]" : ""} px-3 py-[10px] text-[13px]! text-[#646970]! flex gap-2`}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={G} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M20 6 9 17l-5-5" /></svg>
                    <span>All clear: {attnClear.join(", ")}.</span>
                  </div>
                )}
              </section>
            )}

            {showOrders && (
              <section className={BOX}>
                <h2 className={H2}>Recent orders<Link href="/admin/orders" className="ml-auto text-[13px]! font-normal text-[#2271b1] hover:text-[#135e96]">All orders</Link></h2>
                {d.recentOrders.length === 0 && <p className="m-0 px-3 py-3 text-[#646970]!">No orders yet.</p>}
                {d.recentOrders.slice(0, 4).map((o) => (
                  <Link key={o.id} href={`/admin/orders/${o.id}`} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-[3px] px-3 py-[9px] border-t border-[#f0f0f1] first-of-type:border-t-0 text-[#3c434a]!">
                    <span className="font-semibold text-[#2271b1]! min-w-0 truncate">#{o.number} {o.name}</span>
                    <span className="text-right text-[#1d2327]! [font-variant-numeric:tabular-nums]">{money(o.total)}</span>
                    <span className="text-[12px]! text-[#646970]! min-w-0 truncate">{orderDate(o.createdAt, tz)} · {PAY_SHORT[o.method] || o.method}</span>
                    <span className="text-right"><StatusPill small status={o.status} /></span>
                  </Link>
                ))}
              </section>
            )}

            {showTop && (
              <section className={BOX}>
                <h2 className={H2}>Top products{perms.productsView && <Link href="/admin/products" className="ml-auto text-[13px]! font-normal text-[#2271b1] hover:text-[#135e96]">All products</Link>}</h2>
                {top.length === 0 && <p className="m-0 px-3 py-3 text-[#646970]!">No sales in this period.</p>}
                {top.slice(0, 3).map((t, i) => {
                  const tr = trend(t);
                  return (
                    <div key={t.id || t.name} className={`px-3 py-2 ${i ? "border-t border-[#f0f0f1]" : ""} flex flex-col gap-[5px]`}>
                      <div className="flex gap-2">
                        {t.id && perms.productsView ? <Link href={`/admin/products/${t.id}`} className="font-semibold min-w-0 truncate text-[#2271b1]!">{t.name}</Link> : <span className="font-semibold text-[#1d2327]!">{t.name}</span>}
                        <span className="ml-auto text-[#1d2327]! [font-variant-numeric:tabular-nums]">{money(t.sales)}</span>
                      </div>
                      <div className="flex items-center gap-[10px]">
                        <div className="flex-1 bg-[#f0f0f1] rounded-[3px]"><div className="h-[6px] rounded-[3px] bg-[#2271b1]" style={{ width: `${maxTop ? Math.round((t.sales / maxTop) * 100) : 0}%` }} /></div>
                        <span className="text-[12px]! text-[#646970]!">{t.units} units</span>
                        <span className="text-[12px]! font-semibold" style={{ color: tr.color }}>{tr.text}</span>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {((show("carts") && ab) || (show("customers") && cu)) && (
              <div className="grid grid-cols-2 gap-2">
                {show("carts") && ab && (
                  <Link href="/admin/abandoned-carts" className={`${BOX} px-3 py-[10px] flex flex-col gap-[2px] text-[#3c434a]!`}>
                    <span className="text-[12px]! text-[#50575e]! font-semibold">Abandoned carts</span>
                    <span className="text-[20px]!" style={{ color: G }}>{money(ab.recoveredValue)}</span>
                    <span className="text-[12px]! text-[#646970]!">{ab.recovered} of {ab.carts} carts recovered</span>
                  </Link>
                )}
                {show("customers") && cu && (
                  <Link href="/admin/customers" className={`${BOX} px-3 py-[10px] flex flex-col gap-[2px] text-[#3c434a]!`}>
                    <span className="text-[12px]! text-[#50575e]! font-semibold">Customers</span>
                    <span className="text-[20px]! text-[#1d2327]!">{cu.new} new · {cu.returning} ret.</span>
                    <span className="text-[12px]! text-[#646970]!">{plural(cu.newAccounts, "new account", "new accounts")}</span>
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
