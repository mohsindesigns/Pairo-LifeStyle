import { US_STATES, orderPlace, orderNet } from "@/lib/salesReport";
import { addDays, dayKey, dayStart, DEFAULT_TIME_ZONE } from "@/lib/adminDashboard-dates";

/*
 * US sales tax thresholds ("economic nexus"), shown in Analytics › Sales Tax Thresholds, the Dashboard, PDF and Excel.
 *
 * A state makes a remote seller register and collect its sales tax once the seller's sales into the state pass
 * the state's threshold (an amount, a number of sales, or both) in the state's counting period. This file holds
 * the built-in rules for every state and the pure calculation; loading the orders is in salesTax-server.js.
 *
 * Counted: sale orders (same definition as the Sales Report) shipped to the state; amount = order total less
 * refunds (shipping and tax included, as most states count gross sales); sales = number of orders.
 * Built-in rules were checked in October 2026. Laws change: staff can edit any state's rule (saved on
 * SiteConfig.commerce.salesTaxNexus), and the screen says to confirm with an accountant.
 */

export const RULES_CHECKED = "October 2026";
export const TAX_TIME_ZONE = DEFAULT_TIME_ZONE;
export const MAX_THRESHOLD_AMOUNT = 1_000_000_000;
export const MAX_THRESHOLD_SALES = 1_000_000;

export const PERIODS = {
  calendar: { label: "This or last calendar year", short: "This/last year" },
  prevYear: { label: "Last calendar year", short: "Last year" },
  rolling12: { label: "Last 12 months", short: "Last 12 mo" },
  sep30: { label: "12 months ending September 30", short: "Year to Sep 30" },
};
export const RULE_TESTS = { or: "Either test", and: "Both tests" };

// [amount, sales (0 = no sales test), "or" | "and", period, note]
const R = (amount, sales, rule, period, note = "") => ({ amount, transactions: sales, rule, period, note });
const DEFAULT_RULES = {
  AL: R(250000, 0, "or", "prevYear", "Counts retail sales into Alabama."),
  AK: R(100000, 0, "or", "calendar", "No state sales tax. Local sales taxes are collected through the ARSSTC once this is passed."),
  AZ: R(100000, 0, "or", "calendar"),
  AR: R(100000, 200, "or", "calendar"),
  CA: R(500000, 0, "or", "calendar"),
  CO: R(100000, 0, "or", "calendar"),
  CT: R(100000, 200, "and", "sep30", "Both tests must be met."),
  DC: R(100000, 200, "or", "calendar"),
  FL: R(100000, 0, "or", "prevYear"),
  GA: R(100000, 200, "or", "calendar"),
  HI: R(100000, 200, "or", "calendar"),
  ID: R(100000, 0, "or", "calendar"),
  IL: R(100000, 0, "or", "rolling12", "The 200-sales test ended Jan 1, 2026. Illinois checks every quarter."),
  IN: R(100000, 0, "or", "calendar"),
  IA: R(100000, 0, "or", "calendar"),
  KS: R(100000, 0, "or", "calendar"),
  KY: R(100000, 0, "or", "calendar", "The 200-sales test ended Aug 1, 2026."),
  LA: R(100000, 0, "or", "calendar"),
  ME: R(100000, 0, "or", "calendar"),
  MD: R(100000, 200, "or", "calendar"),
  MA: R(100000, 0, "or", "calendar"),
  MI: R(100000, 200, "or", "prevYear"),
  MN: R(100000, 200, "or", "rolling12"),
  MS: R(250000, 0, "or", "rolling12", "Any 12 months in a row."),
  MO: R(100000, 0, "or", "rolling12", "Missouri checks every quarter."),
  NE: R(100000, 200, "or", "calendar"),
  NV: R(100000, 200, "or", "calendar"),
  NJ: R(100000, 200, "or", "calendar"),
  NM: R(100000, 0, "or", "prevYear"),
  NY: R(500000, 100, "and", "rolling12", "Both tests (over $500,000 and over 100 sales). New York counts the last four sales tax quarters (Mar-Feb); the last 12 months are used here."),
  NC: R(100000, 0, "or", "calendar"),
  ND: R(100000, 0, "or", "calendar"),
  OH: R(100000, 200, "or", "calendar"),
  OK: R(100000, 0, "or", "calendar"),
  PA: R(100000, 0, "or", "prevYear"),
  RI: R(100000, 200, "or", "prevYear"),
  SC: R(100000, 0, "or", "calendar"),
  SD: R(100000, 0, "or", "calendar"),
  TN: R(100000, 0, "or", "rolling12"),
  TX: R(500000, 0, "or", "rolling12"),
  UT: R(100000, 0, "or", "calendar", "The 200-sales test ended Jul 1, 2025."),
  VT: R(100000, 200, "or", "rolling12"),
  VA: R(100000, 200, "or", "calendar"),
  WA: R(100000, 0, "or", "calendar"),
  WV: R(100000, 200, "or", "calendar"),
  WI: R(100000, 0, "or", "calendar"),
  WY: R(100000, 0, "or", "calendar"),
};
// No state sales tax and no local remote-seller rule: sales are shown, nothing to register.
const NO_SALES_TAX = new Set(["DE", "MT", "NH", "OR"]);

