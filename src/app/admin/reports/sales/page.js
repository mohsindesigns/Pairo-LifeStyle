"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FileDown, FileSpreadsheet, Target } from "lucide-react";
import RequirePermission from "@/components/admin/RequirePermission";
import { Page, PageHeader, Postbox, Notice, Skeleton, formatMoney } from "@/components/admin/ui";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import DatePicker from "@/components/ui/DatePicker";
import { REPORT_RANGES } from "@/lib/salesReport";
import { periodText, monthText, dayText, pctText, changeText, reportFileName } from "@/lib/salesReportText";

// Analytics › Sales Report: sales by place, product, category and payment method for a period, with the
// monthly sales target. The same report downloads as PDF and Excel (/api/admin/reports/sales).

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
};

const TABS = [
  { key: "products", label: "Products" },
  { key: "countries", label: "Countries" },
  { key: "states", label: "States" },
  { key: "cities", label: "Cities" },
  { key: "categories", label: "Categories" },
  { key: "months", label: "Monthly vs target" },
  { key: "paymentMethods", label: "Payment methods" },
  { key: "orderTypes", label: "Order types" },
  { key: "customers", label: "Top customers" },
];
const PAGE_ROWS = 25;

export default function SalesReportPage() {
  return (
    <RequirePermission permission="analytics.view">
      <SalesReport />
    </RequirePermission>
  );
}

