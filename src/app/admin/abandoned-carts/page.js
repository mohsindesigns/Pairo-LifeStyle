"use client";

import { useState, useEffect, useCallback, useRef, Fragment } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, Mail, Phone, MapPin, Clock, Send } from "lucide-react";
import { toast } from "react-hot-toast";
import { Page, PageHeader, Notice, Skeleton, formatMoney } from "@/components/admin/ui";
import { usePopup } from "@/context/PopupContext";
import RequirePermission from "@/components/admin/RequirePermission";
import ThemedSelect from "@/components/ui/ThemedSelect";
import VisitorJourneyDrawer from "@/components/admin/VisitorJourneyDrawer";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { CartsNavTabs } from "@/components/admin/cart-reminders/parts";
import SendReminderDialog from "@/components/admin/cart-reminders/SendReminderDialog";
import { can } from "@/lib/rbac";
import { JOURNEY_STEPS, STOP_FILTERS, cartStop } from "@/lib/journeyStage";
import OffsiteLink from "@/components/ui/OffsiteLink";

// Read-mostly screen: the records are written by the storefront checkout. The admin can
// view them, email the shopper a reminder and move them to the Trash (no Add new / Duplicate — they are shopper data).
const VIEWS = [
  { value: "active", label: "Not Yet Completed" },
  { value: "errors", label: "Hit an error" },
  { value: "recovered", label: "Completed (Recovered)" },
  { value: "all", label: "All" },
  { value: "trash", label: "Trash" },
];

async function readError(res, fallback) {
  try {
    const data = await res.json();
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

const cartName = (item) =>
  item.shippingAddress?.fullName ||
  `${item.contact?.firstName || ""} ${item.contact?.lastName || ""}`.trim() ||
  item.contact?.email ||
  "Unknown";

const fmtDateTime = (v) => (v ? new Date(v).toLocaleString() : "—");

// "Austin, Texas, United States": where the visitor's IP address is, so the shopper's real location can be compared with
// the address they typed.
const placeOf = (loc) => (loc ? [loc.city, loc.state, loc.country].filter(Boolean).join(", ") : "");

// Why a checkout attempt failed (src/lib/checkoutErrors.js): the label and its colours.
const RED = { background: "#fcf0f1", color: "#8a2424" };
const AMBER = { background: "#fcf9e8", color: "#6e4f00" };
const GREY = { background: "#f0f0f1", color: "#3c434a" };
const REASONS = {
  card_declined: { label: "Card declined", chip: RED },
  order_refused: { label: "Order refused", chip: AMBER },
  form: { label: "Form not finished", chip: GREY },
  security: { label: "Security check", chip: GREY },
  site_error: { label: "Site error", chip: RED },
  connection: { label: "Connection error", chip: GREY },
  too_many: { label: "Too many attempts", chip: GREY },
};
const REASON_FILTERS = ["card_declined", "order_refused", "form", "security", "connection", "site_error", "too_many"];
const reasonOf = (key) => REASONS[key] || { label: "Error", chip: GREY };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const chipStyle = (c) => ({ ...c, display: "inline-block", padding: "1px 8px", borderRadius: 3, fontWeight: 600 });

// The "Stopped at" bar: one segment per step, coloured by how far the shopper got.
const STOP_LABELS = Object.fromEntries(JOURNEY_STEPS.map((s) => [s.key, s.short]));
function segmentColor(stop, i) {
  if (stop.ordered) return "#00a32a";
  if (i < stop.index) return "#2271b1";
  if (i === stop.index) return stop.error ? "#d63638" : "#dba617";
  return "#dcdcde";
}

/** The "Stopped at" cell: the step, the bar of steps, and a few words on what happened. */
function StoppedAt({ item }) {
  const stop = cartStop(item);
  const noJourney = !item.visitorId && !stop.ordered;
  return (
    <>
      <div className="wp-strong" style={stop.ordered ? { color: "#00611a" } : undefined}>{stop.short}</div>
      <div style={{ display: "flex", gap: 3, margin: "5px 0 4px" }} aria-hidden="true">
        {JOURNEY_STEPS.map((s, i) => <span key={s.key} style={{ width: 22, height: 6, background: segmentColor(stop, i) }} />)}
      </div>
      <div className="wp-muted wp-small">{stop.line}</div>
      {noJourney && (
        <div className="wp-muted wp-small" style={{ marginTop: 2 }}>
          {item.journey === "none"
            ? "No journey recorded: shopper declined analytics cookies"
            : "No journey recorded: cart is from before journeys were linked"}
        </div>
      )}
    </>
  );
}

/** The "Why not completed" cell: the latest error's reason, its short line, and how many tries failed. */
function WhyNotCompleted({ item, onDetails }) {
  const last = item.lastError;
  const count = item.errorCount || (item.checkoutErrors || []).length;
  if (!last?.reason || !count) {
    return item.status === "recovered"
      ? <span className="wp-muted">No error.</span>
      : <span className="wp-muted">No error. Left checkout without pressing Pay.</span>;
  }
  const r = reasonOf(last.reason);
  const recovered = item.status === "recovered";
  const tries = last.reason === "card_declined" ? plural(count, "failed attempt", "failed attempts") : plural(count, "attempt", "attempts");
  const line = recovered
    ? (last.reason === "card_declined" ? "Then paid with another card" : "Then placed the order")
    : (last.summary || last.message);
  return (
    <>
      <span style={chipStyle(r.chip)}>{r.label}</span>
      {line && <div className={recovered ? "wp-muted" : undefined} style={{ marginTop: 4, wordBreak: "break-word" }}>{line}</div>}
      <div className="wp-muted wp-small">
        {[tries, last.method].filter(Boolean).join(" · ")}
        {!recovered && (
          <> · <button type="button" onClick={onDetails} className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: "inherit" }}>see details</button></>
        )}
      </div>
    </>
  );
}