export const TAX_STATE_CODES = Object.keys(US_STATES).filter((c) => c !== "PR").sort((a, b) => US_STATES[a].localeCompare(US_STATES[b]));
const STATE_BY_NAME = new Map(Object.entries(US_STATES).map(([code, name]) => [name.toUpperCase(), code]));

export function defaultRule(code) {
  if (NO_SALES_TAX.has(code)) return null;
  return DEFAULT_RULES[code] || null;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// ─── Settings input (allowed fields only) ────────────────────────────────────────────────────

export function cleanAlertPercent(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 50 || n > 99) return null;
  return n;
}

/** A state's rule from the edit form, or null with the reason. */
export function cleanStateRule(input) {
  const amount = Number(String(input?.amount ?? "").replace(/[,\s$]/g, "") || 0);
  const transactions = Number(String(input?.transactions ?? "").replace(/[,\s]/g, "") || 0);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_THRESHOLD_AMOUNT) return { error: "Enter a sales amount from 0 to 1,000,000,000." };
  if (!Number.isInteger(transactions) || transactions < 0 || transactions > MAX_THRESHOLD_SALES) return { error: "Enter a whole number of sales from 0 to 1,000,000." };
  if (!amount && !transactions) return { error: "Enter an amount, a number of sales, or both." };
  const rule = input?.rule === "and" ? "and" : "or";
  const period = Object.hasOwn(PERIODS, input?.period) ? input.period : null;
  if (!period) return { error: "Pick a counting period." };
  return { value: { amount: round2(amount), transactions, rule, period } };
}

/** Whether the store is registered in a state. */
export function cleanRegistration(input) {
  const registered = input?.registered === true;
  const since = typeof input?.since === "string" && isDay(input.since) ? input.since : "";
  const note = typeof input?.note === "string" ? input.note.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) : "";
  return { registered, since: registered ? since : "", note };
}

/** The saved settings merged over the built-in rules. */
export function resolveTaxSettings(saved = {}) {
  const alertPercent = cleanAlertPercent(saved.alertPercent) ?? 80;
  const rules = saved.states || {};
  const regs = saved.registrations || {};
  const get = (m, k) => (m instanceof Map ? m.get(k) : m?.[k]);
  const states = TAX_STATE_CODES.map((code) => {
    const base = defaultRule(code);
    const own = get(rules, code);
    const custom = own ? cleanStateRule(own).value : null;
    const reg = cleanRegistration(get(regs, code) || {});
    return {
      code,
      name: US_STATES[code],
      noTax: !base && !custom,
      rule: custom || (base ? { amount: base.amount, transactions: base.transactions, rule: base.rule, period: base.period } : null),
      custom: !!custom,
      defaultRule: base ? { amount: base.amount, transactions: base.transactions, rule: base.rule, period: base.period } : null,
      ruleNote: custom ? "" : base?.note || "",
      ...reg,
    };
  });
  return { alertPercent, states };
}

