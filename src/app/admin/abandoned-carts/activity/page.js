"use client";

import { useState, useEffect, useCallback, useRef, Fragment } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, Download, RefreshCw, Send } from "lucide-react";
import { toast } from "react-hot-toast";
import { Page, PageHeader, Postbox, Notice, Skeleton, formatMoney } from "@/components/admin/ui";
import { CartsNavTabs, SendingNotices } from "@/components/admin/cart-reminders/parts";
import RequirePermission from "@/components/admin/RequirePermission";
import { can } from "@/lib/rbac";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const VIEWS = [
  { value: "all", label: "All" },
  { value: "sent", label: "Sent" },
  { value: "failed", label: "Failed" },
  { value: "skipped", label: "Skipped" },
  { value: "gave-up", label: "Gave up" },
];

const STATUS = {
  sent: { label: "Sent", cls: "wp-st-paid" },
  failed: { label: "Failed", cls: "wp-st-failed" },
  skipped: { label: "Skipped", cls: "wp-st-draft" },
  "gave-up": { label: "Gave up", cls: "wp-st-failed" },
};

const REASONS = {
  "order-exists": "The shopper already placed an order",
  "invalid-email": "The cart has no valid email address",
  "send-error": "The mail server could not send it",
  "logged-before-activity-tracking": "Sent before activity tracking was added",
};

const TRIGGERS = { scheduler: "Automatic", cron: "Server cron", manual: "Manual" };

const fmtDateTime = (v) => (v ? new Date(v).toLocaleString() : "-");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

