"use client";

// /admin/marketing/campaigns: status tabs with counts, search, the campaign table and row actions.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button, ConfirmDialog, DataTable, EmptyState, ListViews, Notice, PageHeader, SearchInput, StatusBadge,
  formatNumber, readableSubject, toast, useApi,
} from "@/components/admin/marketing/ui";
import { formatWhen, pct } from "./utils";
import "./campaigns.css";

const TAB_DEFS = [
  { id: "all", label: "All" },
  { id: "draft", label: "Drafts" },
  { id: "scheduled", label: "Scheduled" },
  { id: "sending", label: "Sending" },
  { id: "sent", label: "Sent" },
  { id: "cancelled", label: "Cancelled", optional: true },
  { id: "failed", label: "Failed", optional: true },
];
const PAGE_SIZE = 20;

function hrefFor(c) {
  return c.editable ? `/admin/marketing/campaigns/${c._id}/edit` : `/admin/marketing/campaigns/${c._id}`;
}

export default function CampaignList() {
  const api = useApi();
  const router = useRouter();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") || "all");
  const [q, setQ] = useState(params.get("q") || "");
  const [page, setPage] = useState(Math.max(1, Number(params.get("page")) || 1));
  const [data, setData] = useState(null);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind, campaign }
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  // "loading" is derived: the rows on screen belong to another tab / search / page than the one asked for.
  const queryKey = `${status}|${q}|${page}`;
  const loading = loadedKey !== queryKey;
  const load = useCallback(({ quiet } = {}) => {
    const my = ++reqId.current;
    const key = `${status}|${q}|${page}`;
    return api("/api/admin/marketing/campaigns", { query: { status, q, page, pageSize: PAGE_SIZE } })
      .then((res) => {
        if (my !== reqId.current) return;
        setData(res);
        setError(null);
      })
      .catch((err) => { if (my === reqId.current && !quiet) setError(err.message); })
      .finally(() => { if (my === reqId.current) setLoadedKey(key); });
  }, [api, status, q, page]);

  useEffect(() => { load(); }, [load]);

  // Keep the URL in sync so Back returns to the same tab / search / page.
  useEffect(() => {
    const sp = new URLSearchParams();
    if (status !== "all") sp.set("status", status);
    if (q) sp.set("q", q);
    if (page > 1) sp.set("page", String(page));
    const next = `${window.location.pathname}${sp.toString() ? `?${sp}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, "", next);
  }, [status, q, page]);

  // While anything is sending, refresh quietly (and after each marketing tick).
  const anySending = (data?.campaigns || []).some((c) => c.status === "sending");
  useEffect(() => {
    if (!anySending) return undefined;
    const t = setInterval(() => load({ quiet: true }), 8000);
    return () => clearInterval(t);
  }, [anySending, load]);
  useEffect(() => {
    const onTick = () => load({ quiet: true });
    window.addEventListener("mk:tick", onTick);
    return () => window.removeEventListener("mk:tick", onTick);
  }, [load]);

  const counts = data?.counts || {};
  const tabs = TAB_DEFS.filter((t) => !t.optional || counts[t.id] > 0 || status === t.id).map((t) => ({ id: t.id, label: t.label, count: data ? counts[t.id] || 0 : undefined }));

  const duplicate = useCallback(async (c) => {
    try {
      const res = await api(`/api/admin/marketing/campaigns/${c._id}/duplicate`, { method: "POST" });
      toast.success("Duplicated as a new draft");
      router.push(`/admin/marketing/campaigns/${res.campaign._id}/edit`);
    } catch (err) {
      toast.error(err.message);
    }
  }, [api, router]);

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, campaign: c } = confirm;
    setBusy(true);
    try {
      if (kind === "delete") {
        await api(`/api/admin/marketing/campaigns/${c._id}`, { method: "DELETE" });
        toast.success("Draft deleted");
      } else if (kind === "stop") {
        const res = await api(`/api/admin/marketing/campaigns/${c._id}/cancel`, { method: "POST" });
        toast.success(res.action === "unscheduled" ? "Schedule cancelled" : `Sending stopped · ${formatNumber(res.skipped || 0)} remaining emails skipped`);
      } else if (kind === "unschedule") {
        await api(`/api/admin/marketing/campaigns/${c._id}/schedule`, { method: "DELETE" });
        toast.success("Schedule cancelled · moved back to drafts");
      }
      setConfirm(null);
      load({ quiet: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo(() => [
    {
      key: "name",
      label: "Campaign",
      render: (c) => (
        <div className="mkc-cell-name">
          <Link href={hrefFor(c)} className="mkc-name mkc-ellipsis" onClick={(e) => e.stopPropagation()}>{c.name}</Link>
          <span className="mkc-subject mkc-ellipsis" title={c.subject || undefined}>{readableSubject(c.subject) || <em>No subject yet</em>}</span>
        </div>
      ),
    },
    {
      key: "status",
      label: "Status",
      width: 170,
      render: (c) => (
        <div className="mkc-status-cell">
          <StatusBadge status={c.status} />
          {c.status === "scheduled" && <span className="mkc-when">{formatWhen(c.scheduledAt)}</span>}
          {c.status === "sending" && c.metrics?.recipients > 0 && (
            <div className="mkc-mini-progress" title={`${formatNumber(c.metrics.recipients - (c.metrics.pending || 0))} of ${formatNumber(c.metrics.recipients)} processed`}>
              <div className="mk-progress" role="progressbar" aria-label="Sending progress" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round(((c.metrics.recipients - (c.metrics.pending || 0)) / c.metrics.recipients) * 100)}>
                <span style={{ width: `${((c.metrics.recipients - (c.metrics.pending || 0)) / c.metrics.recipients) * 100}%` }} />
              </div>
            </div>
          )}
          {c.status === "failed" && c.error && <span className="mkc-when mkc-ellipsis" title={c.error} style={{ maxWidth: 220 }}>{c.error}</span>}
        </div>
      ),
    },
    {
      key: "audience",
      label: "Audience",
      align: "right",
      width: 110,
      render: (c) => {
        const n = c.metrics?.recipients;
        if (n === null || n === undefined) return null;
        return <span className="mkc-num" title={c.metrics?.estimated ? "Current audience size (changes until it is sent)" : "Recipients"}>{c.metrics?.estimated ? "≈ " : ""}{formatNumber(n)}</span>;
      },
    },
    {
      key: "sentAt",
      label: "Sent",
      width: 170,
      hideOnMobile: false,
      render: (c) => (c.sentAt || c.startedAt ? <span className="mkc-small">{formatWhen(c.sentAt || c.startedAt)}</span> : null),
    },
    {
      key: "openRate",
      label: "Open rate",
      align: "right",
      width: 100,
      render: (c) => (c.metrics?.delivered > 0 ? (
        <div className="mkc-rate"><div className="mkc-rate-value">{pct(c.metrics.openRate)}</div><span className="mkc-rate-sub">{formatNumber(c.metrics.uniqueOpens)} opens</span></div>
      ) : null),
    },
    {
      key: "clickRate",
      label: "Click rate",
      align: "right",
      width: 100,
      render: (c) => (c.metrics?.delivered > 0 ? (
        <div className="mkc-rate"><div className="mkc-rate-value">{pct(c.metrics.clickRate)}</div><span className="mkc-rate-sub">{formatNumber(c.metrics.uniqueClicks)} clicks</span></div>
      ) : null),
    },
  ], []);

  const rowActions = (c) => {
    const editable = Boolean(c.editable);
    return [
      editable ? { key: "edit", label: "Edit", href: `/admin/marketing/campaigns/${c._id}/edit` } : { key: "report", label: "View report", href: `/admin/marketing/campaigns/${c._id}` },
      { key: "dup", label: "Duplicate", onClick: () => duplicate(c) },
      c.status === "scheduled" ? { key: "unschedule", label: "Cancel schedule", onClick: () => setConfirm({ kind: "unschedule", campaign: c }) } : null,
      c.status === "sending" ? { key: "stop", label: "Stop sending", tone: "danger", onClick: () => setConfirm({ kind: "stop", campaign: c }) } : null,
      c.status === "draft" || (c.status === "failed" && editable) ? { key: "delete", label: "Delete permanently", tone: "danger", onClick: () => setConfirm({ kind: "delete", campaign: c }) } : null,
    ];
  };
  const confirmCopy = confirm && {
    delete: { title: `Delete “${confirm.campaign.name}”?`, body: "The draft and its content are removed for good. This cannot be undone.", label: "Delete draft", tone: "danger" },
    stop: {
      title: `Stop sending “${confirm.campaign.name}”?`,
      body: `Emails already sent stay sent. The ${formatNumber(confirm.campaign.metrics?.pending || 0)} still waiting in the queue are skipped and the campaign is marked cancelled. This cannot be resumed.`,
      label: "Stop sending", cancel: "Keep sending", tone: "danger",
    },
    unschedule: { title: "Cancel the schedule?", body: `“${confirm.campaign.name}” will not go out on ${formatWhen(confirm.campaign.scheduledAt)}. It moves back to drafts so you can edit or reschedule it.`, label: "Cancel schedule", cancel: "Keep schedule", tone: "primary" },
  }[confirm.kind];

  return (
    <div className="mk-page">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns" }]}
        title="Campaigns"
        actions={<Button href="/admin/marketing/campaigns/new">Add New Campaign</Button>}
      />

      {error && !data && (
        <Notice tone="danger" title="Campaigns could not be loaded." action={<Button size="sm" onClick={() => load()}>Try again</Button>}>{error}</Notice>
      )}

      <div className="mkc-list">
          <ListViews
            ariaLabel="Campaign status"
            views={tabs}
            value={status}
            onChange={(id) => { setStatus(id); setPage(1); }}
            search={<SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="" ariaLabel="Search campaigns" buttonLabel="Search Campaigns" />}
          />
          <DataTable
            caption="Campaigns"
            columns={columns}
            rows={data?.campaigns || []}
            rowKey="_id"
            loading={loading && !data}
            page={page}
            pageSize={PAGE_SIZE}
            total={data?.total || 0}
            onPageChange={setPage}
            rowActions={rowActions}
            empty={
              <EmptyState
                compact
                title="No campaigns found."
                body={q ? `Nothing matches “${q}”${status !== "all" ? " in this view" : ""}.` : status === "scheduled" ? "Schedule a campaign from its Review step and it shows up here." : undefined}
                action={q ? <Button size="sm" onClick={() => setQ("")}>Clear search</Button> : status === "all" ? <Button size="sm" variant="primary" href="/admin/marketing/campaigns/new">Add New Campaign</Button> : null}
              />
            }
          />
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirmCopy?.title}
        body={confirmCopy?.body}
        confirmLabel={confirmCopy?.label}
        cancelLabel={confirmCopy?.cancel || "Cancel"}
        tone={confirmCopy?.tone}
        busy={busy}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
