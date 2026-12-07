"use client";

// Shared admin UI kit for the email-marketing screens (owner: core-b; read-only for other UI engineers).
// Exact API contract: SPEC section 12.7. Extras exported at the bottom (Button, Notice, Toggle,
// RelativeTime, formatters, api) are additive and stable too.

import "./marketing.css";
import React, {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { toast } from "react-hot-toast";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CircleAlert,
  Info,
  LoaderCircle,
  Minus,
  Search,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  X,
} from "lucide-react";
import { SOURCES } from "@/lib/marketing/sources";
import AdminPageLayout from "@/components/admin/AdminPageLayout";
import { ToggleRow } from "@/components/admin/wp-list";
import { useMarketingSettings as useShellSettings } from "./context";
import Select from "@/components/ui/Select";

export { toast };
export { useMarketingSettings } from "./context";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/* ───────────────────────── formatting ───────────────────────── */

const nfInt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const nfCompact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/** 12345 → "12,345". null/undefined/NaN → "–". */
export function formatNumber(n, options) {
  const v = Number(n);
  if (n === null || n === undefined || !Number.isFinite(v)) return "–";
  return options ? new Intl.NumberFormat(undefined, options).format(v) : nfInt.format(v);
}

/** 12900 → "12.9K" (under 10,000 stays in full). */
export function formatCompact(n) {
  const v = Number(n);
  if (n === null || n === undefined || !Number.isFinite(v)) return "–";
  return Math.abs(v) < 10000 ? nfInt.format(v) : nfCompact.format(v);
}

/** ratio 0..1 → "12.3%". Pass digits to change precision. null → "–". */
export function formatPercent(ratio, digits = 1) {
  const v = Number(ratio);
  if (ratio === null || ratio === undefined || !Number.isFinite(v)) return "–";
  return new Intl.NumberFormat(undefined, {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(v);
}

function toDate(d) {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "27 Nov 2026" in the viewer's locale. */
export function formatDate(d) {
  const date = toDate(d);
  return date ? date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "–";
}

/** "27 Nov 2026, 14:05" in the viewer's locale. */
export function formatDateTime(d) {
  const date = toDate(d);
  return date
    ? date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "–";
}

const rtf = typeof Intl !== "undefined" && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }) : null;
const REL_UNITS = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "3 hours ago" / "in 2 days" / "just now". */
export function formatRelative(d, now = Date.now()) {
  const date = toDate(d);
  if (!date) return "–";
  const diff = Math.round((date.getTime() - now) / 1000);
  const abs = Math.abs(diff);
  if (abs < 45) return diff <= 0 ? "just now" : "in a few seconds";
  for (const [unit, secs] of REL_UNITS) {
    if (abs >= secs || unit === "minute") {
      const value = Math.round(diff / secs);
      return rtf ? rtf.format(value, unit) : `${Math.abs(value)} ${unit}${Math.abs(value) === 1 ? "" : "s"} ${value < 0 ? "ago" : "from now"}`;
    }
  }
  return formatDateTime(date);
}

const MERGE_TAG_NAMES = { first_name: "First name", last_name: "Last name", email: "Email", store_name: "Store name", shop_url: "Shop link", year: "Year" };

/** Subject lines for display: "Hi {{first_name|there}}" -> "Hi [First name]", so templates read as plain English. */
export function readableSubject(s) {
  if (!s) return s;
  return String(s).replace(/\{\{\s*([a-z_]+)\s*(?:\|[^}]*)?\}\}/gi, (m, k) => (MERGE_TAG_NAMES[k.toLowerCase()] ? `[${MERGE_TAG_NAMES[k.toLowerCase()]}]` : m));
}

/** Relative time with the absolute date/time as tooltip: <RelativeTime date={doc.createdAt} />. */
export function RelativeTime({ date, fallback = "–", className }) {
  const d = toDate(date);
  if (!d) return <span className={className}>{fallback}</span>;
  return (
    <time dateTime={d.toISOString()} title={formatDateTime(d)} className={className} suppressHydrationWarning>
      {formatRelative(d)}
    </time>
  );
}

/* ───────────────────────── api ───────────────────────── */

