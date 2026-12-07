"use client";

import Link from "next/link";
import Select from "@/components/ui/Select";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Monitor, Smartphone } from "lucide-react";
import {
  Button,
  DataTable,
  Drawer,
  EmailPreview,
  EmptyState,
  Notice,
  PageHeader,
  RelativeTime,
  Skeleton,
  StatusBadge,
  ListViews,
  SearchInput,
  formatDateTime,
  formatNumber,
  readableSubject,
  useApi,
} from "@/components/admin/marketing/ui";
import DatePicker from "@/components/ui/DatePicker";

const PAGE_SIZE = 25;

const KIND_META = {
  campaign: { label: "Campaign", tone: "info" },
  automation: { label: "Automation", tone: "automation" },
  transactional: { label: "Store email", tone: "neutral" },
  direct: { label: "Direct", tone: "direct" },
  test: { label: "Test", tone: "warning" },
  cart_reminder: { label: "Cart reminder", tone: "neutral" },
};
const KIND_ORDER = ["campaign", "automation", "cart_reminder", "transactional", "direct", "test"];
const STATUS_OPTIONS = [
  ["", "All statuses"],
  ["sent", "Sent"],
  ["queued", "Queued"],
  ["sending", "Sending"],
  ["failed", "Failed"],
  ["skipped", "Skipped"],
];
const SKIP_REASONS = {
  reserved_domain: "Reserved test domain (never delivered in live mode)",
  cancelled: "Campaign was stopped",
  unsubscribed: "Contact unsubscribed",
  bounced: "Address bounced earlier",
  complained: "Contact marked an email as spam",
  suppressed: "Address is suppressed",
  no_address: "No physical mailing address in settings",
};

function KindBadge({ kind }) {
  const meta = KIND_META[kind] || { label: kind || "Unknown", tone: "neutral" };
  return <span className={`mk-badge mk-kind mk-kind--${meta.tone}`}>{meta.label}</span>;
}

/** Accepts the log API's list response in any of its likely shapes. */
function normalizeList(data) {
  const rows = data?.messages || data?.items || data?.rows || (Array.isArray(data) ? data : []);
  const total = Number(data?.total ?? data?.pagination?.total ?? rows.length) || 0;
  const c = data?.counts || {};
  const kinds = c.kinds || c.kind || c.byKind || {};
  const statuses = c.statuses || c.status || c.byStatus || {};
  return { rows, total, kinds, statuses };
}