function SalesReport() {
  const [range, setRange] = useState({ key: "month", from: "", to: "" });
  const [draft, setDraft] = useState({ from: "", to: "" });
  const [customOpen, setCustomOpen] = useState(false);
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState("products");
  const [showAll, setShowAll] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [targetInfo, setTargetInfo] = useState(null);

  const query = useMemo(() => {
    const qs = new URLSearchParams({ range: range.key, tz: browserTimeZone() });
    if (range.key === "custom") {
      qs.set("from", range.from);
      qs.set("to", range.to);
    }
    return qs;
  }, [range]);

  useEffect(() => {
    if (range.key === "custom" && (!range.from || !range.to)) return;
    const ctl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows the loading state of the new period.
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetch(`/api/admin/reports/sales?${query}`, { signal: ctl.signal, cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok || !j?.success) throw new Error(j?.error || "The sales report could not be loaded.");
        setState({ loading: false, data: j.data, error: "" });
      })
      .catch((e) => {
        if (e.name !== "AbortError") setState((s) => ({ ...s, loading: false, error: e.message }));
      });
    return () => ctl.abort();
  }, [query, range.key, range.from, range.to, reload]);

  useEffect(() => {
    fetch("/api/admin/reports/sales-target", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j?.success && setTargetInfo(j))
      .catch(() => {});
  }, []);

  const d = state.data;
  // The report's currency (the store currency), e.g. "$1,234.50" / "Rs 39,200".
  const storeCurrency = useStoreCurrency();
  const money = (v, decimals = 2) => formatMoney(Number(v) || 0, d?.currency || storeCurrency, { decimals });

  const pickRange = (key) => {
    if (key === "custom") {
      const today = d?.range?.today || new Date().toISOString().slice(0, 10);
      setDraft({ from: range.from || d?.range?.first || today, to: range.to || d?.range?.last || today });
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setShowAll(false);
    setRange({ key, from: "", to: "" });
  };
  const applyCustom = (e) => {
    e.preventDefault();
    if (!draft.from || !draft.to) return;
    setShowAll(false);
    setRange({ key: "custom", from: draft.from, to: draft.to });
    setCustomOpen(false);
  };

  const download = async (format) => {
    if (!d) return;
    setDownloading(format);
    try {
      const res = await fetch(`/api/admin/reports/sales?${query}&format=${format}`, { cache: "no-store" });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || "The file could not be made.");
      }
      const blobUrl = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = reportFileName(d.range, format);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDownloading("");
    }
  };

  const actions = (
    <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="wp-btn" disabled={!d || !!downloading} onClick={() => download("pdf")}>
        <FileDown className="w-4 h-4" aria-hidden="true" /> {downloading === "pdf" ? "Making PDF…" : "Download PDF"}
      </button>
      <button type="button" className="wp-btn" disabled={!d || !!downloading} onClick={() => download("xlsx")}>
        <FileSpreadsheet className="w-4 h-4" aria-hidden="true" /> {downloading === "xlsx" ? "Making Excel…" : "Download Excel"}
      </button>
    </span>
  );

  return (
    <Page>
      <PageHeader title="Sales report" actions={actions} />

      <div className="sr-range">
        <div className="wp-seg" role="group" aria-label="Report period">
          {REPORT_RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range.key === r.key} aria-expanded={r.key === "custom" ? customOpen : undefined} onClick={() => (r.key === "custom" && customOpen ? setCustomOpen(false) : pickRange(r.key))}>
              {r.label}
            </button>
          ))}
        </div>
        {d && (
          <span className="wp-muted">
            <strong className="wp-strong">{periodText(d.range)}</strong> compared to {periodText({ first: d.range.prevFirst, last: d.range.prevLast })}
          </span>
        )}
      </div>
      {customOpen && (
        <form className="sr-custom" onSubmit={applyCustom}>
          <label>From<DatePicker required value={draft.from} max={draft.to || d?.range?.today} onChange={(e) => setDraft((v) => ({ ...v, from: e.target.value }))} className="wp-input" /></label>
          <label>To<DatePicker required value={draft.to} min={draft.from} max={d?.range?.today} onChange={(e) => setDraft((v) => ({ ...v, to: e.target.value }))} className="wp-input" /></label>
          <button type="submit" className="wp-btn wp-btn-primary">Show report</button>
        </form>
      )}

      {state.error && <Notice type="error">{state.error}</Notice>}
      {!d && !state.error && <LoadingState />}

      {d && (
        <div style={{ opacity: state.loading ? 0.6 : 1, transition: "opacity .15s" }}>
          {d.truncated && <Notice type="info">This period has more orders than one report can hold; the figures cover the first 200,000.</Notice>}
          <TargetBox report={d} money={money} info={targetInfo} onSaved={(j) => { setTargetInfo(j); setReload((n) => n + 1); }} />
          <Kpis report={d} money={money} />
          <Chart report={d} money={money} />

          <div className="wp-tabs sr-tabs" role="tablist" aria-label="Sales breakdown">
            {TABS.filter((t) => t.key !== "customers" || d.customers).map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className="wp-tab" onClick={() => { setTab(t.key); setShowAll(false); }}>
                {t.label}
              </button>
            ))}
          </div>
          <Breakdown report={d} tab={tab} money={money} showAll={showAll} onShowAll={() => setShowAll(true)} />

          <p className="wp-muted wp-small" style={{ marginTop: 14 }}>
            Net sales are order totals (shipping and tax included) less refunds; cancelled, refunded, failed and trashed orders are left out, as on the Dashboard.
            Product sales are price × units before order discounts. Locations come from the shipping address, or the customer&rsquo;s IP location when there is none.
            Days are counted in your time zone ({d.range.tz}).
          </p>
        </div>
      )}
    </Page>
  );
}

function LoadingState() {
  return (
    <>
      <Skeleton height={110} style={{ marginBottom: 20 }} />
      <div className="wp-stats sr-stats" aria-busy="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="wp-stat"><Skeleton height={14} width="50%" /><Skeleton height={26} width="70%" style={{ margin: "8px 0" }} /></div>
        ))}
      </div>
      <Skeleton height={240} />
    </>
  );
}

function Delta({ cur, prev, downIsGood = false }) {
  const c = changeText(cur, prev);
  const good = c.dir === 0 || (c.dir > 0) !== downIsGood;
  return <span className={`wp-stat-delta ${c.dir === 0 ? "" : good ? "wp-up" : "wp-down"}`}>{c.text} <span className="wp-muted" style={{ fontWeight: 400 }}>vs previous</span></span>;
}