function buildQuery(query) {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((item) => params.append(k, String(item)));
    else params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

/**
 * fetch wrapper for the admin JSON APIs: api(path, { method, body, query, signal, headers }).
 * Resolves with the parsed JSON (or null for an empty body); throws Error(message) on a non-2xx
 * response, with err.status and err.data attached. body may be a plain object (sent as JSON) or FormData.
 */
export async function api(path, { method, body, query, signal, headers } = {}) {
  const opts = {
    method: method || (body !== undefined ? "POST" : "GET"),
    headers: { Accept: "application/json", ...(headers || {}) },
    credentials: "same-origin",
    signal,
  };
  if (body !== undefined) {
    if (typeof FormData !== "undefined" && body instanceof FormData) opts.body = body;
    else {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
  }
  let res;
  try {
    res = await fetch(path + buildQuery(query), opts);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    const e = new Error("Network error: check your connection and try again.");
    e.status = 0;
    throw e;
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const fallback =
      res.status === 401
        ? "Your session has expired. Sign in again."
        : res.status === 403
          ? "You don't have permission to do that."
          : res.status === 404
            ? "Not found."
            : `Request failed (${res.status}).`;
    const message = (data && (data.error || data.message)) || fallback;
    const err = new Error(typeof message === "string" ? message : fallback);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
api.api = api;

/** Hook form of api(): `const api = useApi()` (also `const { api } = useApi()`); the function is stable. */
export function useApi() {
  return api;
}

/* ───────────────────────── layers (modal / drawer / confirm) ───────────────────────── */

const noopSubscribe = () => () => {};
function useIsClient() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

function portalTarget() {
  if (typeof document === "undefined") return null;
  return document.querySelector(".admin-dashboard-container") || document.body;
}

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

function focusables(node) {
  if (!node) return [];
  return [...node.querySelectorAll(FOCUSABLE)].filter((el) => !el.hasAttribute("inert") && el.getClientRects().length > 0);
}

const layerStack = [];
let scrollLocks = 0;
let savedOverflow = "";

/** Focus trap + Esc + scroll lock + focus restore for one open layer. */
function useLayer(open, panelRef, onEscape) {
  const escRef = useRef(onEscape);
  useEffect(() => {
    escRef.current = onEscape;
  });

  useEffect(() => {
    if (!open) return undefined;
    const id = {};
    layerStack.push(id);
    const previous = typeof document !== "undefined" ? document.activeElement : null;

    if (scrollLocks === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLocks += 1;

    const raf = requestAnimationFrame(() => {
      const node = panelRef.current;
      if (!node || node.contains(document.activeElement)) return;
      const preferred = node.querySelector("[data-autofocus]");
      const target = preferred || focusables(node).find((el) => !el.classList.contains("mk-dialog-close")) || node;
      target.focus({ preventScroll: true });
    });

    const onKey = (e) => {
      if (layerStack[layerStack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        escRef.current?.();
        return;
      }
      if (e.key !== "Tab") return;
      const node = panelRef.current;
      if (!node) return;
      const items = focusables(node);
      if (items.length === 0) {
        e.preventDefault();
        node.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !node.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !node.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey, true);
      const idx = layerStack.indexOf(id);
      if (idx !== -1) layerStack.splice(idx, 1);
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.style.overflow = savedOverflow;
      if (previous && typeof previous.focus === "function" && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open, panelRef]);
}

function DialogHead({ titleId, title, onClose, closeDisabled }) {
  return (
    <div className="mk-dialog-head">
      <h2 id={titleId} className="mk-dialog-title">
        {title}
      </h2>
      {onClose && (
        <button
          type="button"
          className="mk-iconbtn mk-dialog-close"
          onClick={onClose}
          aria-label="Close"
          disabled={closeDisabled}
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Centered dialog. size: "sm" | "md" (default) | "lg" | "xl". Esc and the backdrop call onClose. */
export function Modal({ open, title, onClose, children, footer, size = "md", closeOnBackdrop = true, ariaLabel }) {
  const isClient = useIsClient();
  const panelRef = useRef(null);
  const titleId = useId();
  useLayer(Boolean(open) && isClient, panelRef, onClose);
  if (!open || !isClient) return null;
  const target = portalTarget();
  if (!target) return null;
  return createPortal(
    <div className="mk-layer mk-layer--modal">
      <div className="mk-overlay" aria-hidden="true" onClick={closeOnBackdrop ? onClose : undefined} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : ariaLabel || "Dialog"}
        tabIndex={-1}
        className={cx("mk-modal", `mk-modal--${size}`)}
      >
        {title !== undefined && title !== null && <DialogHead titleId={titleId} title={title} onClose={onClose} />}
        <div className="mk-dialog-body">{children}</div>
        {footer && <div className="mk-dialog-foot">{footer}</div>}
      </div>
    </div>,
    target
  );
}

/** Side panel from the right. width: px number or CSS length (default 560); full width on phones. */
export function Drawer({ open, title, onClose, width = 560, children, footer, ariaLabel }) {
  const isClient = useIsClient();
  const panelRef = useRef(null);
  const titleId = useId();
  useLayer(Boolean(open) && isClient, panelRef, onClose);
  if (!open || !isClient) return null;
  const target = portalTarget();
  if (!target) return null;
  const w = typeof width === "number" ? `${width}px` : width;
  return createPortal(
    <div className="mk-layer mk-layer--drawer">
      <div className="mk-overlay" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : ariaLabel || "Panel"}
        tabIndex={-1}
        className="mk-drawer"
        style={{ maxWidth: `min(100vw, ${w})` }}
      >
        <DialogHead titleId={titleId} title={title} onClose={onClose} />
        <div className="mk-dialog-body">{children}</div>
        {footer && <div className="mk-dialog-foot">{footer}</div>}
      </div>
    </div>,
    target
  );
}

/**
 * Confirmation for destructive or sending actions. tone "danger" | "primary".
 * requireText: the user must type this exact text before the confirm button enables.
 * busy: disables both buttons and shows a spinner (keep the dialog open while the request runs).
 */
export function ConfirmDialog({
  open,
  title = "Are you sure?",
  body,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "primary",
  busy = false,
  requireText,
  onConfirm,
  onCancel,
}) {
  const isClient = useIsClient();
  const panelRef = useRef(null);
  const titleId = useId();
  const bodyId = useId();
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setTyped("");
  }
  const cancel = useCallback(() => {
    if (!busy) onCancel?.();
  }, [busy, onCancel]);
  useLayer(Boolean(open) && isClient, panelRef, cancel);
  if (!open || !isClient) return null;
  const target = portalTarget();
  if (!target) return null;
  const textOk = !requireText || typed.trim() === String(requireText);
  const canConfirm = textOk && !busy;
  const Icon = tone === "danger" ? TriangleAlert : Info;
  const submit = (e) => {
    e.preventDefault();
    if (canConfirm) onConfirm?.();
  };
  return createPortal(
    <div className="mk-layer mk-layer--modal">
      <div className="mk-overlay" aria-hidden="true" onClick={cancel} />
      <form
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body ? bodyId : undefined}
        tabIndex={-1}
        className="mk-modal mk-modal--sm"
        onSubmit={submit}
      >
        <div className="mk-dialog-body">
          <div className="mk-confirm">
            <span className={cx("mk-confirm-icon", `mk-confirm-icon--${tone === "danger" ? "danger" : "primary"}`)} aria-hidden="true">
              <Icon />
            </span>
            <div className="mk-confirm-text">
              <h2 id={titleId} className="mk-dialog-title">
                {title}
              </h2>
              {body && (
                <div id={bodyId} className="mk-confirm-body">
                  {body}
                </div>
              )}
              {requireText && (
                <div className="mk-confirm-require mk-field">
                  <label htmlFor={inputId} className="mk-label">
                    Type <code className="mk-code">{requireText}</code> to confirm
                  </label>
                  <input
                    id={inputId}
                    className="mk-input"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    data-autofocus
                    disabled={busy}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="mk-dialog-foot">
          <button type="button" className="mk-btn" onClick={cancel} disabled={busy} data-autofocus={!requireText && tone === "danger" ? true : undefined}>
            {cancelLabel}
          </button>
          <button
            type="submit"
            className={cx("mk-btn", tone === "danger" ? "mk-btn--danger" : "mk-btn--primary")}
            disabled={!canConfirm}
            aria-busy={busy || undefined}
            data-autofocus={!requireText && tone !== "danger" ? true : undefined}
          >
            {busy && <LoaderCircle className="mk-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    target
  );
}

/* ───────────────────────── basic building blocks ───────────────────────── */

/**
 * A marketing screen's title, wp-admin style: AdminPageLayout's header (h1.wp-heading-inline, then
 * `actions` as page-title-action buttons) followed by the sandbox / SMTP notice. Used as the first
 * child of <div className="mk-page">, which supplies the wp-admin gutter. `description` is not shown
 * (wp-admin screens carry no tagline); breadcrumbs are passed through to AdminPageLayout.
 */
export function PageHeader({ title, description, actions, breadcrumbs, notices = true }) {
  return (
    <div className="mk-header">
      <AdminPageLayout
        title={title}
        breadcrumbs={breadcrumbs}
        subtitle={actions ? <span className="mk-title-actions">{actions}</span> : undefined}
      >
        {notices && <ShellNotices />}
      </AdminPageLayout>
    </div>
  );
}

/**
 * The sandbox / SMTP notices every marketing screen shows under its title (wp-admin notice style).
 * Reads the settings MarketingShell loads.
 */
export function ShellNotices() {
  const { settings, smtp } = useShellSettings();
  if (!settings) return null;
  const mode = settings.deliveryMode === "live" ? "live" : "sandbox";
  if (mode === "sandbox") {
    return (
      <div className="mk-notice mk-notice--warning" role="status">
        <div className="mk-notice-body">
          <p>
            <strong>Sandbox mode:</strong> emails are simulated and nothing is delivered.{" "}
            <Link href="/admin/marketing/settings#delivery">Delivery settings</Link>
          </p>
        </div>
      </div>
    );
  }
  if (smtp && smtp.configured === false) {
    return (
      <div className="mk-notice mk-notice--danger" role="alert">
        <div className="mk-notice-body">
          <p>
            <strong>Live mode, but SMTP is not configured.</strong> Sends will fail until the server has mail credentials.{" "}
            <Link href="/admin/marketing/settings#smtp">Fix in settings</Link>
          </p>
        </div>
      </div>
    );
  }
  return null;
}

/* ───────────────────────── wp-admin form & edit-screen layout ───────────────────────── */

/** <table class="form-table">: children are FormRow elements. */
export function FormTable({ children, className }) {
  return (
    <table className={cx("mk-form-table", className)} role="presentation">
      <tbody>{children}</tbody>
    </table>
  );
}

/** One form-table row: label (th) | control + description (td). */
export function FormRow({ label, htmlFor, hint, required, children }) {
  return (
    <tr>
      <th scope="row">
        {label && (htmlFor ? <label htmlFor={htmlFor}>{label}{required && <span className="mk-req" aria-hidden="true">*</span>}</label> : <span>{label}</span>)}
      </th>
      <td>
        {children}
        {hint && <p className="mk-description">{hint}</p>}
      </td>
    </tr>
  );
}

/** Post-editor layout: main column + right sidebar (~280px), stacked under 851px. */
export function EditLayout({ main, side, className }) {
  return (
    <div className={cx("mk-poststuff", className)}>
      <div className="mk-post-body">{main}</div>
      {side && <div className="mk-post-side">{side}</div>}
    </div>
  );
}

/**
 * The post editor's "Publish" box: rows (misc info) + footer with an optional destructive link at
 * the left (deleteAction) and the primary action(s) at the right.
 */
export function PublishBox({ title = "Publish", children, minorActions, deleteAction, primaryAction, id }) {
  return (
    <section className="mk-card mk-publish" id={id}>
      <div className="mk-card-head">
        <h2 className="mk-card-title">{title}</h2>
      </div>
      {minorActions && <div className="mk-publish-minor">{minorActions}</div>}
      {children && <div className="mk-publish-misc">{children}</div>}
      {(deleteAction || primaryAction) && (
        <div className="mk-publish-major">
          <div className="mk-publish-delete">{deleteAction}</div>
          <div className="mk-publish-primary">{primaryAction}</div>
        </div>
      )}
    </section>
  );
}

/** A row of the Publish box: "Status: <strong>Draft</strong>". */
export function PublishRow({ label, children }) {
  return (
    <div className="mk-publish-row">
      {label && <span className="mk-publish-label">{label}: </span>}
      <span className="mk-publish-value">{children}</span>
    </div>
  );
}

/**
 * wp-admin list-screen header row: status filter links (subsubsub) at the left, search box at the right.
 * views: [{ id, label, count }], value, onChange(id); search: node (SearchInput with buttonLabel).
 */
export function ListViews({ views, value, onChange, search, ariaLabel = "Filter by status" }) {
  const list = Array.isArray(views) ? views : [];
  return (
    <div className="mk-listhead">
      {list.length > 0 && (
        <ul className="mk-subsubsub" aria-label={ariaLabel}>
          {list.map((t, i) => {
            const current = t.id === value;
            return (
              <li key={t.id}>
                <button type="button" className={cx("mk-view", current && "current")} aria-current={current ? "page" : undefined} onClick={() => onChange?.(t.id)}>
                  {t.label}
                  {t.count !== undefined && t.count !== null && <span className="mk-count"> ({formatNumber(t.count)})</span>}
                </button>
                {i < list.length - 1 && <span className="mk-sep" aria-hidden="true"> |</span>}
              </li>
            );
          })}
        </ul>
      )}
      {search && <div className="mk-search-box">{search}</div>}
    </div>
  );
}

/**
 * Bulk actions control: <select> + Apply. options [{ value, label }], onApply(value). Disabled
 * when nothing is selected.
 */
export function BulkActions({ options, onApply, disabled, selectedCount = 0 }) {
  const [v, setV] = useState("");
  const id = useId();
  return (
    <div className="mk-bulk">
      <label htmlFor={id} className="mk-sr-only">
        Select bulk action
      </label>
      <Select id={id} className="mk-select mk-select--auto" value={v} onChange={(e) => setV(e.target.value)}>
        <option value="">Bulk actions</option>
        {(options || []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      <Button
        size="sm"
        disabled={disabled || !v || selectedCount === 0}
        onClick={() => {
          onApply?.(v);
          setV("");
        }}
      >
        Apply
      </Button>
    </div>
  );
}

/** White card. title (node), actions (node, right of the title), padded (default true). */
export function Card({ title, actions, children, padded = true, footer, className, id, bodyClassName }) {
  return (
    <section className={cx("mk-card", className)} id={id}>
      {(title || actions) && (
        <div className="mk-card-head">
          {title ? <h2 className="mk-card-title">{title}</h2> : <span />}
          {actions && <div className="mk-card-actions">{actions}</div>}
        </div>
      )}
      {padded ? <div className={cx("mk-card-body", bodyClassName)}>{children}</div> : children}
      {footer && <div className="mk-card-foot">{footer}</div>}
    </section>
  );
}

/** Shimmering placeholder block. width/height: number (px) or CSS length. */
export function Skeleton({ width = "100%", height = 14, radius = 6, className, style }) {
  return (
    <span
      aria-hidden="true"
      className={cx("mk-skel", className)}
      style={{
        width: typeof width === "number" ? `${width}px` : width,
        height: typeof height === "number" ? `${height}px` : height,
        borderRadius: typeof radius === "number" ? `${radius}px` : radius,
        ...style,
      }}
    />
  );
}

function renderIcon(icon, props) {
  if (!icon) return null;
  if (isValidElement(icon)) return icon;
  const Icon = icon;
  return <Icon aria-hidden="true" {...props} />;
}

/**
 * KPI tile. delta: a number (percent change, e.g. 12.5 → "+12.5%"), or
 * { value, label, format: "percent" | "number" | "points", invert } (invert: true when down is good).
 */
export function StatCard({ label, value, hint, delta, icon, loading, href }) {
  const d = delta === null || delta === undefined ? null : typeof delta === "object" ? delta : { value: delta };
  let deltaEl = null;
  if (!loading && d && d.value !== null && d.value !== undefined && Number.isFinite(Number(d.value))) {
    const v = Number(d.value);
    const dir = v > 0 ? "up" : v < 0 ? "down" : "flat";
    const good = d.invert ? dir === "down" : dir === "up";
    const tone = dir === "flat" ? "flat" : good ? "up" : "down";
    const fmt = d.format || "percent";
    const abs = Math.abs(v);
    const text =
      fmt === "number"
        ? formatNumber(abs)
        : fmt === "points"
          ? `${abs.toFixed(1)} pts`
          : `${abs >= 100 ? Math.round(abs) : abs.toFixed(1).replace(/\.0$/, "")}%`;
    const Icon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
    const sign = dir === "up" ? "+" : dir === "down" ? "−" : "";
    deltaEl = (
      <span className={cx("mk-delta", `mk-delta--${tone}`)}>
        <Icon aria-hidden="true" />
        <span className="mk-sr-only">{dir === "up" ? "Up" : dir === "down" ? "Down" : "No change"}</span>
        {sign}
        {text}
      </span>
    );
  }
  const body = (
    <>
      <div className="mk-stat-top">
        <div className="mk-stat-label">{label}</div>
      </div>
      {loading ? (
        <Skeleton width="55%" height={28} />
      ) : (
        <div className="mk-stat-value">{value === null || value === undefined || value === "" ? "–" : value}</div>
      )}
      {loading ? (
        <Skeleton width="70%" height={12} />
      ) : (
        (deltaEl || hint) && (
          <div className="mk-stat-foot">
            {deltaEl}
            {deltaEl && d?.label && <span className="mk-hint">{d.label}</span>}
            {hint && <span className="mk-hint">{hint}</span>}
          </div>
        )
      )}
    </>
  );
  if (href) {
    return (
      <Link href={href} className="mk-stat mk-focusable" style={{ textDecoration: "none" }} aria-busy={loading || undefined}>
        {body}
      </Link>
    );
  }
  return (
    <div className="mk-stat" aria-busy={loading || undefined}>
      {body}
    </div>
  );
}

/** Friendly "nothing here yet" panel. icon: lucide component or element; action: node. */
export function EmptyState({ icon, title, body, action, compact = false }) {
  return (
    <div className={cx("mk-empty", compact && "mk-empty--compact")} role="status">
      {title && <div className="mk-empty-title">{title}</div>}
      {body && <p className="mk-empty-body">{body}</p>}
      {action && <div className="mk-empty-action">{action}</div>}
    </div>
  );
}

/* ───────────────────────── badges ───────────────────────── */

const STATUS_META = {
  // contacts
  subscribed: { label: "Subscribed", tone: "success" },
  not_subscribed: { label: "Not subscribed", tone: "neutral" },
  unsubscribed: { label: "Unsubscribed", tone: "muted" },
  bounced: { label: "Bounced", tone: "danger" },
  complained: { label: "Complained", tone: "danger" },
  // campaigns
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "info", pulse: true },
  sent: { label: "Sent", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "muted" },
  stopped: { label: "Stopped", tone: "muted" },
  failed: { label: "Failed", tone: "danger" },
  // messages
  queued: { label: "Queued", tone: "info" },
  skipped: { label: "Skipped", tone: "warning" },
  delivered: { label: "Delivered", tone: "success" },
  opened: { label: "Opened", tone: "success" },
  clicked: { label: "Clicked", tone: "success" },
  // automations / enrollments
  active: { label: "Active", tone: "success", pulse: true },
  inactive: { label: "Inactive", tone: "neutral" },
  waiting: { label: "Waiting", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  exited: { label: "Exited", tone: "muted" },
  // delivery mode
  sandbox: { label: "Sandbox", tone: "warning" },
  live: { label: "Live", tone: "success" },
};

/** Status pill for contact, campaign, message, automation and enrollment statuses. */
export function StatusBadge({ status, label }) {
  const key = String(status || "").toLowerCase();
  const meta = STATUS_META[key] || { label: key ? key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Unknown", tone: "neutral" };
  return (
    <span className={cx("mk-badge", `mk-tone-${meta.tone}`, meta.pulse && "mk-badge--pulse")} data-status={key}>
      <span className="mk-badge-dot" aria-hidden="true" />
      {label || meta.label}
    </span>
  );
}

/** Category pill using the SOURCES labels (src/lib/marketing/sources.js). */
export function CategoryBadge({ type, label }) {
  const known = Object.prototype.hasOwnProperty.call(SOURCES, type);
  const text = label || (known ? SOURCES[type].label : String(type || "Unknown"));
  return (
    <span
      className={cx("mk-badge", known ? `mk-cat-${type}` : "mk-tone-neutral")}
      title={known ? SOURCES[type].description : undefined}
      data-category={type}
    >
      {text}
    </span>
  );
}

/* ───────────────────────── tabs ───────────────────────── */

/** Filter tabs: tabs [{ id, label, count }], value (selected id), onChange(id). Arrow keys move. */
export function Tabs({ tabs, value, onChange, ariaLabel = "Filter" }) {
  const list = Array.isArray(tabs) ? tabs : [];
  const refs = useRef([]);
  const onKeyDown = (e, i) => {
    let next = null;
    if (e.key === "ArrowRight") next = (i + 1) % list.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
    onChange?.(list[next].id);
  };
  return (
    <div className="mk-tabs" role="tablist" aria-label={ariaLabel}>
      {list.map((t, i) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected || (value === undefined && i === 0) ? 0 : -1}
            className="mk-tab"
            onClick={() => onChange?.(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
            {t.count !== undefined && t.count !== null && <span className="mk-tab-count">({formatNumber(t.count)})</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ───────────────────────── forms ───────────────────────── */

/**
 * Label + control + hint/error. The single child control gets id, aria-describedby and
 * aria-invalid wired automatically (keeps its own id if it has one).
 */
export function Field({ label, hint, error, required, children, className, htmlFor }) {
  const autoId = useId();
  const single = Children.count(children) === 1 && isValidElement(children) ? children : null;
  // Wire a native control or a custom component; a wrapper <div> etc. is left alone (pass htmlFor).
  const only =
    single && (typeof single.type !== "string" || ["input", "select", "textarea"].includes(single.type)) ? single : null;
  const controlId = (only && only.props.id) || htmlFor || autoId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [only?.props?.["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;
  const control = only
    ? cloneElement(only, {
        id: controlId,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : only.props["aria-invalid"],
        "aria-required": required || only.props["aria-required"] || undefined,
      })
    : children;
  return (
    <div className={cx("mk-field", className)}>
      {label && (
        <label className="mk-label" htmlFor={htmlFor || (only ? controlId : undefined)}>
          {label}
          {required && (
            <span className="mk-req" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {control}
      {hint && (
        <p id={hintId} className="mk-field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mk-field-error" role="alert">
          <CircleAlert aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Search box with a debounced onChange(value) (default 300 ms). Esc clears.
 * The parent may still change `value` from outside (e.g. "Clear filters").
 */
export function SearchInput({ value = "", onChange, placeholder = "Search…", delay = 300, ariaLabel, autoFocus, className, buttonLabel }) {
  const [text, setText] = useState(value ?? "");
  const [seen, setSeen] = useState(value ?? "");
  const [emitted, setEmitted] = useState(value ?? "");
  const timer = useRef(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  if ((value ?? "") !== seen) {
    setSeen(value ?? "");
    if ((value ?? "") !== emitted) {
      setText(value ?? "");
      setEmitted(value ?? "");
    }
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  const emit = (next, immediate) => {
    clearTimeout(timer.current);
    const fire = () => {
      setEmitted(next);
      onChangeRef.current?.(next);
    };
    if (immediate) fire();
    else timer.current = setTimeout(fire, delay);
  };
  return (
    <div className={cx("mk-search", buttonLabel && "mk-search--wp", className)} role="search">
      {!buttonLabel && <Search className="mk-search-icon" aria-hidden="true" />}
      <input
        type="search"
        className="mk-input"
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        autoFocus={autoFocus}
        onChange={(e) => {
          setText(e.target.value);
          emit(e.target.value, false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && text) {
            e.preventDefault();
            e.stopPropagation();
            setText("");
            emit("", true);
          } else if (e.key === "Enter") {
            e.preventDefault();
            emit(text, true);
          }
        }}
      />
      {text && (
        <button
          type="button"
          className="mk-iconbtn mk-search-clear"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            emit("", true);
          }}
        >
          <X aria-hidden="true" />
        </button>
      )}
      {buttonLabel && (
        <button type="button" className="mk-btn mk-search-submit" onClick={() => emit(text, true)}>
          {buttonLabel}
        </button>
      )}
    </div>
  );
}

/** Accessible on/off switch: <Toggle checked onChange={(next) => …} label="Double opt-in" />. */
export function Toggle({ checked, onChange, label, disabled, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={typeof label === "string" ? label : undefined}
      className="mk-toggle"
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
    />
  );
}

/* ───────────────────────── buttons & notices ───────────────────────── */

/**
 * Button: variant "primary" | "secondary" (default) | "danger" | "ghost" | "link"; size "sm" | "md" | "lg".
 * href renders a next/link. loading shows a spinner and disables. icon: lucide component.
 */
export const Button = React.forwardRef(function Button(
  { variant = "secondary", size = "md", loading = false, icon, iconRight, href, block, className, children, disabled, type, ...rest },
  ref
) {
  const cls = cx(
    "mk-btn",
    variant && variant !== "secondary" && `mk-btn--${variant}`,
    size !== "md" && `mk-btn--${size}`,
    block && "mk-btn--block",
    className
  );
  // wp-admin buttons are text only: a decorative icon shows only on an icon-only button.
  const hasText = children !== null && children !== undefined && children !== false && children !== "";
  const content = (
    <>
      {loading ? <LoaderCircle className="mk-spin" aria-hidden="true" /> : !hasText && renderIcon(icon)}
      {children}
      {!loading && !hasText && renderIcon(iconRight)}
    </>
  );
  if (href && !disabled) {
    return (
      <Link ref={ref} href={href} className={cls} {...rest}>
        {content}
      </Link>
    );
  }
  return (
    <button ref={ref} type={type || "button"} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
});

/** WordPress-style notice strip: tone "info" | "success" | "warning" | "danger"; action: node on the right. */
export function Notice({ tone = "info", title, children, action, role }) {
  return (
    <div className={cx("mk-notice", `mk-notice--${tone}`)} role={role || (tone === "danger" ? "alert" : "status")}>
      <div className="mk-notice-body">
        {title && <div className="mk-notice-title">{title}</div>}
        {children}
      </div>
      {action && <div className="mk-notice-action">{action}</div>}
    </div>
  );
}

/* ───────────────────────── email preview ───────────────────────── */

function escapeAttr(v) {
  return String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Makes a stored (sent) email safe to display in the admin: removes the open-tracking pixel so
 * viewing it never records an open, swaps signed click-tracking links back to their real
 * destinations, and sends every click to a new window, which the sandboxed frame blocks, so a click
 * in the preview can never record a click or hit an unsubscribe link.
 */
export function emailPreviewHtml(html) {
  let out = String(html || "");
  out = out.replace(/<img\b[^>]*\/api\/marketing\/o\/[^>]*>/gi, "");
  out = out.replace(/href=(["'])([^"']*\/api\/marketing\/c\/[^"']*)\1/gi, (m, q, url) => {
    try {
      const dest = new URL(url.replace(/&amp;/g, "&"), "http://localhost").searchParams.get("u");
      return dest ? `href=${q}${escapeAttr(dest)}${q}` : m;
    } catch {
      return m;
    }
  });
  out = out.replace(/\starget=(["'])_(self|top|parent)\1/gi, ' target="_blank"');
  const base = '<base target="_blank">';
  return /<head[^>]*>/i.test(out) ? out.replace(/<head[^>]*>/i, (h) => h + base) : base + out;
}

/**
 * Sandboxed preview of a stored email (scripts, forms, navigation and popups all blocked).
 * width: CSS width of the frame (e.g. 375 for a phone); height defaults to 640.
 */
export function EmailPreview({ html, title = "Email preview", width = "100%", height = 640 }) {
  const doc = useMemoHtml(html);
  return (
    <div className="mk-preview-frame">
      <iframe
        title={title}
        sandbox=""
        srcDoc={doc}
        referrerPolicy="no-referrer"
        style={{ width: typeof width === "number" ? `${width}px` : width, height: typeof height === "number" ? `${height}px` : height }}
      />
    </div>
  );
}

function useMemoHtml(html) {
  const [cache, setCache] = useState({ src: null, out: "" });
  if (cache.src !== html) {
    const next = { src: html, out: emailPreviewHtml(html) };
    setCache(next);
    return next.out;
  }
  return cache.out;
}

/* ───────────────────────── data table ───────────────────────── */

function keyOf(row, rowKey, index) {
  if (typeof rowKey === "function") return rowKey(row, index);
  if (typeof rowKey === "string") return row?.[rowKey] ?? index;
  return row?._id ?? row?.id ?? index;
}

function normSort(sort) {
  if (!sort) return { key: null, dir: "asc", asString: false };
  if (typeof sort === "string") {
    return sort.startsWith("-") ? { key: sort.slice(1), dir: "desc", asString: true } : { key: sort, dir: "asc", asString: true };
  }
  return { key: sort.key ?? null, dir: sort.dir === "desc" ? "desc" : "asc", asString: false };
}


/**
 * Table with sorting, selection, skeleton loading, empty state and pagination; turns into cards
 * under 640 px (each cell labelled; the first column is the card title).
 *
 * columns: [{ key, label, render(row, index), width, align: "left"|"right"|"center", sortable, hideOnMobile }]
 * rowKey: field name or (row) => key (default _id | id)
 * selectable + selected (array of keys) + onSelectChange(keys)
 * sort: { key, dir: "asc"|"desc" } or "field" / "-field"; onSortChange receives the same shape
 * page (1-based), pageSize, total, onPageChange(page)
 * onRowClick(row): whole row clickable (Enter/Space too); interactive cells should stopPropagation.
 * rowActions(row): [{ key, label, href | onClick, tone: "danger", hidden }] shown under the first
 *   column on hover/focus (wp-admin row actions; always visible on phones).
 * toolbar: node at the left of the top tablenav (bulk actions, filters); the pagination sits at
 *   its right and again under the table (wp-admin tablenav top/bottom).
 */
export function DataTable({
  columns = [],
  rows = [],
  rowKey,
  loading = false,
  empty,
  selectable = false,
  selected = [],
  onSelectChange,
  sort,
  onSortChange,
  page,
  pageSize,
  total,
  onPageChange,
  onRowClick,
  caption,
  skeletonRows = 6,
  rowActions,
  toolbar,
}) {
  const list = Array.isArray(rows) ? rows : [];
  const sel = Array.isArray(selected) ? selected : [];
  const selSet = new Set(sel.map(String));
  const keys = list.map((r, i) => keyOf(r, rowKey, i));
  const allOnPage = keys.length > 0 && keys.every((k) => selSet.has(String(k)));
  const someOnPage = keys.some((k) => selSet.has(String(k)));
  const s = normSort(sort);
  const colCount = columns.length + (selectable ? 1 : 0);

  const toggleAll = () => {
    if (!onSelectChange) return;
    if (allOnPage) {
      const pageSet = new Set(keys.map(String));
      onSelectChange(sel.filter((k) => !pageSet.has(String(k))));
    } else {
      const merged = [...sel];
      keys.forEach((k) => {
        if (!selSet.has(String(k))) merged.push(k);
      });
      onSelectChange(merged);
    }
  };
  const toggleOne = (k) => {
    if (!onSelectChange) return;
    if (selSet.has(String(k))) onSelectChange(sel.filter((x) => String(x) !== String(k)));
    else onSelectChange([...sel, k]);
  };
  const changeSort = (col) => {
    if (!onSortChange) return;
    const dir = s.key === col.key && s.dir === "asc" ? "desc" : s.key === col.key ? "asc" : col.defaultDir || "asc";
    onSortChange(s.asString || typeof sort === "string" ? (dir === "desc" ? `-${col.key}` : col.key) : { key: col.key, dir });
  };

  const hasPaging = Number.isFinite(Number(total)) && Number(pageSize) > 0 && typeof onPageChange === "function";
  const pages = hasPaging ? Math.max(1, Math.ceil(Number(total) / Number(pageSize))) : 1;
  const current = Math.min(Math.max(1, Number(page) || 1), pages);

  const headCheckRef = useCallback(
    (el) => {
      if (el) el.indeterminate = someOnPage && !allOnPage;
    },
    [someOnPage, allOnPage]
  );

  const showEmpty = !loading && list.length === 0;

  const pager = (where) => (
    <nav className="mk-pager" aria-label={where === "top" ? "Pagination" : "Pagination (bottom)"}>
      <span className="mk-pager-info" aria-live={where === "top" ? "polite" : undefined}>
        {formatNumber(total)} {Number(total) === 1 ? "item" : "items"}
      </span>
      {pages > 1 && (
        <span className="mk-pager-controls">
          <button type="button" className="mk-pager-btn" onClick={() => onPageChange(1)} disabled={current <= 1 || loading} aria-label="First page">
            «
          </button>
          <button type="button" className="mk-pager-btn" onClick={() => onPageChange(current - 1)} disabled={current <= 1 || loading} aria-label="Previous page">
            ‹
          </button>
          <span className="mk-pager-of">
            {formatNumber(current)} of {formatNumber(pages)}
          </span>
          <button type="button" className="mk-pager-btn" onClick={() => onPageChange(current + 1)} disabled={current >= pages || loading} aria-label="Next page">
            ›
          </button>
          <button type="button" className="mk-pager-btn" onClick={() => onPageChange(pages)} disabled={current >= pages || loading} aria-label="Last page">
            »
          </button>
        </span>
      )}
    </nav>
  );

  return (
    <div className="mk-table-card">
      {(toolbar || (hasPaging && Number(total) > 0)) && (
        <div className="mk-tablenav mk-tablenav--top">
          <div className="mk-tablenav-left">{toolbar}</div>
          {hasPaging && Number(total) > 0 && pager("top")}
        </div>
      )}
      <div className="mk-table-scroll">
        <table className="mk-table wp-list-table" aria-busy={loading || undefined}>
          {caption && <caption className="mk-sr-only">{caption}</caption>}
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className="mk-th mk-col-check check-column">
                  <input
                    ref={headCheckRef}
                    type="checkbox"
                    className="mk-check"
                    checked={allOnPage}
                    onChange={toggleAll}
                    disabled={list.length === 0}
                    aria-label="Select all rows on this page"
                  />
                </th>
              )}
              {columns.map((col, ci) => {
                const active = s.key === col.key;
                const ariaSort = col.sortable ? (active ? (s.dir === "desc" ? "descending" : "ascending") : "none") : undefined;
                const SortIcon = active ? (s.dir === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={cx("mk-th", ci === 0 && "column-primary", col.align && `mk-align-${col.align}`)}
                    style={col.width ? { width: typeof col.width === "number" ? `${col.width}px` : col.width } : undefined}
                  >
                    {col.sortable && onSortChange ? (
                      <button type="button" className="mk-sort" data-active={active || undefined} onClick={() => changeSort(col)}>
                        {col.label}
                        <SortIcon aria-hidden="true" />
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading &&
              Array.from({ length: list.length > 0 ? Math.min(list.length, skeletonRows) : skeletonRows }, (_, i) => (
                <tr key={`sk-${i}`} className="mk-table-row">
                  {selectable && (
                    <td className="mk-td mk-col-check check-column">
                      <Skeleton width={16} height={16} radius={3} />
                    </td>
                  )}
                  {columns.map((col, ci) => (
                    <td key={col.key} className={cx("mk-td", ci === 0 && "mk-cell-primary column-primary")} data-colname={ci !== 0 && typeof col.label === "string" ? col.label : undefined}>
                      <span className="mk-cell" style={{ display: "block", width: "100%" }}>
                        <Skeleton width={ci === 0 ? "70%" : `${40 + ((i * 17 + ci * 23) % 45)}%`} height={12} style={{ marginLeft: col.align === "right" ? "auto" : undefined }} />
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            {!loading &&
              list.map((row, i) => {
                const k = keys[i];
                const isSel = selSet.has(String(k));
                const clickable = typeof onRowClick === "function";
                return (
                  <tr
                    key={String(k)}
                    className={cx("mk-table-row", clickable && "mk-table-row--click", isSel && "mk-table-row--selected", selectable && "mk-has-check")}
                    onClick={clickable ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      clickable
                        ? (e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick(row);
                            }
                          }
                        : undefined
                    }
                    tabIndex={clickable ? 0 : undefined}
                    aria-selected={selectable ? isSel : undefined}
                  >
                    {selectable && (
                      <td className="mk-td mk-col-check check-column" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" className="mk-check" checked={isSel} onChange={() => toggleOne(k)} aria-label="Select row" />
                      </td>
                    )}
                    {columns.map((col, ci) => {
                      const content = col.render ? col.render(row, i) : row?.[col.key];
                      const isEmpty = content === null || content === undefined || content === "" || content === false;
                      const acts = ci === 0 && typeof rowActions === "function" ? (rowActions(row) || []).filter((a) => a && !a.hidden) : [];
                      return (
                        <td
                          key={col.key}
                          className={cx(
                            "mk-td",
                            col.align && `mk-align-${col.align}`,
                            ci === 0 && "mk-cell-primary column-primary"
                          )}
                          data-colname={ci !== 0 && typeof col.label === "string" ? col.label : undefined}
                        >
                          {ci === 0 && (
                            <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                              <ToggleRow />
                            </span>
                          )}
                          <span className="mk-cell">{isEmpty ? <span className="mk-muted">–</span> : content}</span>
                          {acts.length > 0 && (
                            <span className="mk-row-actions" onClick={(e) => e.stopPropagation()}>
                              {acts.map((a, ai) => (
                                <span key={a.key || a.label} className={cx("mk-row-action", a.tone === "danger" && "is-danger")}>
                                  {a.href ? (
                                    <Link href={a.href}>{a.label}</Link>
                                  ) : (
                                    <button type="button" onClick={() => a.onClick?.(row)} disabled={a.disabled}>
                                      {a.label}
                                    </button>
                                  )}
                                  {ai < acts.length - 1 && <span className="mk-sep" aria-hidden="true"> | </span>}
                                </span>
                              ))}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            {showEmpty && (
              <tr className="mk-table-empty">
                <td colSpan={colCount}>{empty || <EmptyState compact title="Nothing to show" body="No rows match the current filters." />}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {hasPaging && Number(total) > 0 && <div className="mk-tablenav mk-tablenav--bottom">{pager("bottom")}</div>}
    </div>
  );
}