// ─── Counting windows ────────────────────────────────────────────────────────────────────────

/** The date windows every counting period needs, as of `now`, in the store time zone. */
export function taxWindows(now = new Date(), tz = TAX_TIME_ZONE) {
  const today = dayKey(now, tz);
  const y = Number(today.slice(0, 4));
  const after = today >= `${y}-10-01`;
  const sepEnd = after ? `${y}-09-30` : `${y - 1}-09-30`;
  const sepStart = after ? `${y - 1}-10-01` : `${y - 2}-10-01`;
  const curSep = after ? `${y}-10-01` : `${y - 1}-10-01`;
  const w = (key, label, first, last) => ({ key, label, first, last, start: dayStart(first, tz), end: last === today ? now : dayStart(addDays(last, 1), tz) });
  return {
    today,
    tz,
    year: y,
    curYear: w("curYear", `${y} so far`, `${y}-01-01`, today),
    prevYear: w("prevYear", String(y - 1), `${y - 1}-01-01`, `${y - 1}-12-31`),
    rolling12: w("rolling12", "Last 12 months", addDays(today, -364), today),
    sepDone: w("sepDone", `Oct ${y - (after ? 1 : 2)} - Sep ${y - (after ? 0 : 1)}`, sepStart, sepEnd),
    sepNow: w("sepNow", `Since Oct 1, ${y - (after ? 0 : 1)}`, curSep, today),
  };
}
export function earliestWindowStart(win) {
  return [win.curYear, win.prevYear, win.rolling12, win.sepDone, win.sepNow].reduce((a, b) => (b.start < a ? b.start : a), win.curYear.start);
}

/** "TX" for an order shipped to Texas, "" for a US order with no known state, null outside the US. */
export function orderUsState(order) {
  const place = orderPlace(order);
  if (place.countryCode !== "US") return null;
  const s = String(place.state || "").trim().toUpperCase();
  if (US_STATES[s]) return s;
  return STATE_BY_NAME.get(s) || "";
}

// How far along a threshold is: 1 = reached. "or" = the closer test, "and" = the further one.
export function thresholdProgress(net, orders, rule) {
  if (!rule) return 0;
  const a = rule.amount > 0 ? net / rule.amount : null;
  const t = rule.transactions > 0 ? orders / rule.transactions : null;
  if (a !== null && t !== null) return rule.rule === "and" ? Math.min(a, t) : Math.max(a, t);
  return a ?? t ?? 0;
}

export function ruleText(rule, money = (v) => `$${Math.round(v).toLocaleString("en-US")}`) {
  if (!rule) return "No state sales tax";
  const parts = [];
  if (rule.amount > 0) parts.push(money(rule.amount));
  if (rule.transactions > 0) parts.push(`${rule.transactions.toLocaleString("en-US")} sales`);
  return parts.join(rule.rule === "and" ? " and " : " or ");
}

const WINDOWS_FOR = {
  calendar: [["curYear", "decides"], ["prevYear", "decides"]],
  prevYear: [["prevYear", "decides"], ["curYear", "next"]],
  rolling12: [["rolling12", "decides"]],
  sep30: [["sepDone", "decides"], ["sepNow", "next"]],
};

export const STATUS = {
  over: { label: "Must register", order: 0 },
  soon: { label: "Register soon", order: 1 },
  close: { label: "Close", order: 2 },
  under: { label: "Under", order: 3 },
  registered: { label: "Registered", order: 4 },
  noTax: { label: "No sales tax", order: 5 },
};

/**
 * Every state's sales against its threshold.
 * orders: sale orders since earliestWindowStart(win), with createdAt, financials.total, payment.refundedAmount,
 * shippingAddress and customer.ipLocation.
 */