function Kpis({ report, money }) {
  const t = report.totals;
  const p = report.previous;
  const tiles = [
    { label: "Net sales", value: money(t.net), delta: <Delta cur={t.net} prev={p.net} /> },
    { label: "Orders", value: t.orders.toLocaleString("en-US"), delta: <Delta cur={t.orders} prev={p.orders} /> },
    { label: "Items sold", value: t.items.toLocaleString("en-US"), delta: <Delta cur={t.items} prev={p.items} /> },
    { label: "Average order value", value: money(t.aov), delta: <Delta cur={t.aov} prev={p.aov} /> },
    { label: "Refunds", value: money(t.refunds), delta: <Delta cur={t.refunds} prev={p.refunds} downIsGood /> },
    { label: "Discounts given", value: money(t.discounts), delta: <Delta cur={t.discounts} prev={p.discounts} downIsGood /> },
    { label: "Shipping charged", value: money(t.shipping), delta: <Delta cur={t.shipping} prev={p.shipping} /> },
    { label: "Customers", value: t.customers.toLocaleString("en-US"), delta: <span className="wp-stat-delta wp-muted" style={{ fontWeight: 400 }}>{t.newCustomers} new · {t.returningCustomers} returning</span> },
  ];
  return (
    <div className="wp-stats sr-stats">
      {tiles.map((k) => (
        <div key={k.label} className="wp-stat">
          <div className="wp-stat-label">{k.label}</div>
          <div className="wp-stat-value sr-stat-value">{k.value}</div>
          {k.delta}
        </div>
      ))}
    </div>
  );
}

function Progress({ ratio }) {
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  return (
    <span className="sr-progress" aria-hidden="true">
      <span style={{ width: `${r * 100}%`, background: ratio >= 1 ? "var(--wp-ok)" : "var(--wp-accent)" }} />
    </span>
  );
}

function TargetBox({ report, money, info, onSaved }) {
  const tg = report.target;
  const tm = tg.thisMonth;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const canEdit = !!info?.canEdit;

  const save = async (e) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/reports/sales-target", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly: value }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.success) throw new Error(j?.error || "The target could not be saved.");
      toast.success(j.monthly ? "Sales target saved" : "Sales target removed");
      setEditing(false);
      onSaved(j);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const editForm = (
    <form className="sr-target-form" onSubmit={save}>
      <label htmlFor="sr-target">Monthly sales target ({report.currency})</label>
      <input id="sr-target" className="wp-input" inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 10000" maxLength={16} />
      <button type="submit" className="wp-btn wp-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" className="wp-btn" onClick={() => setEditing(false)}>Cancel</button>
      <span className="wp-muted wp-small" style={{ flexBasis: "100%" }}>One amount for every month. Leave it empty or 0 to remove the target.</span>
    </form>
  );

  const startEdit = () => {
    setValue(tg.monthly ? String(tg.monthly) : "");
    setEditing(true);
  };

  if (!tg.monthly) {
    return (
      <Postbox title="Sales target" aside={<Target className="w-4 h-4" aria-hidden="true" />}>
        {editing ? editForm : (
          <p style={{ margin: 0 }}>
            No monthly sales target yet.{" "}
            {canEdit ? <button type="button" className="wp-btn wp-btn-primary" style={{ marginLeft: 8 }} onClick={startEdit}>Set a target</button> : <span className="wp-muted">Staff who can edit settings can set one.</span>}
          </p>
        )}
      </Postbox>
    );
  }

  return (
    <Postbox title="Sales target" aside={canEdit && !editing ? <button type="button" className="wp-btn" onClick={startEdit}>Change target</button> : null}>
      {editing && editForm}
      <div className="sr-target">
        <div>
          <div className="wp-stat-label">{monthText(tm.month)} so far</div>
          <div className="sr-target-value">{money(tm.net)} <span className="wp-muted">of {money(tg.monthly)}</span></div>
          <Progress ratio={tm.achieved} />
          <div className="wp-small">
            <strong className={tm.achieved >= 1 ? "wp-up" : "wp-strong"}>{pctText(tm.achieved)} reached</strong>
            <span className="wp-muted">
              {tm.remaining > 0
                ? ` · ${money(tm.remaining)} to go · ${money(tm.perDayNeeded)} a day for the last ${tm.daysLeft} day${tm.daysLeft === 1 ? "" : "s"}`
                : " · target reached"}
              {` · on pace for ${money(tm.projected, 0)}`}
            </span>
          </div>
        </div>
        <div>
          <div className="wp-stat-label">This report period ({periodText(report.range)})</div>
          <div className="sr-target-value">{money(report.totals.net)} <span className="wp-muted">of {money(tg.period)}</span></div>
          <Progress ratio={tg.periodAchieved} />
          <div className="wp-small">
            <strong className={tg.periodAchieved >= 1 ? "wp-up" : "wp-strong"}>{pctText(tg.periodAchieved)} reached</strong>
            <span className="wp-muted"> · {money(tg.monthly)} a month, part months counted by days</span>
          </div>
        </div>
      </div>
    </Postbox>
  );
}