/** Every failed try at checkout, newest first, with what the shopper saw and the details for staff. */
function CheckoutAttempts({ errors }) {
  const list = [...(errors || [])].reverse();
  if (!list.length) return null;
  const cell = { padding: "6px 10px", verticalAlign: "top", textAlign: "left" };
  return (
    <div style={{ marginBottom: 14 }}>
      <h3>Checkout attempts</h3>
      <div className="wp-table-box">
        <table className="wp-list-table" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th scope="col" style={{ ...cell, width: 150 }}>When</th>
              <th scope="col" style={{ ...cell, width: 120 }}>Payment</th>
              <th scope="col" style={{ ...cell, width: 140 }}>Reason</th>
              <th scope="col" style={cell}>What the shopper saw</th>
              <th scope="col" style={cell}>Details for staff</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => {
              const r = reasonOf(e.reason);
              return (
                <tr key={i}>
                  <td style={cell} className="wp-muted">{fmtDateTime(e.at)}</td>
                  <td style={cell}>{e.method || "—"}</td>
                  <td style={{ ...cell, fontWeight: 600, color: r.chip.color }}>{r.label}</td>
                  <td style={{ ...cell, wordBreak: "break-word" }}>{e.message || "—"}</td>
                  <td style={{ ...cell, wordBreak: "break-word" }} className="wp-muted">{e.detail || e.summary || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function AbandonedCartsPage() {
  const { showConfirm } = usePopup();
  const storeCurrency = useStoreCurrency();
  const { data: session } = useSession();
  const canSend = can(session?.user, "orders.update") || can(session?.user, "orders.edit");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState("active");
  const [counts, setCounts] = useState(null);
  const [pagination, setPagination] = useState({ total: 0, pages: 1, currentPage: 1 });
  const [expanded, setExpanded] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkAction, setBulkAction] = useState("Bulk actions");
  const [reasonFilter, setReasonFilter] = useState("");
  const [stopFilter, setStopFilter] = useState("");
  // ?cart=<id> (the journey drawer's "Open the abandoned cart" link): that one cart, opened.
  const [onlyCart, setOnlyCart] = useState(null);
  const [journeyCart, setJourneyCart] = useState(null);
  const [remindCart, setRemindCart] = useState(null); // the cart of the open "Send reminder" popup
  const searchTimer = useRef(null);

  const isTrash = view === "trash";

  const fetchItems = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = onlyCart
        ? new URLSearchParams({ id: onlyCart })
        : new URLSearchParams({ page: String(page), status: view, search, reason: reasonFilter, stop: stopFilter });
      const res = await fetch(`/api/admin/abandoned-carts?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to load abandoned carts.");
      setItems(data.items || []);
      setCounts(data.counts || null);
      setPagination(data.pagination);
      setSelectedIds([]);
      setLoadError("");
    } catch (e) {
      console.error(e);
      setLoadError(e.message || "Failed to load abandoned carts.");
    } finally {
      setLoading(false);
    }
  }, [search, view, reasonFilter, stopFilter, onlyCart]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("cart");
    if (id && /^[a-f0-9]{24}$/i.test(id)) {
      Promise.resolve().then(() => { setOnlyCart(id); setExpanded(id); });
    }
  }, []);

  const showAllCarts = () => {
    setOnlyCart(null);
    setExpanded(null);
    window.history.replaceState({}, "", window.location.pathname);
  };

  // From the drawer: show that cart's details in the list (in place when it is on this page).
  const openCartFromJourney = (id) => {
    setJourneyCart(null);
    if (!items.some((i) => i._id === id)) setOnlyCart(id);
    setExpanded(id);
  };

  // Live search (debounced); submitting the search form runs it immediately.
  useEffect(() => {
    searchTimer.current = setTimeout(() => fetchItems(1), 400);
    return () => clearTimeout(searchTimer.current);
  }, [fetchItems]);

  const runSearchNow = (e) => {
    e?.preventDefault();
    clearTimeout(searchTimer.current);
    fetchItems(1);
  };

  const pageAfterRemoving = (n) =>
    n >= items.length && pagination.currentPage > 1 ? pagination.currentPage - 1 : pagination.currentPage;

  // --- single-record requests (throw on failure) ---
  const trashCart = async (id) => {
    const res = await fetch(`/api/admin/abandoned-carts?id=${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(await readError(res, "Failed to move to trash."));
  };
  const restoreCart = async (id) => {
    const res = await fetch("/api/admin/abandoned-carts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isDeleted: false }),
    });
    if (!res.ok) throw new Error(await readError(res, "Failed to restore."));
  };
  const deleteCartPermanently = async (id) => {
    const res = await fetch(`/api/admin/abandoned-carts?id=${id}&permanent=true`, { method: "DELETE" });
    if (!res.ok) throw new Error(await readError(res, "Failed to delete."));
  };

  const runRowAction = async (action, messages) => {
    const p = action().then(() => fetchItems(pageAfterRemoving(1)));
    toast.promise(p, {
      loading: messages.loading,
      success: messages.success,
      error: (err) => err.message || messages.error,
    });
    try { await p; } catch { /* surfaced via toast */ }
  };

  const handleTrash = (item) => runRowAction(() => trashCart(item._id), {
    loading: "Moving to trash...",
    success: "Moved to the Trash.",
    error: "Failed to move to trash.",
  });

  const handleRestore = (item) => runRowAction(() => restoreCart(item._id), {
    loading: "Restoring...",
    success: "Restored.",
    error: "Failed to restore.",
  });

  const handleDeletePermanently = async (item) => {
    const ok = await showConfirm(
      `The abandoned cart of ${cartName(item)} will be deleted permanently. This cannot be undone.`,
      "Delete permanently?",
      { confirmText: "Delete Permanently", danger: true }
    );
    if (!ok) return;
    runRowAction(() => deleteCartPermanently(item._id), {
      loading: "Deleting...",
      success: "Deleted permanently.",
      error: "Failed to delete.",
    });
  };

  const BULK = {
    "Move to Trash": { verb: "moved to the Trash", run: trashCart },
    Restore: { verb: "restored", run: restoreCart },
    "Delete Permanently": { verb: "deleted permanently", run: deleteCartPermanently },
  };

  const handleBulkAction = async () => {
    const def = BULK[bulkAction];
    if (!def) {
      toast.error("Choose a bulk action first.");
      return;
    }
    if (selectedIds.length === 0) {
      toast.error("Select at least one record.");
      return;
    }
    const n = selectedIds.length;
    const ok = bulkAction === "Delete Permanently"
      ? await showConfirm(
          `${n} record${n === 1 ? "" : "s"} will be deleted permanently. This cannot be undone.`,
          "Delete permanently?",
          { confirmText: "Delete Permanently", danger: true }
        )
      : await showConfirm(`Apply "${bulkAction}" to ${n} record${n === 1 ? "" : "s"}?`);
    if (!ok) return;

    let done = 0;
    let failed = 0;
    for (const id of selectedIds) {
      try {
        await def.run(id);
        done++;
      } catch {
        failed++;
      }
    }
    setBulkAction("Bulk actions");
    fetchItems(pageAfterRemoving(done));
    if (failed === 0) toast.success(`${done} record${done === 1 ? "" : "s"} ${def.verb}.`);
    else toast.error(`${bulkAction}: ${done} done, ${failed} failed.`);
  };

  const toggleSelect = (id) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  const allSelected = items.length > 0 && selectedIds.length === items.length;
  const someSelected = selectedIds.length > 0;
  const toggleSelectAll = () => setSelectedIds(allSelected ? [] : items.map((i) => i._id));

  const changeView = (v) => {
    setView(v);
    setBulkAction("Bulk actions");
    setExpanded(null);
  };

  const headerRow = (
    <tr>
      <th scope="col" className="wp-check-col">
        <input
          type="checkbox"
          aria-label="Select all"
          checked={allSelected}
          ref={(el) => { if (el) el.indeterminate = someSelected && !allSelected; }}
          onChange={toggleSelectAll}
        />
      </th>
      <th scope="col">Customer</th>
      <th scope="col" className="wp-hide-sm">Location</th>
      <th scope="col" className="wp-hide-sm wp-num" style={{ textAlign: "right" }}>Cart</th>
      <th scope="col" className="wp-hide-sm">Status</th>
      <th scope="col" className="wp-hide-sm" style={{ minWidth: 170 }}>Stopped at</th>
      <th scope="col" className="wp-hide-sm" style={{ minWidth: 200 }}>Why not completed</th>
      <th scope="col" className="wp-hide-sm">Last activity</th>
    </tr>
  );

  const pager = (
    <div className="wp-pages">
      <span>{pagination.total} {pagination.total === 1 ? "item" : "items"}</span>
      <button
        type="button"
        className="wp-pager"
        aria-label="Previous page"
        disabled={loading || pagination.currentPage <= 1}
        onClick={() => fetchItems(pagination.currentPage - 1)}
      >
        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
      </button>
      <span>{pagination.currentPage} of {pagination.pages}</span>
      <button
        type="button"
        className="wp-pager"
        aria-label="Next page"
        disabled={loading || pagination.currentPage >= pagination.pages}
        onClick={() => fetchItems(pagination.currentPage + 1)}
      >
        <ChevronRight className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <RequirePermission permission="orders.view">
      <Page>
        <PageHeader title="Abandoned Carts" />
        <CartsNavTabs active="carts" />
        <p className="wp-desc" style={{ margin: "0 0 8px" }}>
          Checkout sessions where a shopper started entering their details. Completed ones turned into an order. <b>&ldquo;Stopped at&rdquo;</b> is the furthest step they reached; open <b>View journey</b> to see every page and click that led there. The emails sent to them are under <Link href="/admin/abandoned-carts/emails" className="wp-link">Reminder emails</Link> and <Link href="/admin/abandoned-carts/activity" className="wp-link">Activity</Link>.
        </p>

        <nav className="wp-subsub" aria-label="Filter abandoned carts by status">
          {VIEWS.map((tab, i) => (
            <Fragment key={tab.value}>
              {i > 0 && <span className="wp-sep" aria-hidden="true">|</span>}
              <button
                type="button"
                className={view === tab.value ? "is-current" : undefined}
                aria-current={view === tab.value ? "page" : undefined}
                onClick={() => changeView(tab.value)}
              >
                {tab.label} <span className="wp-count">({counts ? (counts[tab.value] ?? 0) : "-"})</span>
              </button>
            </Fragment>
          ))}
        </nav>

        <div className="wp-toolbar ac-toolbar">
          <label htmlFor="abandoned-carts-bulk" className="sr-only">Bulk actions</label>
          <ThemedSelect
            id="abandoned-carts-bulk"
            className="wp-select"
            value={bulkAction}
            onChange={(e) => setBulkAction(e.target.value)}
          >
            <option>Bulk actions</option>
            {isTrash ? (
              <>
                <option>Restore</option>
                <option>Delete Permanently</option>
              </>
            ) : (
              <option>Move to Trash</option>
            )}
          </ThemedSelect>
          <button type="button" className="wp-btn" onClick={handleBulkAction}>Apply</button>
          <label htmlFor="abandoned-carts-stop" className="sr-only">Stopped at</label>
          <ThemedSelect
            id="abandoned-carts-stop"
            className="wp-select"
            value={stopFilter}
            onChange={(e) => { setStopFilter(e.target.value); setExpanded(null); }}
          >
            <option value="">Stopped at: all steps</option>
            {STOP_FILTERS.map((k) => <option key={k} value={k}>Stopped at: {STOP_LABELS[k]}</option>)}
          </ThemedSelect>
          <label htmlFor="abandoned-carts-reason" className="sr-only">Why not completed</label>
          <ThemedSelect
            id="abandoned-carts-reason"
            className="wp-select"
            value={reasonFilter}
            onChange={(e) => { setReasonFilter(e.target.value); setExpanded(null); }}
          >
            <option value="">All reasons</option>
            {REASON_FILTERS.map((k) => <option key={k} value={k}>{REASONS[k].label}</option>)}
          </ThemedSelect>
          <span className="wp-spacer" />
          <form className="wp-search" role="search" onSubmit={runSearchNow}>
            <label htmlFor="abandoned-carts-search" className="sr-only">Search abandoned carts</label>
            <input
              id="abandoned-carts-search"
              type="search"
              placeholder="Search carts..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="wp-input"
            />
            <button type="submit" className="wp-btn">Search</button>
          </form>
        </div>

        <div className="wp-toolbar">
          <span className="wp-spacer" />
          {pager}
        </div>

        {loadError && (
          <Notice type="error" onDismiss={() => setLoadError("")}>
            {loadError}{" "}
            <button type="button" className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => fetchItems(pagination.currentPage)}>
              Try again
            </button>
          </Notice>
        )}

        {onlyCart && (
          <Notice type="info">
            Showing one cart.{" "}
            <button type="button" className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={showAllCarts}>Show all carts</button>
          </Notice>
        )}

        <div className="wp-table-box">
          <table className="wp-list-table">
            <thead>{headerRow}</thead>
            <tbody>
              {loading && items.length === 0 ? (
                [0, 1, 2, 3].map((i) => (
                  <tr key={`sk-${i}`} aria-hidden="true">
                    <td className="wp-check-col"><Skeleton height={16} width={16} /></td>
                    <td><Skeleton height={16} width="60%" /><Skeleton height={12} width="45%" style={{ marginTop: 8 }} /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width="70%" /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width={60} style={{ marginLeft: "auto" }} /></td>
                    <td className="wp-hide-sm"><Skeleton height={22} width={84} /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width="70%" /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width="70%" /></td>
                    <td className="wp-hide-sm"><Skeleton height={14} width="70%" /></td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="wp-muted">
                    {search
                      ? <>No abandoned carts match &ldquo;{search}&rdquo;.</>
                      : isTrash ? "No abandoned carts in the Trash." : "No abandoned carts found."}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const name = cartName(item);
                  const isOpen = expanded === item._id;
                  const toggleOpen = () => setExpanded(isOpen ? null : item._id);
                  const count = (item.items || []).reduce((n, it) => n + (Number(it.quantity) || 1), 0);
                  const amount = formatMoney(item.cartTotal || item.cartSubtotal || 0, storeCurrency);
                  const selected = selectedIds.includes(item._id);
                  const location = [item.shippingAddress?.city, item.shippingAddress?.state, item.shippingAddress?.country].filter(Boolean).join(", ");
                  const remindersSent = (item.reminders || []).filter((r) => r.status === "sent").length + (item.recoveryEmail?.sent ? 1 : 0) + (item.reminderEmail?.sent ? 1 : 0);
                  // Shown in the Status column on wide screens and inside the customer card on phones.
                  const statusBlock = (
                    <>
                      <span className={`wp-pill wp-pill-sm ${item.status === "recovered" ? "wp-st-delivered" : "wp-st-confirmed"}`}>
                        {item.status === "recovered" ? "Completed" : "In Progress"}
                      </span>
                      {item.status === "recovered" && item.orderId?.orderNumber && (
                        <div className="wp-muted wp-small" style={{ marginTop: 4 }}>Order #{item.orderId.orderNumber}</div>
                      )}
                      {remindersSent > 0 && (
                        <div className="wp-muted wp-small" style={{ marginTop: 4 }}>{remindersSent} reminder email{remindersSent === 1 ? "" : "s"} sent</div>
                      )}
                      {canSend && !isTrash && item.status === "active" && item.contact?.email && (
                        <button type="button" className="wp-btn" style={{ marginTop: 6, whiteSpace: "nowrap" }} aria-label={`Send a reminder email to ${name}`} onClick={() => setRemindCart(item)}>
                          <Send className="w-3 h-3" aria-hidden="true" /> Send reminder
                        </button>
                      )}
                    </>
                  );
                  return (
                    <Fragment key={item._id}>
                      <tr className={selected || isOpen ? "is-selected" : undefined}>
                        <td className="wp-check-col">
                          <input
                            type="checkbox"
                            aria-label={`Select ${name}`}
                            checked={selected}
                            onChange={() => toggleSelect(item._id)}
                          />
                        </td>
                        <td className="ac-customer" style={{ minWidth: 0, wordBreak: "break-word" }}>
                          <button
                            type="button"
                            className="wp-row-title"
                            aria-expanded={isOpen}
                            style={{ background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left" }}
                            onClick={toggleOpen}
                          >
                            {name}
                          </button>
                          {item.contact?.email && (
                            <div className="wp-small" style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2, overflowWrap: "anywhere" }}>
                              <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />{item.contact.email}
                            </div>
                          )}
                          {item.contact?.phone && (
                            <div className="wp-small wp-muted" style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                              <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />{item.contact.phone}
                            </div>
                          )}
                          {/* Phones: the other columns are hidden, so the card carries status, step and the reminder button. */}
                          <div className="ac-mobile">
                            <div className="ac-mobile-meta">
                              {count} item{count === 1 ? "" : "s"} · <span className="wp-strong">{amount}</span> · {fmtDateTime(item.updatedAt)}
                            </div>
                            {location && (
                              <div className="ac-mobile-meta">
                                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />{location}
                              </div>
                            )}
                            <div className="ac-mobile-status">{statusBlock}</div>
                            <div className="ac-mobile-stop">
                              <StoppedAt item={item} />
                              {item.lastError?.reason && (item.errorCount || (item.checkoutErrors || []).length) > 0 && (
                                <div style={{ marginTop: 8 }}>
                                  <WhyNotCompleted item={item} onDetails={() => setExpanded(item._id)} />
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="wp-row-actions">
                            {isTrash ? (
                              <>
                                <span><button type="button" onClick={() => handleRestore(item)}>Restore</button></span>
                                <span><button type="button" className="is-danger" onClick={() => handleDeletePermanently(item)}>Delete Permanently</button></span>
                              </>
                            ) : (
                              <>
                                {item.visitorId && <span><button type="button" className="wp-strong" onClick={() => setJourneyCart(item._id)}>View journey</button></span>}
                                <span><button type="button" onClick={toggleOpen}>{isOpen ? "Hide details" : "View details"}</button></span>
                                <span><button type="button" className="is-danger" onClick={() => handleTrash(item)}>Trash</button></span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="wp-hide-sm wp-muted">
                          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                            {location || "—"}
                          </div>
                          <div className="wp-small" style={{ marginTop: 2 }}>IP: {item.ipAddress || "—"}</div>
                          {placeOf(item.ipLocation) && <div className="wp-small" style={{ marginTop: 2 }}>Located: {placeOf(item.ipLocation)}</div>}
                        </td>
                        <td className="wp-hide-sm wp-num" style={{ whiteSpace: "nowrap" }}>
                          <div className="wp-strong">{amount}</div>
                          <div className="wp-muted wp-small">{count} item{count === 1 ? "" : "s"}</div>
                        </td>
                        <td className="wp-hide-sm">{statusBlock}</td>
                        <td className="wp-hide-sm">
                          <StoppedAt item={item} />
                        </td>
                        <td className="wp-hide-sm">
                          <WhyNotCompleted item={item} onDetails={() => setExpanded(item._id)} />
                        </td>
                        <td className="wp-hide-sm wp-muted">
                          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />{fmtDateTime(item.updatedAt)}
                          </div>
                          <div className="wp-small" style={{ marginTop: 2 }}>Started: {fmtDateTime(item.createdAt)}</div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="is-selected">
                          <td colSpan={8}>
                            <CheckoutAttempts errors={item.checkoutErrors} />
                            <div className="wp-order-cols" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", padding: "4px 0" }}>
                              <div style={{ minWidth: 0 }}>
                                <h3>Shipping address entered</h3>
                                <address className="wp-addr" style={{ wordBreak: "break-word" }}>
                                  {item.shippingAddress?.fullName || "—"}<br />
                                  {item.shippingAddress?.street || "—"}<br />
                                  {[item.shippingAddress?.city, item.shippingAddress?.state, item.shippingAddress?.zip].filter(Boolean).join(", ") || "—"}<br />
                                  {item.shippingAddress?.country || "—"}<br />
                                  {item.shippingAddress?.phone || "—"}
                                </address>
                                <p className="wp-muted wp-small" style={{ margin: "8px 0 0", wordBreak: "break-all" }}>IP: {item.ipAddress || "—"}</p>
                                {item.ipLocation && (
                                  <div className="wp-small" style={{ margin: "6px 0 0", lineHeight: 1.6 }}>
                                    <strong>Location from IP:</strong> {placeOf(item.ipLocation) || "—"}
                                    {item.ipLocation.countryCode ? ` (${item.ipLocation.countryCode})` : ""}
                                    {item.ipLocation.county ? <><br />County: {item.ipLocation.county}</> : null}
                                    {item.ipLocation.postal && item.ipLocation.postal !== "N/A" ? <><br />Postal / Zip: {item.ipLocation.postal}</> : null}
                                    {item.ipLocation.isp ? <><br />ISP: {item.ipLocation.isp}</> : null}
                                    {item.ipLocation.lat != null && item.ipLocation.lon != null ? (
                                      <><br />{/* Google Maps refuses to be framed, so it opens in its own tab. */}<OffsiteLink className="wp-link" href={item.ipLocation.mapsUrl || `https://www.google.com/maps?q=${item.ipLocation.lat},${item.ipLocation.lon}`}>
                                        Pinpoint map ({Number(item.ipLocation.lat).toFixed(4)}, {Number(item.ipLocation.lon).toFixed(4)})
                                      </OffsiteLink></>
                                    ) : null}
                                  </div>
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <h3>Cart items</h3>
                                {(item.items || []).length === 0 ? <p className="wp-muted" style={{ margin: 0 }}>No items</p> : (
                                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                                    {item.items.map((it, idx) => (
                                      <li key={idx} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        {it.image && (
                                          <span className="wp-thumb" style={{ width: 32, height: 32 }}>
                                            <img src={it.image} alt="" />
                                          </span>
                                        )}
                                        <span style={{ minWidth: 0, wordBreak: "break-word" }}>
                                          {it.name} × {it.quantity} — <span className="wp-strong">{formatMoney((it.price || 0) * (it.quantity || 1), storeCurrency)}</span>
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {item.recoveryEmail?.sent && (
                                  <p className="wp-muted wp-small" style={{ margin: "10px 0 0" }}>
                                    Recovery email sent {fmtDateTime(item.recoveryEmail.sentAt)}
                                    {item.recoveryEmail.voucherCode && <> · voucher <span className="font-mono">{item.recoveryEmail.voucherCode}</span></>}
                                  </p>
                                )}
                                {(item.reminders || []).filter((r) => r.status === "sent" || r.status === "failed").map((r, i) => (
                                  <p key={i} className="wp-muted wp-small" style={{ margin: "6px 0 0" }}>
                                    Reminder email {r.status === "sent" ? `sent ${fmtDateTime(r.sentAt)}` : "failed"}
                                    {r.code && <> · code <span className="font-mono">{r.code}</span></>}
                                  </p>
                                ))}
                                {item.reminderSkip && (
                                  <p className="wp-muted wp-small" style={{ margin: "6px 0 0" }}>
                                    Not emailed: {{ excluded: "on the Exclude list", unsubscribed: "unsubscribed", not_opted_in: "did not agree to marketing emails", frequency: "already emailed about another cart recently", empty_cart: "nothing left that can be bought" }[item.reminderSkip] || item.reminderSkip}
                                  </p>
                                )}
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
            <tfoot>{headerRow}</tfoot>
          </table>
        </div>

        <p className="wp-muted wp-small" style={{ margin: "8px 0 0" }}>
          Steps in the bar: Viewed product · Added to cart · Started checkout · Entered shipping · Payment · Ordered. Blue = reached, amber = where they stopped, red = stopped on an error, green = ordered.
        </p>

        <div className="wp-toolbar">
          <span className="wp-spacer" />
          {pager}
        </div>

        {remindCart && (
          <SendReminderDialog
            cartId={remindCart._id}
            name={cartName(remindCart)}
            onClose={() => setRemindCart(null)}
            onSent={() => { setRemindCart(null); fetchItems(pagination.currentPage); }}
          />
        )}

        {journeyCart && (
          <VisitorJourneyDrawer cartId={journeyCart} onClose={() => setJourneyCart(null)} onOpenCart={openCartFromJourney} />
        )}
      </Page>
    </RequirePermission>
  );
}
