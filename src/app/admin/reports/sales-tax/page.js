"use client";

import { Fragment, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { FileDown, FileSpreadsheet } from "lucide-react";
import RequirePermission from "@/components/admin/RequirePermission";
import { Page, PageHeader, Postbox, Notice, Skeleton, formatMoney } from "@/components/admin/ui";
import DatePicker from "@/components/ui/DatePicker";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { PERIODS, RULE_TESTS } from "@/lib/salesTax";
import { dayText } from "@/lib/salesReportText";

// A threshold amount (US state law, always USD): "$100,000".
const usdThreshold = (v) => formatMoney(Number(v) || 0, "USD", { decimals: 0 });

// Analytics › Sales Tax Thresholds: every US state's sales against the amount / number of sales after which the
// store must register and collect that state's sales tax. Same data as PDF and Excel (/api/admin/reports/sales-tax).

const FILTERS = [
  { key: "all", label: "All states", has: () => true },
  { key: "action", label: "Need action", has: (s) => s.status === "over" || s.status === "soon" },
  { key: "close", label: "Close", has: (s) => s.status === "close" },
  { key: "under", label: "Under", has: (s) => s.status === "under" },
  { key: "registered", label: "Registered", has: (s) => s.status === "registered" },
  { key: "noTax", label: "No sales tax", has: (s) => s.status === "noTax" },
];
const ALERT_LEVELS = [50, 60, 70, 75, 80, 85, 90, 95];

export default function SalesTaxPage() {
  return (
    <RequirePermission permission="analytics.view">
      <SalesTax />
    </RequirePermission>
  );
}

function SalesTax() {
  const [state, setState] = useState({ loading: true, data: null, canEdit: false, error: "" });
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState("");
  const [downloading, setDownloading] = useState("");

  useEffect(() => {
    fetch("/api/admin/reports/sales-tax", { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok || !j?.success) throw new Error(j?.error || "The sales tax report could not be loaded.");
        setState({ loading: false, data: j.data, canEdit: !!j.canEdit, error: "" });
      })
      .catch((e) => setState((s) => ({ ...s, loading: false, error: e.message })));
  }, []);

  const d = state.data;
  // Sales in the report's currency. The thresholds themselves are US state law amounts and stay in USD ("$100,000",
  // thresholdText from the server; the "Sales amount ($)" input below), whatever the store currency is.
  const money = (v, decimals = 0) => formatMoney(Number(v) || 0, d?.currency || "USD", { decimals });

  const save = async (body, okText) => {
    const res = await fetch("/api/admin/reports/sales-tax", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.success) throw new Error(j?.error || "The change could not be saved.");
    setState((s) => ({ ...s, data: j.data }));
    toast.success(okText);
  };

  const download = async (format) => {
    setDownloading(format);
    try {
      const res = await fetch(`/api/admin/reports/sales-tax?format=${format}`, { cache: "no-store" });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || "The file could not be made.");
      }
      const blobUrl = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `pairo-sales-tax-thresholds-${d.today}.${format}`;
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

  if (!d) {
    return (
      <Page>
        <PageHeader title="US sales tax thresholds" actions={actions} />
        {state.error ? <Notice type="error">{state.error}</Notice> : <><Skeleton height={90} style={{ marginBottom: 20 }} /><Skeleton height={360} /></>}
      </Page>
    );
  }

  const t = d.totals;
  const f = FILTERS.find((x) => x.key === filter) || FILTERS[0];
  const rows = d.states.filter(f.has);

  return (
    <Page>
      <PageHeader title="US sales tax thresholds" actions={actions} />
      <p className="wp-muted" style={{ margin: "0 0 14px", maxWidth: 860 }}>
        Each US state makes you register and collect its sales tax once your sales into it pass its threshold. This page counts your sales into every state
        and warns you at {d.alertPercent}% of a threshold. As of {dayText(d.today)}.
      </p>
      {d.truncated && <Notice type="info">There are more orders than one report can hold; the figures cover the first 300,000.</Notice>}
      {t.over + t.soon > 0 && (
        <Notice type="error">
          {t.over > 0 && <><strong>{t.over} state{t.over === 1 ? " is" : "s are"} over the threshold</strong>: you need to register there and collect sales tax. </>}
          {t.soon > 0 && <><strong>{t.soon} state{t.soon === 1 ? "" : "s"}</strong> passed it this period: register before the next period starts. </>}
          Once registered, open the state below and mark it as registered.
        </Notice>
      )}

      <div className="wp-stats st-stats">
        {[
          ["Must register", t.over, "st-c-over"],
          ["Register soon", t.soon, "st-c-over"],
          [`Close (${d.alertPercent}%+)`, t.close, "st-c-close"],
          ["Registered", t.registered, "st-c-registered"],
          ["US sales, last 12 months", money(t.usNet12), "", `${t.usOrders12.toLocaleString("en-US")} orders`],
        ].map(([label, value, cls, sub]) => (
          <div key={label} className="wp-stat">
            <div className="wp-stat-label">{label}</div>
            <div className={`wp-stat-value sr-stat-value ${typeof value === "number" && value > 0 ? cls : typeof value === "number" ? "wp-muted" : ""}`}>{value}</div>
            {sub && <span className="wp-stat-delta wp-muted" style={{ fontWeight: 400 }}>{sub}</span>}
          </div>
        ))}
      </div>

      <div className="wp-seg st-filter" role="group" aria-label="Show states">
        {FILTERS.map((x) => {
          const n = d.states.filter(x.has).length;
          return (
            <button key={x.key} type="button" aria-pressed={filter === x.key} onClick={() => setFilter(x.key)}>
              {x.label} <span style={{ opacity: 0.75 }}>({n})</span>
            </button>
          );
        })}
      </div>

      <div className="wp-table-box sr-table st-table">
        {rows.length === 0 ? (
          <div className="wp-inside wp-empty" style={{ padding: "16px 12px" }}>No states here.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="wp-list-table">
              <thead>
                <tr>
                  <th scope="col">State</th>
                  <th scope="col">Threshold</th>
                  <th scope="col">Counting period</th>
                  <th scope="col" className="wp-num">Sales counted</th>
                  <th scope="col" className="wp-num">Orders</th>
                  <th scope="col" style={{ minWidth: 150 }}>Progress</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <Fragment key={s.code}>
                    <tr>
                      <td className="wp-strong">{s.name}</td>
                      <td>{s.thresholdText}{s.custom && <span className="wp-muted wp-small" style={{ display: "block" }}>Your own rule</span>}</td>
                      <td className="wp-muted">{s.rule ? s.periodText : "—"}{!s.noTax && s.shown.label !== s.periodText && <span className="wp-small" style={{ display: "block" }}>{s.shown.label}</span>}</td>
                      <td className="wp-num wp-strong">{money(s.net, 2)}</td>
                      <td className="wp-num">{s.orders.toLocaleString("en-US")}</td>
                      <td>
                        {s.noTax ? <span className="wp-muted">—</span> : (
                          <>
                            <span className="st-progress-row">
                              <span className="sr-progress" aria-hidden="true" style={{ margin: 0, flex: 1 }}>
                                <span className={`st-bar-${s.status}`} style={{ width: `${Math.min(1, s.progress) * 100}%` }} />
                              </span>
                              <strong>{Math.floor(s.progress * 100)}%</strong>
                            </span>
                            {s.status !== "over" && s.status !== "registered" && (s.remaining !== null || s.salesLeft !== null) && (
                              <span className="wp-muted wp-small">
                                {[s.remaining !== null ? `${usdThreshold(s.remaining)} left` : "", s.salesLeft !== null ? `${s.salesLeft} sales left` : ""].filter(Boolean).join(s.rule?.rule === "and" ? " and " : " or ")}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`wp-pill wp-pill-sm st-pill-${s.status}`}>{s.statusLabel}</span>
                        {s.message && s.status !== "noTax" && s.status !== "under" && <span className="wp-small st-msg">{s.message}</span>}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button type="button" className="wp-btn wp-btn-sm" aria-expanded={open === s.code} onClick={() => setOpen((o) => (o === s.code ? "" : s.code))}>
                          {open === s.code ? "Close" : state.canEdit ? "Edit" : "Details"}
                        </button>
                      </td>
                    </tr>
                    {open === s.code && (
                      <tr className="st-edit-row">
                        <td colSpan={8}>
                          <StateEditor s={s} money={money} canEdit={state.canEdit} onSave={save} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AlertLevel value={d.alertPercent} canEdit={state.canEdit} onSave={save} />

      <p className="wp-muted wp-small" style={{ marginTop: 14, maxWidth: 900 }}>
        Counted: orders shipped to each state (or the customer&rsquo;s IP location when there is no address), at order total including shipping and tax, less refunds.
        Cancelled, refunded, failed and trashed orders are left out. Built-in thresholds were checked in {d.rulesChecked}. State rules change and some states count only
        retail or taxable sales, so confirm with your accountant or the state&rsquo;s tax department before you register. This is a tracking aid, not tax advice.
        {t.noState12 > 0 && ` ${t.noState12} US order${t.noState12 === 1 ? "" : "s"} in the last 12 months had no state and are not counted in any state.`}
      </p>
    </Page>
  );
}

function StateEditor({ s, money, canEdit, onSave }) {
  const start = s.rule || { amount: 100000, transactions: 0, rule: "or", period: "calendar" };
  const [rule, setRule] = useState({ amount: String(start.amount || ""), transactions: String(start.transactions || ""), rule: start.rule, period: start.period });
  const [reg, setReg] = useState({ registered: !!s.registered, since: s.since || "", note: s.note || "" });
  const [busy, setBusy] = useState("");

  const run = async (key, body, okText) => {
    setBusy(key);
    try {
      await onSave(body, okText);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="st-edit">
      <div>
        <h3>Sales in each counting window</h3>
        <table className="st-windows">
          <tbody>
            {s.windows.map((w) => (
              <tr key={w.key}>
                <td>{w.label}<span className="wp-muted wp-small" style={{ display: "block" }}>{dayText(w.first)} – {dayText(w.last)}{w.role === "next" ? " · counts for the next period" : ""}</span></td>
                <td className="wp-num wp-strong">{money(w.net, 2)}</td>
                <td className="wp-num">{w.orders} orders</td>
                <td className="wp-num">{s.noTax ? "" : `${Math.floor(w.progress * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {s.ruleNote && <p className="wp-muted wp-small" style={{ margin: "8px 0 0" }}>{s.ruleNote}</p>}
      </div>

      {canEdit && (
        <form className="st-form" onSubmit={(e) => { e.preventDefault(); run("rule", { state: s.code, rule }, `${s.name} threshold saved`); }}>
          <h3>Threshold</h3>
          <label>Sales amount ({"$"})<input className="wp-input" inputMode="decimal" value={rule.amount} maxLength={14} onChange={(e) => setRule((r) => ({ ...r, amount: e.target.value }))} placeholder="0 = no amount test" /></label>
          <label>Number of sales<input className="wp-input" inputMode="numeric" value={rule.transactions} maxLength={8} onChange={(e) => setRule((r) => ({ ...r, transactions: e.target.value }))} placeholder="0 = no sales test" /></label>
          <label>When both are set
            <ThemedSelect className="wp-input" value={rule.rule} onChange={(e) => setRule((r) => ({ ...r, rule: e.target.value }))}>
              {Object.entries(RULE_TESTS).map(([k, v]) => <option key={k} value={k}>{v === "Either test" ? "Either one is enough" : "Both are needed"}</option>)}
            </ThemedSelect>
          </label>
          <label>Counting period
            <ThemedSelect className="wp-input" value={rule.period} onChange={(e) => setRule((r) => ({ ...r, period: e.target.value }))}>
              {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </ThemedSelect>
          </label>
          <div className="st-form-actions">
            <button type="submit" className="wp-btn wp-btn-primary" disabled={!!busy}>{busy === "rule" ? "Saving…" : "Save threshold"}</button>
            {s.custom && s.defaultRule && (
              <button type="button" className="wp-btn" disabled={!!busy} onClick={() => run("reset", { state: s.code, rule: null }, `${s.name} uses the built-in rule again`)}>Use built-in rule</button>
            )}
          </div>
          {s.custom && s.defaultRule && <span className="wp-muted wp-small">Built-in: {s.defaultRule.amount ? usdThreshold(s.defaultRule.amount) : ""}{s.defaultRule.transactions ? ` ${s.defaultRule.rule === "and" ? "and" : "or"} ${s.defaultRule.transactions} sales` : ""}, {PERIODS[s.defaultRule.period].label.toLowerCase()}</span>}
        </form>
      )}

      {canEdit && !s.noTax && (
        <form className="st-form" onSubmit={(e) => { e.preventDefault(); run("reg", { state: s.code, registration: reg }, reg.registered ? `Marked as registered in ${s.name}` : `Marked as not registered in ${s.name}`); }}>
          <h3>Registration</h3>
          <label className="st-check"><input type="checkbox" checked={reg.registered} onChange={(e) => setReg((r) => ({ ...r, registered: e.target.checked }))} /> We are registered to collect {s.name} sales tax</label>
          {reg.registered && <label>Registered since<DatePicker value={reg.since} onChange={(e) => setReg((r) => ({ ...r, since: e.target.value }))} className="wp-input" /></label>}
          <label>Note<input className="wp-input" value={reg.note} maxLength={300} onChange={(e) => setReg((r) => ({ ...r, note: e.target.value }))} placeholder="e.g. permit number, filing frequency" /></label>
          <div className="st-form-actions">
            <button type="submit" className="wp-btn wp-btn-primary" disabled={!!busy}>{busy === "reg" ? "Saving…" : "Save registration"}</button>
          </div>
        </form>
      )}
      {!canEdit && <p className="wp-muted wp-small">Staff who can edit settings can change thresholds and mark registrations.</p>}
    </div>
  );
}

function AlertLevel({ value, canEdit, onSave }) {
  const [v, setV] = useState(String(value));
  const [busy, setBusy] = useState(false);
  if (!canEdit) return null;
  return (
    <Postbox title="Warning level">
      <form className="sr-target-form" style={{ margin: 0 }} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave({ alertPercent: Number(v) }, "Warning level saved");
        } catch (err) {
          toast.error(err.message);
        } finally {
          setBusy(false);
        }
      }}>
        <span>Mark a state as <strong>Close</strong> when its sales reach</span>
        <ThemedSelect className="wp-input st-alert-select" value={v} onChange={(e) => setV(e.target.value)}>
          {ALERT_LEVELS.map((n) => <option key={n} value={String(n)}>{n}%</option>)}
        </ThemedSelect>
        <span>of its threshold.</span>
        <button type="submit" className="wp-btn wp-btn-primary" disabled={busy || Number(v) === value}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Postbox>
  );
}