function Chart({ report, money }) {
  const byMonth = report.range.chartBy === "month";
  const series = report.series;
  const targets = byMonth ? report.months.map((m) => m.target) : [];
  const max = Math.max(0, ...series.map((s) => s.net), ...targets);
  const label = (k) => (byMonth ? monthText(k) : dayText(k));
  const ticks = series.length ? [...new Set([0, Math.floor((series.length - 1) / 2), series.length - 1])] : [];
  return (
    <Postbox id="sr-chart" title={byMonth ? "Net sales by month" : "Net sales by day"} aside={byMonth && report.target.monthly ? <span className="wp-small"><span className="sr-key" /> monthly target</span> : `${report.totals.orders.toLocaleString("en-US")} orders`}>
      <figure style={{ margin: 0 }} aria-label={`Net sales ${byMonth ? "by month" : "by day"}, ${periodText(report.range)}: ${money(report.totals.net)} in total`}>
        <div className="wp-chart" style={series.length > 31 ? { gap: 1 } : undefined}>
          {series.map((s, i) => {
            const h = s.net > 0 && max ? Math.max(1, (s.net / max) * 100) : 0;
            const target = targets[i];
            const tip = `${label(s.key)}: ${money(s.net)} · ${s.orders} order${s.orders === 1 ? "" : "s"}${target ? ` · target ${money(target, 0)}` : ""}`;
            return (
              <div key={s.key} className="wp-bar-col" tabIndex={0} aria-label={tip}>
                <span className="wp-bar-tip">{tip}</span>
                {target > 0 && <span className="sr-target-line" style={{ bottom: `${(target / max) * 100}%` }} aria-hidden="true" />}
                <div className={`wp-bar ${s.net > 0 ? "" : "is-empty"}`} style={{ height: s.net > 0 ? `${h}%` : "2px" }} />
              </div>
            );
          })}
        </div>
        <div aria-hidden="true" style={{ display: "flex", justifyContent: "space-between", gap: 8, paddingTop: 6, color: "#646970", fontSize: 12 }}>
          {ticks.map((i) => <span key={i}>{label(series[i].key)}</span>)}
        </div>
      </figure>
    </Postbox>
  );
}

