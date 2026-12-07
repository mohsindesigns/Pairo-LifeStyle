"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { can } from "@/lib/rbac";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Notice,
  PageHeader,
  RelativeTime,
  Skeleton,
  StatusBadge,
  formatNumber,
  formatPercent,
  toast,
  useApi,
  readableSubject,
} from "@/components/admin/marketing/ui";
import { AreaTrend, BarList, SegmentedBar, formatDayLong, formatDayShort } from "@/components/admin/marketing/ui/charts";
import { TRIGGERS } from "@/components/admin/marketing/automations/flow-model";

const STATUS_COLORS = {
  subscribed: "#00a32a",
  not_subscribed: "#72aee6",
  unsubscribed: "#a7aaad",
  bounced: "#d63638",
  complained: "#8a2424",
};
const STATUS_LABELS = {
  subscribed: "Subscribed",
  not_subscribed: "Not subscribed",
  unsubscribed: "Unsubscribed",
  bounced: "Bounced",
  complained: "Complained",
};

function pointsDelta(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  return { value: (current - previous) * 100, format: "points", label: "vs prior 30 days" };
}

function toWeekly(series) {
  const out = [];
  for (let i = series.length; i > 0; i -= 7) {
    const chunk = series.slice(Math.max(0, i - 7), i);
    out.unshift({
      date: chunk[0].date,
      end: chunk[chunk.length - 1].date,
      value: chunk.reduce((s, d) => s + d.value, 0),
      subscribed: chunk.reduce((s, d) => s + (d.subscribed || 0), 0),
    });
  }
  return out;
}

function GrowthCard({ data, loading }) {
  const [mode, setMode] = useState("daily");
  const series = useMemo(() => (data?.series || []).map((d) => ({ date: d.date, value: d.count, subscribed: d.subscribed })), [data]);
  const shown = mode === "weekly" ? toWeekly(series) : series;
  const total = data?.total || 0;
  const peak = shown.reduce((m, d) => (d.value > m.value ? d : m), { value: -1 });
  return (
    <Card
      title="Audience growth"
      bodyClassName="mk-card-body--fill"
      actions={
        <div className="mk-seg" role="group" aria-label="Group by">
          {["daily", "weekly"].map((m) => (
            <button key={m} type="button" className="mk-seg-btn" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "daily" ? "Daily" : "Weekly"}
            </button>
          ))}
        </div>
      }
    >
      {loading ? (
        <>
          <Skeleton width="40%" height={14} />
          <Skeleton height={220} radius={8} style={{ marginTop: 14 }} />
        </>
      ) : (
        <>
          <p className="mk-muted mk-card-sub">
            New contacts per {mode === "weekly" ? "week" : "day"}, last 90 days:{" "}
            <strong className="mk-strong">{formatNumber(total)}</strong> added
            {peak.value > 0 && (
              <>
                {" "}
                · busiest {mode === "weekly" ? "week" : "day"}{" "}
                {mode === "weekly" ? `of ${formatDayShort(peak.date)}` : formatDayShort(peak.date)} ({formatNumber(peak.value)})
              </>
            )}
          </p>
          {total === 0 ? (
            <EmptyState
              compact
              title="No new contacts in the last 90 days"
              body="New sign-ups, buyers and form leads appear here as they are captured."
            />
          ) : (
            <AreaTrend
              data={shown}
              fill
              valueLabel={mode === "weekly" ? "new contacts that week" : "new contacts"}
              ariaLabel={`New contacts per ${mode === "weekly" ? "week" : "day"} over the last 90 days, ${total} in total`}
              periodLabel={mode === "weekly" ? (p) => `${formatDayShort(p.date)} – ${formatDayShort(p.end)}` : (p) => formatDayLong(p.date)}
              renderExtra={(p) => `${formatNumber(p.subscribed)} subscribed`}
            />
          )}
        </>
      )}
    </Card>
  );
}