export function evaluateNexus({ orders = [], settings, now = new Date(), tz = TAX_TIME_ZONE, currency = "USD" }) {
  const win = taxWindows(now, tz);
  const keys = ["curYear", "prevYear", "rolling12", "sepDone", "sepNow"];
  const sums = new Map(TAX_STATE_CODES.map((c) => [c, Object.fromEntries(keys.map((k) => [k, { net: 0, orders: 0 }]))]));
  let usOrders = 0;
  let noState = 0;
  let usNet12 = 0;
  for (const o of orders) {
    const code = orderUsState(o);
    if (code === null) continue;
    const t = new Date(o.createdAt);
    const inW = (k) => t >= win[k].start && t < win[k].end;
    if (inW("rolling12")) {
      usOrders += 1;
      usNet12 += orderNet(o);
    }
    if (!code || !sums.has(code)) {
      if (inW("rolling12")) noState += 1;
      continue;
    }
    const s = sums.get(code);
    for (const k of keys) {
      if (inW(k)) {
        s[k].net += orderNet(o);
        s[k].orders += 1;
      }
    }
  }

  const alert = settings.alertPercent / 100;
  const states = settings.states.map((st) => {
    const s = sums.get(st.code);
    const plan = st.rule ? WINDOWS_FOR[st.rule.period] : [["rolling12", "decides"]];
    const windows = plan.map(([k, role]) => {
      const w = win[k];
      const net = round2(s[k].net);
      const progress = thresholdProgress(net, s[k].orders, st.rule);
      return { key: k, role, label: w.label, first: w.first, last: w.last, net, orders: s[k].orders, progress };
    });
    const deciding = windows.filter((w) => w.role === "decides");
    const next = windows.find((w) => w.role === "next");
    const top = deciding.reduce((a, b) => (b.progress > a.progress ? b : a), deciding[0]);
    let status;
    let message = "";
    if (st.noTax) {
      status = "noTax";
      message = "No state sales tax.";
    } else if (st.registered) {
      status = "registered";
      message = st.since ? `Registered since ${st.since}.` : "Marked as registered.";
    } else if (top.progress >= 1) {
      status = "over";
      message = `Threshold passed (${top.label}). Register and start collecting ${st.name} sales tax.`;
    } else if (next && next.progress >= 1) {
      status = "soon";
      message = st.rule.period === "prevYear"
        ? `Passed in ${win.year}: register by Jan 1, ${win.year + 1}.`
        : `Passed since Oct 1: you will need to register from the next Oct 1.`;
    } else if (Math.max(top.progress, next?.progress || 0) >= alert) {
      status = "close";
      message = `${Math.floor(Math.max(top.progress, next?.progress || 0) * 100)}% of the threshold.`;
    } else {
      status = "under";
    }
    const show = next && next.progress > top.progress && status !== "over" ? next : top;
    const remaining = st.rule?.amount > 0 ? round2(Math.max(0, st.rule.amount - show.net)) : null;
    const salesLeft = st.rule?.transactions > 0 ? Math.max(0, st.rule.transactions - show.orders) : null;
    return {
      ...st,
      status,
      statusLabel: STATUS[status].label,
      message,
      windows,
      shown: show,
      progress: show.progress,
      net: show.net,
      orders: show.orders,
      remaining,
      salesLeft,
      thresholdText: ruleText(st.rule),
      periodText: st.rule ? PERIODS[st.rule.period].label : "",
    };
  });
  states.sort((a, b) => STATUS[a.status].order - STATUS[b.status].order || b.progress - a.progress || b.net - a.net || a.name.localeCompare(b.name));

  const count = (k) => states.filter((s) => s.status === k).length;
  return {
    currency,
    alertPercent: settings.alertPercent,
    rulesChecked: RULES_CHECKED,
    today: win.today,
    tz,
    year: win.year,
    totals: {
      over: count("over"),
      soon: count("soon"),
      close: count("close"),
      registered: count("registered"),
      under: count("under"),
      usOrders12: usOrders,
      usNet12: round2(usNet12),
      noState12: noState,
    },
    states,
  };
}