function Breakdown({ report, tab, money, showAll, onShowAll }) {
  const share = (r) => <span className="wp-muted">{pctText(r.share)}</span>;
  const n = (v) => Number(v || 0).toLocaleString("en-US");
  const placeTail = [
    { label: "Orders", num: true, get: (r) => n(r.orders) },
    { label: "Items", num: true, get: (r) => n(r.units) },
    { label: "Net sales", num: true, strong: true, get: (r) => money(r.net), bar: (r) => r.share },
    { label: "Share", num: true, get: share },
  ];
  const tables = {
    products: {
      note: "Most units sold first",
      cols: [
        { label: "#", get: (r, i) => <span className="wp-muted">{i + 1}</span> },
        { label: "Product", strong: true, get: (r) => r.name },
        { label: "SKU", get: (r) => r.sku || <span className="wp-muted">—</span> },
        { label: "Units sold", num: true, get: (r) => n(r.units) },
        { label: "Orders", num: true, get: (r) => n(r.orders) },
        { label: "Product sales", num: true, strong: true, get: (r) => money(r.sales), bar: (r) => r.share },
        { label: "Share", num: true, get: share },
      ],
      rows: report.products,
    },
    countries: { cols: [{ label: "Country", strong: true, get: (r) => r.country }, ...placeTail], rows: report.countries },
    states: { cols: [{ label: "State / province", strong: true, get: (r) => r.state }, { label: "Country", get: (r) => r.country }, ...placeTail], rows: report.states },
    cities: { cols: [{ label: "City", strong: true, get: (r) => r.city }, { label: "State / province", get: (r) => r.state || <span className="wp-muted">—</span> }, { label: "Country", get: (r) => r.country }, ...placeTail], rows: report.cities },
    categories: {
      note: "A product in two categories counts in both",
      cols: [
        { label: "Category", strong: true, get: (r) => r.category },
        { label: "Orders", num: true, get: (r) => n(r.orders) },
        { label: "Units sold", num: true, get: (r) => n(r.units) },
        { label: "Product sales", num: true, strong: true, get: (r) => money(r.sales), bar: (r) => r.share },
        { label: "Share", num: true, get: share },
      ],
      rows: report.categories,
    },
    months: {
      cols: [
        { label: "Month", strong: true, get: (r) => monthText(r.month) },
        { label: "Orders", num: true, get: (r) => n(r.orders) },
        { label: "Net sales", num: true, strong: true, get: (r) => money(r.net) },
        { label: "Target", num: true, get: (r) => (r.target ? money(r.target) : <span className="wp-muted">—</span>) },
        { label: "Achieved", num: true, get: (r) => (r.achieved === null ? <span className="wp-muted">—</span> : <span className={r.achieved >= 1 ? "wp-up" : ""} style={{ fontWeight: 600 }}>{pctText(r.achieved)}</span>), bar: (r) => (r.achieved === null ? null : Math.min(1, r.achieved)) },
      ],
      rows: report.months,
    },
    paymentMethods: { cols: [{ label: "Payment method", strong: true, get: (r) => r.method }, ...placeTail], rows: report.paymentMethods },
    orderTypes: { cols: [{ label: "Order type", strong: true, get: (r) => r.type }, ...placeTail], rows: report.orderTypes },
    customers: {
      note: "Top 50 by net sales",
      cols: [
        { label: "Customer", strong: true, get: (r) => <>{r.name}{r.email && r.email !== r.name ? <span className="wp-muted wp-small" style={{ display: "block" }}>{r.email}</span> : null}</> },
        { label: "Country", get: (r) => r.country },
        { label: "Type", get: (r) => (r.returning ? "Returning" : "New") },
        { label: "Orders", num: true, get: (r) => n(r.orders) },
        { label: "Net sales", num: true, strong: true, get: (r) => money(r.net), bar: (r) => r.share },
      ],
      rows: report.customers || [],
    },
  };
  const tbl = tables[tab] || tables.products;
  const rows = showAll ? tbl.rows : tbl.rows.slice(0, PAGE_ROWS);
  const maxBar = Math.max(0, ...tbl.rows.map((r) => tbl.cols.find((c) => c.bar)?.bar(r) || 0));

  return (
    <div className="wp-table-box sr-table" role="tabpanel">
      {tbl.note && <div className="wp-muted wp-small sr-table-note">{tbl.note}</div>}
      {tbl.rows.length === 0 ? (
        <div className="wp-inside wp-empty" style={{ padding: "16px 12px" }}>No sales in this period.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="wp-list-table">
            <thead>
              <tr>{tbl.cols.map((c) => <th key={c.label} scope="col" className={c.num ? "wp-num" : undefined}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {tbl.cols.map((c) => {
                    const b = c.bar ? c.bar(r) : null;
                    return (
                      <td key={c.label} className={`${c.num ? "wp-num" : ""} ${c.strong ? "wp-strong" : ""}`}>
                        {c.get(r, i)}
                        {b !== null && b !== undefined && maxBar > 0 && (
                          <span className="sr-bar" aria-hidden="true"><span style={{ width: `${(b / maxBar) * 100}%` }} /></span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!showAll && tbl.rows.length > PAGE_ROWS && (
        <div className="sr-more">
          <button type="button" className="wp-btn" onClick={onShowAll}>Show all {tbl.rows.length}</button>
        </div>
      )}
    </div>
  );
}