async function readError(res, fallback) {
  try {
    const data = await res.json();
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export default function ReminderActivityPage() {
  const { data: session } = useSession();
  const storeCurrency = useStoreCurrency();
  const canEdit = can(session?.user, "orders.update") || can(session?.user, "orders.edit");

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [scanning, setScanning] = useState(false);
  const [sendingId, setSendingId] = useState(null);
  const searchTimer = useRef(null);
  const pageRef = useRef(1);
  const loadRef = useRef(null);
  const latestRequest = useRef(0); // only the newest request may change the screen

  const load = useCallback(async (page = 1, { silent = false } = {}) => {
    const mine = ++latestRequest.current;
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), status: view, search, limit: "25" });
      const res = await fetch(`/api/admin/abandoned-carts/emails?${params.toString()}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (mine !== latestRequest.current) return; // a newer search / tab / refresh was started: this answer is out of date
      if (!res.ok || !body.success) throw new Error(body.error || "Failed to load the recovery emails.");
      pageRef.current = body.pagination?.currentPage || 1;
      setData(body);
      setNow(Date.now());
      setLoadError("");
    } catch (e) {
      console.error(e);
      if (!silent && mine === latestRequest.current) setLoadError(e.message || "Failed to load the recovery emails.");
    } finally {
      if (mine === latestRequest.current) setLoading(false);
    }
  }, [view, search]);

  // Live search (debounced); the first load and tab changes run straight away.
  useEffect(() => {
    searchTimer.current = setTimeout(() => load(1), search ? 400 : 0);
    return () => clearTimeout(searchTimer.current);
  }, [load, search]);

  // Keep the timers and the activity list fresh while the page stays open.
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") loadRef.current?.(pageRef.current, { silent: true });
    }, 60000);
    return () => clearInterval(id);
  }, []);

  const checkNow = async () => {
    setScanning(true);
    try {
      const res = await fetch("/api/admin/abandoned-carts/scan", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "The check failed.");
      if (body.busy) toast("A check is already running. Try again in a minute.");
      else if (body.disabled) toast("Automatic emails are turned off, so nothing was sent.");
      else if (body.scanned === 0) toast.success("Checked: no carts are due for an email right now.");
      else toast.success(`Checked ${plural(body.scanned, "cart")}: ${body.sent} sent, ${body.failed} failed.`);
      load(1, { silent: true });
    } catch (err) {
      toast.error(err.message || "The check failed.");
    } finally {
      setScanning(false);
    }
  };

  const sendNow = async (cart) => {
    setSendingId(cart._id);
    try {
      const res = await fetch(`/api/admin/abandoned-carts/${cart._id}/send`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.success) throw new Error(body.error || "The email could not be sent.");
      toast.success(body.result?.sandbox ? `“${cart.nextEmail}” recorded for ${cart.email}, but not delivered: emails are in test mode.` : `“${cart.nextEmail}” sent to ${cart.email}.`);
    } catch (err) {
      toast.error(err.message || "The email could not be sent.");
    } finally {
      setSendingId(null);
      load(1, { silent: true });
    }
  };

  const changeView = (v) => {
    setView(v);
    setExpanded(null);
  };

  const items = data?.items || [];
  const counts = data?.counts || { all: 0, sent: 0, failed: 0, skipped: 0, "gave-up": 0 };
  const pagination = data?.pagination || { total: 0, pages: 1, currentPage: 1 };
  const waiting = data?.waiting || [];
  const status = data?.status;
  const csvHref = `/api/admin/abandoned-carts/emails?format=csv&status=${encodeURIComponent(view)}&search=${encodeURIComponent(search)}`;

  const pager = (
    <div className="wp-pages">
      <span>{plural(pagination.total, "item")}</span>
      <button type="button" className="wp-pager" aria-label="Previous page" disabled={loading || pagination.currentPage <= 1} onClick={() => load(pagination.currentPage - 1)}>
        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
      </button>
      <span>{pagination.currentPage} of {pagination.pages}</span>
      <button type="button" className="wp-pager" aria-label="Next page" disabled={loading || pagination.currentPage >= pagination.pages} onClick={() => load(pagination.currentPage + 1)}>
        <ChevronRight className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <RequirePermission permission="orders.view">
      <Page>
        <PageHeader
          title="Abandoned Carts"
          aside={
            <>
              <a className="wp-btn" href={csvHref} download>
                <Download className="w-4 h-4" aria-hidden="true" /> Export CSV
              </a>
              {canEdit && (
                <button type="button" className="wp-btn wp-btn-primary" onClick={checkNow} disabled={scanning || status?.enabled === false} title={status?.enabled === false ? "Turn on automatic emails first" : undefined}>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" /> {scanning ? "Checking..." : "Check now"}
                </button>
              )}
            </>
          }
        />
        <CartsNavTabs active="activity" />
        <p className="wp-desc" style={{ margin: "0 0 12px" }}>
          Every reminder email sent to a shopper who left checkout, with the result of each one, and the carts waiting for their next email.
          The emails themselves, their timing and their discount codes are set under <Link href="/admin/abandoned-carts/emails" className="wp-link">Reminder emails</Link>.
        </p>

        {loadError && (
          <Notice type="error" onDismiss={() => setLoadError("")}>
            {loadError}{" "}
            <button type="button" className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => load(pagination.currentPage)}>Try again</button>
          </Notice>
        )}
        <SendingNotices status={status} now={now} />

        <div className="wp-stats">
          <div className="wp-stat">
            <div className="wp-stat-label">Sent in the last 24 hours</div>
            <div className="wp-stat-value">{data ? data.sentLast24h : "-"}</div>
          </div>
          <div className="wp-stat">
            <div className="wp-stat-label">Emails sent in total</div>
            <div className="wp-stat-value">{data ? counts.sent : "-"}</div>
          </div>
          <div className="wp-stat">
            <div className="wp-stat-label">Carts waiting for an email</div>
            <div className="wp-stat-value">{data ? waiting.length : "-"}</div>
            {status && <div className="wp-stat-delta">left after {status.idleMinutes} min without activity</div>}
          </div>
          <div className="wp-stat">
            <div className="wp-stat-label">Failed or gave up</div>
            <div className="wp-stat-value">{data ? counts.failed + counts["gave-up"] : "-"}</div>
          </div>
        </div>

        <Postbox id="recovery-waiting" title="Waiting to be emailed" aside={data ? plural(waiting.length, "cart") : undefined} flush>
          <div className="wp-table-box" style={{ border: 0, boxShadow: "none" }}>
            <table className="wp-list-table">
              <thead>
                <tr>
                  <th scope="col">Shopper</th>
                  <th scope="col" className="wp-hide-sm wp-num">Cart</th>
                  <th scope="col">Next email</th>
                  {canEdit && <th scope="col" style={{ width: 1 }}><span className="sr-only">Action</span></th>}
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr><td colSpan={canEdit ? 4 : 3}><Skeleton height={16} width="60%" /></td></tr>
                ) : waiting.length === 0 ? (
                  <tr><td colSpan={canEdit ? 4 : 3} className="wp-muted">No one is waiting. Shoppers who stop at checkout after entering their email show up here.</td></tr>
                ) : (
                  waiting.map((cart) => (
                    <tr key={cart._id}>
                      <td style={{ minWidth: 0, wordBreak: "break-all" }}>
                        <div className="wp-strong">{cart.name || cart.email}</div>
                        {cart.name && <div className="wp-small wp-muted">{cart.email}</div>}
                        {cart.lastError && <div className="wp-small" style={{ color: "var(--wp-danger)" }}>Last attempt failed: {cart.lastError}</div>}
                      </td>
                      <td className="wp-hide-sm wp-num" style={{ whiteSpace: "nowrap" }}>
                        <div className="wp-strong">{formatMoney(cart.cartTotal, storeCurrency)}</div>
                        <div className="wp-small wp-muted">{plural(cart.itemCount, "item")}</div>
                      </td>
                      <td style={{ minWidth: 0 }}>
                        <div style={{ wordBreak: "break-word" }}>{cart.nextEmail}</div>
                        <div className="wp-small wp-muted">
                          {cart.pending ? "being delivered" : cart.dueInMinutes > 0 ? `in about ${cart.dueInMinutes < 120 ? `${cart.dueInMinutes} min` : `${Math.round(cart.dueInMinutes / 60)} hours`}` : "at the next check"}
                          {cart.sentCount > 0 ? ` · ${plural(cart.sentCount, "email")} sent so far` : ` · idle ${cart.idleMinutes} min`}
                        </div>
                      </td>
                      {canEdit && (
                        <td>
                          <button type="button" className="wp-btn" disabled={sendingId === cart._id || cart.pending} onClick={() => sendNow(cart)}>
                            <Send className="w-4 h-4" aria-hidden="true" /> {sendingId === cart._id ? "Sending..." : "Send now"}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Postbox>

        <h2 style={{ fontSize: 16, fontWeight: 600, margin: "8px 0 0", color: "var(--wp-text)" }}>Activity</h2>
        <nav className="wp-subsub" aria-label="Filter the activity by result">
          {VIEWS.map((tab, i) => (
            <Fragment key={tab.value}>
              {i > 0 && <span className="wp-sep" aria-hidden="true">|</span>}
              <button type="button" className={view === tab.value ? "is-current" : undefined} aria-current={view === tab.value ? "page" : undefined} onClick={() => changeView(tab.value)}>
                {tab.label} <span className="wp-count">({data ? (counts[tab.value] ?? 0) : "-"})</span>
              </button>
            </Fragment>
          ))}
        </nav>

        <div className="wp-toolbar">
          <span className="wp-spacer" />
          <form className="wp-search" role="search" onSubmit={(e) => { e.preventDefault(); clearTimeout(searchTimer.current); load(1); }}>
            <label htmlFor="recovery-search" className="sr-only">Search the activity</label>
            <input id="recovery-search" type="search" className="wp-input" placeholder="Search email, code or error..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="wp-btn">Search</button>
          </form>
          {pager}
        </div>

        <div className="wp-table-box">
          <table className="wp-list-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Shopper</th>
                <th scope="col">Result</th>
                <th scope="col" className="wp-hide-sm">Voucher</th>
                <th scope="col" className="wp-hide-sm wp-num">Cart</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                [0, 1, 2, 3].map((i) => (
                  <tr key={`sk-${i}`} aria-hidden="true">
                    <td><Skeleton height={14} width="80%" /></td>
                    <td><Skeleton height={14} width="70%" /></td>
                    <td><Skeleton height={22} width={70} /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width="60%" /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width={60} style={{ marginLeft: "auto" }} /></td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="wp-muted">
                    {search ? <>No emails match &ldquo;{search}&rdquo;.</> : view === "all" ? "No reminder emails have been sent yet. They appear here as soon as the first one goes out." : "Nothing here."}
                  </td>
                </tr>
              ) : (
                items.map((row) => {
                  const st = STATUS[row.status] || { label: row.status, cls: "" };
                  const earlier = row.reason === "logged-before-activity-tracking";
                  const isOpen = expanded === row._id;
                  const toggle = () => setExpanded(isOpen ? null : row._id);
                  return (
                    <Fragment key={row._id}>
                      <tr className={isOpen ? "is-selected" : undefined}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div>{fmtDateTime(row.createdAt)}</div>
                          <div className="wp-small wp-muted">{earlier ? "Earlier send" : TRIGGERS[row.trigger] || row.trigger}{row.attempt > 1 ? `, attempt ${row.attempt}` : ""}</div>
                        </td>
                        <td style={{ minWidth: 0, wordBreak: "break-all" }}>
                          <button type="button" className="wp-row-title" aria-expanded={isOpen} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left" }} onClick={toggle}>
                            {row.email || "-"}
                          </button>
                          {row.firstName && <div className="wp-small wp-muted">{row.firstName}</div>}
                          {row.reminderName && <div className="wp-small wp-muted">{row.reminderName}{row.sandbox ? " · test mode, not delivered" : ""}</div>}
                          <div className="wp-mobile-meta">
                            {row.voucherCode ? <span className="font-mono">{row.voucherCode}</span> : null}{row.voucherCode ? " · " : ""}{formatMoney(row.cartTotal, storeCurrency)}
                          </div>
                          <div className="wp-row-actions">
                            <span><button type="button" onClick={toggle}>{isOpen ? "Hide details" : "View details"}</button></span>
                          </div>
                        </td>
                        <td>
                          <span className={`wp-pill wp-pill-sm ${st.cls}`}>{st.label}</span>
                          {row.status !== "sent" && (row.reason || row.error) && (
                            <div className="wp-small wp-muted" style={{ marginTop: 4, maxWidth: 260, wordBreak: "break-word" }}>{REASONS[row.reason] || row.error || row.reason}</div>
                          )}
                        </td>
                        <td className="wp-hide-sm">
                          {row.voucherCode ? (
                            <>
                              <div className="font-mono wp-strong">{row.voucherCode}</div>
                              <div className="wp-small wp-muted">
                                {row.voucherKind === "personal" ? "personal, one use" : row.voucherKind === "campaign" ? "campaign code" : ""}
                                {row.discountLabel ? `${row.voucherKind ? ", " : ""}${row.discountLabel}` : ""}
                              </div>
                            </>
                          ) : "-"}
                        </td>
                        <td className="wp-hide-sm wp-num" style={{ whiteSpace: "nowrap" }}>
                          <div className="wp-strong">{formatMoney(row.cartTotal, storeCurrency)}</div>
                          <div className="wp-small wp-muted">{plural(row.itemCount || 0, "item")}</div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="is-selected">
                          <td colSpan={5}>
                            <div className="wp-order-cols" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", padding: "4px 0" }}>
                              <div style={{ minWidth: 0 }}>
                                <h3>What was sent</h3>
                                <p style={{ margin: 0, wordBreak: "break-word" }}><span className="wp-strong">Subject:</span> {row.subject || "-"}</p>
                                <p style={{ margin: "6px 0 0", wordBreak: "break-word" }}><span className="wp-strong">Cart:</span> {(row.itemNames || []).join(", ") || "-"}</p>
                                <p style={{ margin: "6px 0 0" }}><span className="wp-strong">Shopper idle for:</span> {row.idleMinutes != null ? `${row.idleMinutes} min` : "-"}</p>
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <h3>Delivery</h3>
                                {earlier && <p className="wp-muted" style={{ margin: "0 0 6px" }}>This email went out before activity tracking was added, so the mail server&apos;s reply was not recorded.</p>}
                                <p style={{ margin: 0, wordBreak: "break-all" }}><span className="wp-strong">Message ID:</span> {row.messageId || "-"}</p>
                                <p style={{ margin: "6px 0 0", wordBreak: "break-word" }}><span className="wp-strong">Mail server said:</span> {row.smtpResponse || "-"}</p>
                                <p style={{ margin: "6px 0 0", wordBreak: "break-all" }}>
                                  <span className="wp-strong">Accepted:</span> {(row.accepted || []).join(", ") || "-"}
                                  {(row.rejected || []).length > 0 && <> · <span className="wp-strong">Rejected:</span> {row.rejected.join(", ")}</>}
                                </p>
                                {row.error && <p style={{ margin: "6px 0 0", color: "var(--wp-danger)", wordBreak: "break-word" }}><span className="wp-strong">Error:</span> {row.error}</p>}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="wp-toolbar">
          <span className="wp-spacer" />
          {pager}
        </div>
      </Page>
    </RequirePermission>
  );
}