function dayStartIso(d) {
  if (!d) return undefined;
  const date = new Date(`${d}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
function dayEndIso(d) {
  if (!d) return undefined;
  const date = new Date(`${d}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function MessageDrawer({ id, onClose }) {
  const api = useApi();
  const [state, setState] = useState({ id: null, message: null, related: {}, error: null });
  const [view, setView] = useState("desktop");

  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    api(`/api/admin/marketing/messages/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!cancelled) {
          setState({
            id,
            message: res?.message || res,
            related: { contact: res?.contact || null, campaign: res?.campaign || null, automation: res?.automation || null },
            error: null,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) setState({ id, message: null, related: {}, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [api, id]);

  const loading = Boolean(id) && state.id !== id;
  const m = loading ? null : state.message;
  const clicks = Array.isArray(m?.clicks) ? m.clicks : [];
  const clickCounts = clicks.reduce((acc, c) => {
    if (c?.url) acc[c.url] = (acc[c.url] || 0) + 1;
    return acc;
  }, {});
  const rel = loading ? {} : state.related || {};
  const campaignId = m?.campaignId?._id || m?.campaignId;
  const automationId = m?.automationId?._id || m?.automationId;
  const contactId = m?.contactId?._id || m?.contactId;
  const contactName = [rel.contact?.firstName, rel.contact?.lastName].filter(Boolean).join(" ");

  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={720} title={loading ? "Loading email…" : readableSubject(m?.subject) || "(no subject)"}>
      {loading && (
        <div className="mk-stack" style={{ gap: 12 }}>
          <Skeleton width="50%" height={16} />
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} width={`${60 + ((i * 9) % 35)}%`} height={13} />
          ))}
          <Skeleton height={320} radius={8} />
        </div>
      )}
      {!loading && state.error && (
        <Notice tone="danger" title="This email could not be loaded">
          {state.error}
        </Notice>
      )}
      {!loading && m && (
        <div className="mk-stack">
          <div className="mk-row">
            <StatusBadge status={m.status} />
            <KindBadge kind={m.kind} />
            {m.sandbox && (
              <span className="mk-badge mk-tone-warning" title="Sandbox mode: the email went through the full pipeline but was not handed to a mail server.">
                Simulated
              </span>
            )}
            {m.label && <span className="mk-hint">{m.label}</span>}
          </div>

          {m.status === "failed" && m.error && (
            <Notice tone="danger" title={`Delivery failed${m.attempts ? ` after ${m.attempts} attempt${m.attempts === 1 ? "" : "s"}` : ""}`}>
              <span className="mk-break">{m.error}</span>
            </Notice>
          )}
          {m.status === "skipped" && (
            <Notice tone="warning" title="Not sent">
              {SKIP_REASONS[m.skipReason] || m.skipReason || "Skipped by the sending rules."}
            </Notice>
          )}

          <dl className="mk-dl">
            <dt>To</dt>
            <dd>
              {contactId ? (
                <>
                  <Link className="mk-link" href={`/admin/marketing/contacts/${contactId}`}>
                    {m.to}
                  </Link>
                  {contactName && <span className="mk-hint"> · {contactName}</span>}
                  {rel.contact?.status && (
                    <>
                      {" "}
                      <StatusBadge status={rel.contact.status} />
                    </>
                  )}
                </>
              ) : (
                m.to
              )}
            </dd>
            <dt>From</dt>
            <dd>{m.fromName || m.fromEmail ? `${m.fromName || ""}${m.fromEmail ? ` <${m.fromEmail}>` : ""}` : "–"}</dd>
            {m.replyTo && (
              <>
                <dt>Reply-to</dt>
                <dd>{m.replyTo}</dd>
              </>
            )}
            <dt>Subject</dt>
            <dd>{readableSubject(m.subject) || "(no subject)"}</dd>
            {campaignId && (
              <>
                <dt>Campaign</dt>
                <dd>
                  <Link className="mk-link" href={`/admin/marketing/campaigns/${campaignId}`}>
                    {rel.campaign?.name || "Open campaign"}
                  </Link>
                </dd>
              </>
            )}
            {automationId && (
              <>
                <dt>Automation</dt>
                <dd>
                  <Link className="mk-link" href={`/admin/marketing/automations/${automationId}`}>
                    {rel.automation?.name || "Open automation"}
                  </Link>
                </dd>
              </>
            )}
            <dt>Created</dt>
            <dd>{formatDateTime(m.createdAt)}</dd>
            {m.scheduledFor && m.status === "queued" && (
              <>
                <dt>Scheduled for</dt>
                <dd>{formatDateTime(m.scheduledFor)}</dd>
              </>
            )}
            <dt>Sent</dt>
            <dd>{m.sentAt ? formatDateTime(m.sentAt) : "Not sent"}</dd>
            <dt>Opens</dt>
            <dd>
              {m.openCount ? (
                <>
                  {formatNumber(m.openCount)} · first {formatDateTime(m.openedAt)}
                </>
              ) : (
                "Not opened"
              )}
            </dd>
            <dt>Clicks</dt>
            <dd>
              {m.clickCount ? (
                <>
                  {formatNumber(m.clickCount)} · first {formatDateTime(m.clickedAt)}
                </>
              ) : (
                "No clicks"
              )}
            </dd>
            {m.unsubscribedAt && (
              <>
                <dt>Unsubscribed</dt>
                <dd>{formatDateTime(m.unsubscribedAt)}</dd>
              </>
            )}
            {m.bouncedAt && (
              <>
                <dt>Bounced</dt>
                <dd>{formatDateTime(m.bouncedAt)}</dd>
              </>
            )}
            <dt>Delivery</dt>
            <dd>
              {m.sandbox ? "Sandbox (simulated, not delivered)" : m.status === "sent" ? "Handed to the mail server" : "–"}
              {m.attempts > 1 ? ` · ${m.attempts} attempts` : ""}
            </dd>
            {m.providerMessageId && (
              <>
                <dt>Message ID</dt>
                <dd>
                  <code className="mk-code">{m.providerMessageId}</code>
                </dd>
              </>
            )}
          </dl>

          {Object.keys(clickCounts).length > 0 && (
            <div>
              <div className="mk-label" style={{ marginBottom: 6 }}>
                Clicked links
              </div>
              <ul className="mk-linklist">
                {Object.entries(clickCounts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([url, n]) => (
                    <li key={url}>
                      <span className="mk-break">{url}</span>
                      <span className="mk-hint mk-num">{formatNumber(n)}×</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          <div>
            <div className="mk-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <div className="mk-label">Email as sent</div>
              {m.html && (
                <div className="mk-seg" role="group" aria-label="Preview width">
                  <button type="button" className="mk-seg-btn" aria-pressed={view === "desktop"} onClick={() => setView("desktop")}>
                    <Monitor aria-hidden="true" className="mk-seg-icon" /> Desktop
                  </button>
                  <button type="button" className="mk-seg-btn" aria-pressed={view === "mobile"} onClick={() => setView("mobile")}>
                    <Smartphone aria-hidden="true" className="mk-seg-icon" /> Mobile
                  </button>
                </div>
              )}
            </div>
            {m.htmlTruncated && (
              <p className="mk-hint" style={{ marginBottom: 8 }}>
                The stored copy was cut at 300 KB, so the end of the email is missing here.
              </p>
            )}
            {m.html ? (
              <EmailPreview html={m.html} title={`Email to ${m.to}`} width={view === "mobile" ? 375 : "100%"} />
            ) : m.text ? (
              <pre className="mk-pre">{m.text}</pre>
            ) : (
              <EmptyState compact title="No copy stored" body="This email was logged without its content." />
            )}
            <p className="mk-hint" style={{ marginTop: 8 }}>
              Shown with scripts and links disabled, without the tracking pixel: viewing it here never counts as an open or a click.
            </p>
          </div>
        </div>
      )}
    </Drawer>
  );
}

function EmailLog() {
  const api = useApi();
  const pathname = usePathname();
  const sp = useSearchParams();

  const filters = useMemo(
    () => ({
      kind: sp.get("kind") || "",
      status: sp.get("status") || "",
      q: sp.get("q") || "",
      from: sp.get("from") || "",
      to: sp.get("to") || "",
      campaignId: sp.get("campaignId") || "",
      page: Math.max(1, parseInt(sp.get("page") || "1", 10) || 1),
    }),
    [sp]
  );
  const openId = sp.get("id") || "";

  // Filters live in the URL (shareable, survive reloads). The native history API keeps it a pure
  // client-side update (Next syncs useSearchParams) instead of a server round trip per keystroke, and
  // building from window.location (not a render-time snapshot) means quick successive changes merge.
  const setParams = useCallback(
    (patch, { keepPage = false } = {}) => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === "" || (k === "page" && Number(v) === 1)) next.delete(k);
        else next.set(k, String(v));
      }
      if (!keepPage && !("page" in patch)) next.delete("page");
      const qs = next.toString();
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname]
  );
  const clearFilters = useCallback(() => window.history.replaceState(null, "", pathname), [pathname]);

  const [result, setResult] = useState({ key: null, rows: [], total: 0, kinds: {}, statuses: {}, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const queryKey = JSON.stringify({ ...filters, reloadKey });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    api("/api/admin/marketing/messages", {
      signal: controller.signal,
      query: {
        kind: filters.kind,
        status: filters.status,
        q: filters.q,
        campaignId: filters.campaignId,
        from: dayStartIso(filters.from),
        until: dayEndIso(filters.to),
        page: filters.page,
        pageSize: PAGE_SIZE,
        counts: 1,
      },
    })
      .then((data) => {
        if (!cancelled) setResult({ key: queryKey, ...normalizeList(data), error: null });
      })
      .catch((err) => {
        if (!cancelled && err?.name !== "AbortError") setResult((r) => ({ ...r, key: queryKey, error: err.message }));
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [api, filters, queryKey]);

  // New rows arrive as the background tick sends: refresh quietly when it did some work.
  useEffect(() => {
    const onTick = (e) => {
      if (e.detail?.didWork) setReloadKey((k) => k + 1);
    };
    window.addEventListener("mk:tick", onTick);
    return () => window.removeEventListener("mk:tick", onTick);
  }, []);

  const loading = result.key !== queryKey;
  const firstLoad = loading && result.key === null;

  const kindCounts = result.kinds || {};
  const allCount = Object.values(kindCounts).reduce((s, n) => s + (Number(n) || 0), 0);
  const tabs = [
    { id: "", label: "All", count: Object.keys(kindCounts).length ? kindCounts.all ?? allCount : undefined },
    ...KIND_ORDER.map((k) => ({ id: k, label: KIND_META[k].label, count: Object.keys(kindCounts).length ? kindCounts[k] || 0 : undefined })),
  ];
  const hasFilters = Boolean(filters.status || filters.q || filters.from || filters.to || filters.campaignId);
  const dateError = filters.from && filters.to && filters.from > filters.to ? "The start date is after the end date." : null;

  const columns = [
    {
      key: "to",
      label: "Recipient",
      render: (m) => (
        <span className="mk-cell-stack">
          <button type="button" className="mk-log-to mk-break" onClick={() => setParams({ id: m._id }, { keepPage: true })}>
            {m.to}
          </button>
          {m.contactId?.firstName || m.contactName ? (
            <span className="mk-hint">{m.contactName || [m.contactId?.firstName, m.contactId?.lastName].filter(Boolean).join(" ")}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: "subject",
      label: "Subject",
      render: (m) => (
        <span className="mk-cell-stack">
          <span className="mk-clamp">{readableSubject(m.subject) || "(no subject)"}</span>
          {(m.label || m.campaignId?.name || m.automationId?.name) && (
            <span className="mk-hint mk-truncate">{m.label || m.campaignId?.name || m.automationId?.name}</span>
          )}
        </span>
      ),
    },
    { key: "kind", label: "Type", render: (m) => <KindBadge kind={m.kind} /> },
    {
      key: "status",
      label: "Status",
      render: (m) => (
        <span className="mk-row" style={{ gap: 6, flexWrap: "nowrap" }}>
          <StatusBadge status={m.status} />
          {m.sandbox && (
            <span className="mk-hint" title="Simulated in sandbox mode, not delivered">
              (simulated)
            </span>
          )}
        </span>
      ),
    },
    {
      key: "engagement",
      label: "Opens / clicks",
      align: "right",
      hideOnMobile: false,
      render: (m) =>
        m.kind === "test" || m.status !== "sent" ? null : (
          <span className="mk-num">
            {formatNumber(m.openCount || 0)} / {formatNumber(m.clickCount || 0)}
          </span>
        ),
    },
    {
      key: "date",
      label: "Date",
      align: "right",
      render: (m) => <RelativeTime date={m.sentAt || m.scheduledFor || m.createdAt} />,
    },
  ];

  return (
    <div className="mk-page">
      <PageHeader breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Email log" }]} title="Email Log" />

      <div className="mk-log-list">
        <ListViews
          ariaLabel="Email type"
          views={tabs}
          value={filters.kind}
          onChange={(id) => setParams({ kind: id })}
          search={<SearchInput value={filters.q} onChange={(v) => setParams({ q: v })} placeholder="" ariaLabel="Search recipient or subject" buttonLabel="Search Emails" />}
        />
        {filters.campaignId && (
          <Notice tone="info" action={<Button size="sm" onClick={() => setParams({ campaignId: "" })}>Show all campaigns</Button>}>
            Showing the emails of one campaign.
          </Notice>
        )}
        {dateError && (
          <Notice tone="danger">{dateError}</Notice>
        )}
        {result.error && (
          <Notice tone="danger" title="The email log could not be loaded." action={<Button size="sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>}>
            {result.error}
          </Notice>
        )}
        <DataTable
          columns={columns}
          rows={result.error ? [] : result.rows}
          rowKey="_id"
          loading={loading}
          skeletonRows={firstLoad ? 8 : Math.min(PAGE_SIZE, Math.max(3, result.rows.length))}
          page={filters.page}
          pageSize={PAGE_SIZE}
          total={result.total}
          onPageChange={(p) => setParams({ page: p }, { keepPage: true })}
          rowActions={(m) => [{ key: "view", label: "View", onClick: () => setParams({ id: m._id }, { keepPage: true }) }]}
          toolbar={
            <div className="mk-filters">
              <Select className="mk-select mk-select--auto" value={filters.status} onChange={(e) => setParams({ status: e.target.value })} aria-label="Status">
                {STATUS_OPTIONS.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                    {v && result.statuses?.[v] !== undefined ? ` (${formatNumber(result.statuses[v])})` : ""}
                  </option>
                ))}
              </Select>
              <span className="mk-daterange" role="group" aria-label="Date range">
                <DatePicker
                  className="mk-input"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={(e) => setParams({ from: e.target.value })}
                  aria-label="From date"
                  aria-invalid={dateError ? true : undefined}
                />
                <span className="mk-muted" aria-hidden="true">
                  to
                </span>
                <DatePicker
                  className="mk-input"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={(e) => setParams({ to: e.target.value })}
                  aria-label="To date"
                  aria-invalid={dateError ? true : undefined}
                />
              </span>
              {(hasFilters || filters.kind) && (
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  Clear filters
                </Button>
              )}
            </div>
          }
          caption="Emails sent by the site"
          empty={
            result.error ? (
              <span />
            ) : hasFilters || filters.kind ? (
              <EmptyState compact title="No emails found." action={<Button size="sm" onClick={clearFilters}>Clear filters</Button>} />
            ) : (
              <EmptyState
                compact
                title="No emails yet."
                body="Campaign and automation emails, store emails (order confirmations, password resets) and tests show up here."
                action={<Button size="sm" href="/admin/marketing/settings#test">Send a test email</Button>}
              />
            )
          }
        />
      </div>

      <MessageDrawer id={openId} onClose={() => setParams({ id: "" }, { keepPage: true })} />
    </div>
  );
}

export default function EmailLogPage() {
  return (
    <Suspense fallback={null}>
      <EmailLog />
    </Suspense>
  );
}