function ChecklistCard({ items, loading, onSync, canSync }) {
  const done = (items || []).filter((i) => i.done).length;
  const total = (items || []).length;
  const complete = total > 0 && done === total;
  return (
    <Card title="Setup checklist" actions={!loading && total > 0 ? <span className="mk-hint">{done} of {total} done</span> : null}>
      {loading ? (
        <div className="mk-stack" style={{ gap: 12 }}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={18} width={`${70 + ((i * 13) % 25)}%`} />
          ))}
        </div>
      ) : (
        <>
          {complete && <p className="mk-check-done">All set: email marketing is fully configured.</p>}
          <ul className="mk-checklist">
            {(items || []).map((item) => (
              <li key={item.id} className={item.done ? "mk-checklist-item is-done" : "mk-checklist-item"}>
                <span className={item.done ? "mk-checklist-mark is-done" : "mk-checklist-mark"} aria-hidden="true">
                  {item.done ? "✓" : "–"}
                </span>
                <div className="mk-checklist-text">
                  <div className="mk-checklist-label">
                    {item.label}
                    <span className="mk-sr-only">{item.done ? " (done)" : " (to do)"}</span>
                  </div>
                  {!item.done && <div className="mk-checklist-desc">{item.description}</div>}
                </div>
                {!item.done &&
                  (item.action === "sync" && canSync ? (
                    <button type="button" className="mk-btn mk-btn--sm" onClick={onSync}>
                      {item.cta}
                    </button>
                  ) : (
                    <Link href={item.href} className="mk-btn mk-btn--sm">
                      {item.cta}
                    </Link>
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function triggerLabel(type) {
  return TRIGGERS?.[type]?.short || TRIGGERS?.[type]?.label || (type ? String(type).replace(/[._]/g, " ") : "No trigger");
}

export default function MarketingOverviewPage() {
  const api = useApi();
  const { data: session } = useSession();
  const user = session?.user;
  const canCreate = can(user, "marketing.create");
  const canEdit = can(user, "marketing.edit");

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(
    async ({ silent } = {}) => {
      if (!silent) setLoading(true);
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const res = await api("/api/admin/marketing/overview", { query: { tz } });
        setData(res);
        setError(null);
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    let cancelled = false;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api("/api/admin/marketing/overview", { query: { tz } })
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  // Refresh quietly when the background tick actually delivered something.
  useEffect(() => {
    const onTick = (e) => {
      if (e.detail?.didWork) load({ silent: true });
    };
    window.addEventListener("mk:tick", onTick);
    return () => window.removeEventListener("mk:tick", onTick);
  }, [load]);

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await api("/api/admin/marketing/contacts/sync", { method: "POST", body: {} });
      const counts = res?.counts || res?.result?.counts || res || {};
      const created = Number(counts.created ?? res?.created) || 0;
      const updated = Number(counts.updated ?? res?.updated) || 0;
      toast.success(
        created || updated
          ? `Contacts synced: ${formatNumber(created)} new, ${formatNumber(updated)} updated.`
          : "Contacts synced. Everything was already up to date."
      );
      setSyncOpen(false);
      load({ silent: true });
    } catch (err) {
      toast.error(err.message || "Sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const k = data?.kpis || {};
  const categories = useMemo(() => {
    const rows = (data?.categories || []).map((c, i) => ({ ...c, order: i }));
    rows.sort((a, b) => b.count - a.count || a.order - b.order);
    return rows.map((c) => ({
      key: c.type,
      label: c.label,
      value: c.count,
      part: c.subscribed,
      href: `/admin/marketing/contacts?category=${encodeURIComponent(c.type)}`,
    }));
  }, [data]);

  const statusParts = (data?.statuses || []).map((s) => ({
    key: s.status,
    label: STATUS_LABELS[s.status] || s.status,
    value: s.count,
    color: STATUS_COLORS[s.status] || "#8c8f94",
    href: `/admin/marketing/contacts?status=${encodeURIComponent(s.status)}`,
  }));

  const sandboxOnly = k.emailsSent30 > 0 && k.sandboxSent30 === k.emailsSent30;

  const campaignColumns = [
    {
      key: "name",
      label: "Campaign",
      render: (c) => (
        <span className="mk-cell-stack">
          <Link href={`/admin/marketing/campaigns/${c._id}`} className="mk-link mk-strong" onClick={(e) => e.stopPropagation()}>
            {c.name}
          </Link>
          {c.subject && <span className="mk-hint mk-truncate">{readableSubject(c.subject)}</span>}
        </span>
      ),
    },
    { key: "status", label: "Status", render: (c) => <StatusBadge status={c.status} /> },
    {
      key: "when",
      label: "Sent",
      render: (c) =>
        c.sentAt ? (
          <RelativeTime date={c.sentAt} />
        ) : c.status === "scheduled" && c.scheduledAt ? (
          <span>
            Scheduled <RelativeTime date={c.scheduledAt} />
          </span>
        ) : c.startedAt ? (
          <RelativeTime date={c.startedAt} />
        ) : null,
    },
    { key: "recipients", label: "Recipients", align: "right", render: (c) => <span className="mk-num">{formatNumber(c.recipients)}</span> },
    { key: "open", label: "Open rate", align: "right", render: (c) => <span className="mk-num">{c.sent ? formatPercent(c.openRate) : "–"}</span> },
    { key: "click", label: "Click rate", align: "right", render: (c) => <span className="mk-num">{c.sent ? formatPercent(c.clickRate) : "–"}</span> },
  ];

  const deltaText = (d) => {
    if (!d || d.value === null || d.value === undefined || !Number.isFinite(Number(d.value))) return null;
    const v = Number(d.value);
    const abs = Math.abs(v);
    const txt = d.format === "points" ? `${abs.toFixed(1)} pts` : `${abs >= 100 ? Math.round(abs) : abs.toFixed(1).replace(/\.0$/, "")}%`;
    const good = d.invert ? v < 0 : v > 0;
    return (
      <span className={v === 0 ? "mk-muted" : good ? "mk-glance-up" : "mk-glance-down"}>
        {" "}
        ({v > 0 ? "+" : v < 0 ? "−" : ""}
        {txt} vs prior 30 days)
      </span>
    );
  };

  const glanceRows = [
    {
      key: "contacts",
      href: "/admin/marketing/contacts",
      text: `${formatNumber(k.totalContacts)} contacts`,
      extra: k.totalContacts ? ` in ${formatNumber(data?.categories?.filter((c) => c.count > 0).length || 0)} categories` : null,
    },
    {
      key: "subscribed",
      href: "/admin/marketing/contacts?status=subscribed",
      text: `${formatNumber(k.subscribed)} subscribed`,
      extra: k.totalContacts ? ` (${formatPercent(k.subscribedRate)} of contacts)` : null,
    },
    {
      key: "new",
      text: `${formatNumber(k.newContacts30)} new contacts`,
      extra: " in the last 30 days",
      delta: k.newContactsDelta === null || k.newContactsDelta === undefined ? null : { value: k.newContactsDelta },
    },
    {
      key: "sent",
      href: "/admin/marketing/messages",
      text: `${formatNumber(k.emailsSent30)} emails sent`,
      extra: sandboxOnly ? " in 30 days, all simulated (sandbox)" : k.transactional30 ? ` in 30 days, + ${formatNumber(k.transactional30)} transactional` : " in 30 days",
      delta: k.emailsSentDelta === null || k.emailsSentDelta === undefined || !k.emailsSentPrev30 ? null : { value: k.emailsSentDelta },
    },
    ...(k.emailsSent30
      ? [
          { key: "open", text: `${formatPercent(k.openRate)} open rate`, extra: ` (${formatNumber(k.opened30)} opened)`, delta: pointsDelta(k.openRate, k.openRatePrev) },
          { key: "click", text: `${formatPercent(k.clickRate)} click rate`, extra: ` (${formatNumber(k.clicked30)} clicked)`, delta: pointsDelta(k.clickRate, k.clickRatePrev) },
          {
            key: "unsub",
            text: `${formatPercent(k.unsubscribeRate, 2)} unsubscribe rate`,
            extra: ` (${formatNumber(k.unsubscribed30)} unsubscribed)`,
            delta: { ...(pointsDelta(k.unsubscribeRate, k.unsubscribeRatePrev) || {}), invert: true },
          },
        ]
      : []),
  ];

  return (
    <div className="mk-page">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Overview" }]}
        title="Email Marketing"
        actions={
          <>
            {canCreate && <Button href="/admin/marketing/campaigns/new">Add New Campaign</Button>}
            {canCreate && <Button href="/admin/marketing/contacts/import">Import contacts</Button>}
            {canEdit && <Button onClick={() => setSyncOpen(true)}>Sync contacts</Button>}
          </>
        }
      />

      {error && !data && (
        <Notice tone="danger" title="The overview could not be loaded." action={<Button size="sm" onClick={() => load()}>Try again</Button>}>
          {error}
        </Notice>
      )}

      {!error || data ? (
        <>
          <div className="mk-grid mk-grid--2">
            <Card title="At a Glance">
              {loading ? (
                <div className="mk-stack" style={{ gap: 10 }}>
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} height={14} width={`${50 + ((i * 13) % 35)}%`} />
                  ))}
                </div>
              ) : (
                <>
                  <ul className="mk-glance">
                    {glanceRows.map((r) => (
                      <li key={r.key}>
                        {r.href ? <Link href={r.href}>{r.text}</Link> : <span className="mk-strong">{r.text}</span>}
                        {r.extra}
                        {deltaText(r.delta)}
                      </li>
                    ))}
                  </ul>
                  {data && (
                    <p className="mk-glance-foot">
                      Delivery: <strong>{data.deliveryMode === "live" ? "Live" : "Sandbox"}</strong> · Queue:{" "}
                      <strong className="mk-num">{formatNumber(data.queue?.pending || 0)}</strong> waiting · Last processed{" "}
                      {data.queue?.lastTickAt ? <RelativeTime date={data.queue.lastTickAt} /> : "not yet"}
                    </p>
                  )}
                </>
              )}
            </Card>
            <ChecklistCard items={data?.checklist} loading={loading} onSync={() => setSyncOpen(true)} canSync={canEdit} />
          </div>

          <div className="mk-grid">
            <GrowthCard data={data?.growth} loading={loading} />
          </div>

          <div className="mk-grid mk-grid--2">
            <Card
              title="Contacts by category"
              actions={
                <Link href="/admin/marketing/contacts" className="mk-link mk-small-link">
                  All contacts
                </Link>
              }
            >
              {loading ? (
                <div className="mk-stack" style={{ gap: 14 }}>
                  {Array.from({ length: 8 }, (_, i) => (
                    <div key={i}>
                      <Skeleton width={`${30 + ((i * 11) % 30)}%`} height={12} />
                      <Skeleton width={`${90 - i * 9}%`} height={10} style={{ marginTop: 6 }} />
                    </div>
                  ))}
                </div>
              ) : k.totalContacts ? (
                <>
                  <p className="mk-muted mk-card-sub">A contact can be in more than one category.</p>
                  <BarList rows={categories} partLabel="Subscribed" restLabel="Not subscribed" valueLabel="contacts" />
                  {data?.uncategorised > 0 && (
                    <p className="mk-hint" style={{ marginTop: 12 }}>
                      {data.uncategorised === 1
                        ? "1 contact has no category."
                        : `${formatNumber(data.uncategorised)} contacts have no category.`}
                    </p>
                  )}
                </>
              ) : (
                <EmptyState
                  title="No contacts yet"
                  body="Sync pulls in your existing customers, buyers and every form lead, each labelled with where it came from."
                  action={
                    canEdit ? (
                      <Button variant="primary" onClick={() => setSyncOpen(true)}>
                        Sync contacts
                      </Button>
                    ) : null
                  }
                />
              )}
            </Card>

            <div className="mk-stack mk-dash-col">
            <Card title="Contacts by status">
              {loading ? (
                <div className="mk-stack" style={{ gap: 12 }}>
                  <Skeleton height={12} radius={999} />
                  {Array.from({ length: 5 }, (_, i) => (
                    <Skeleton key={i} height={16} width={`${80 - i * 6}%`} />
                  ))}
                </div>
              ) : k.totalContacts ? (
                <>
                  <SegmentedBar parts={statusParts} total={k.totalContacts} />
                  <p className="mk-hint" style={{ marginTop: 10 }}>
                    Unsubscribed, bounced and complained addresses are never emailed.
                  </p>
                </>
              ) : (
                <EmptyState compact title="Nothing to break down yet" body="Statuses appear once you have contacts." />
              )}
            </Card>
            <Card
              title="Active automations"
              actions={
                <Link href="/admin/marketing/automations" className="mk-link mk-small-link">
                  All automations
                </Link>
              }
            >
              {loading ? (
                <div className="mk-stack" style={{ gap: 14 }}>
                  {Array.from({ length: 3 }, (_, i) => (
                    <div key={i}>
                      <Skeleton width="60%" height={13} />
                      <Skeleton width="40%" height={11} style={{ marginTop: 6 }} />
                    </div>
                  ))}
                </div>
              ) : data?.automations?.list?.length ? (
                <ul className="mk-autolist">
                  {data.automations.list.map((a) => (
                    <li key={a._id} className="mk-autolist-item">
                      <div className="mk-autolist-main">
                        <Link href={`/admin/marketing/automations/${a._id}`} className="mk-link mk-strong">
                          {a.name}
                        </Link>
                        <div className="mk-hint">
                          {triggerLabel(a.triggerType)} · {formatNumber(a.active)} in flow · {formatNumber(a.emailsSent)} emails sent
                        </div>
                      </div>
                      <StatusBadge status="active" />
                    </li>
                  ))}
                  {data.automations.active > data.automations.list.length && (
                    <li className="mk-hint">+ {formatNumber(data.automations.active - data.automations.list.length)} more active</li>
                  )}
                </ul>
              ) : (
                <EmptyState
                  compact
                  title="No automations running"
                  body="Welcome series, post-purchase and abandoned-checkout flows send on their own once switched on."
                  action={
                    <Button href="/admin/marketing/automations" size="sm">
                      Browse recipes
                    </Button>
                  }
                />
              )}
            </Card>
            </div>
          </div>

          <div className="mk-grid">
            <Card
              title="Recent campaigns"
              padded={false}
              actions={
                <Link href="/admin/marketing/campaigns" className="mk-link mk-small-link">
                  All campaigns
                </Link>
              }
            >
              <DataTable
                columns={campaignColumns}
                rows={data?.campaigns?.recent || []}
                loading={loading}
                skeletonRows={4}
                rowKey="_id"
                empty={
                  <EmptyState
                    title="No campaigns yet"
                    body="Design an email with the drag-and-drop builder and send it to a category, list or segment."
                    action={
                      canCreate ? (
                        <Button variant="primary" href="/admin/marketing/campaigns/new">
                          Add New Campaign
                        </Button>
                      ) : null
                    }
                  />
                }
              />
            </Card>

          </div>
        </>
      ) : null}

      <ConfirmDialog
        open={syncOpen}
        title="Sync contacts from the store?"
        body={
          <>
            <p style={{ margin: 0 }}>
              This pulls every customer account, buyer and form lead (contact page, custom jacket and gifting enquiries, affiliate,
              product questions, abandoned checkouts) into Contacts, each labelled with its category.
            </p>
            <p style={{ margin: "8px 0 0" }}>
              Existing contacts are updated, never duplicated, and nobody is subscribed unless they opted in. It can take a minute on a
              large store.
            </p>
          </>
        }
        confirmLabel={syncing ? "Syncing…" : "Sync contacts"}
        busy={syncing}
        onConfirm={runSync}
        onCancel={() => setSyncOpen(false)}
      />
    </div>
  );
}
