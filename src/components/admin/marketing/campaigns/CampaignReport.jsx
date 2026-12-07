"use client";

// /admin/marketing/campaigns/[id]: the campaign report. KPIs, live sending progress (polls), the
// opens/clicks timeline, link performance, top domains, recipients (filters + CSV) and a preview.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban, CircleSlash, Copy, Download, Eye, Globe2, Link2, MailCheck, MailX, MousePointerClick, Pencil, Percent, Square, Users,
} from "lucide-react";
import {
  Button, Card, ConfirmDialog, DataTable, EmptyState, Notice, PageHeader, SearchInput, Skeleton, StatCard, StatusBadge, Tabs,
  formatNumber, readableSubject, toast, useApi, useMarketingSettings,
} from "@/components/admin/marketing/ui";
import EmailPreview, { DeviceToggle } from "./EmailPreview";
import TimelineChart from "./TimelineChart";
import { formatWhen, pct } from "./utils";
import "./campaigns.css";
import { PreviewLink } from "@/components/ui/preview-panel";

const RECIPIENT_TABS = [
  { id: "all", label: "All" },
  { id: "delivered", label: "Delivered" },
  { id: "opened", label: "Opened" },
  { id: "clicked", label: "Clicked" },
  { id: "unsubscribed", label: "Unsubscribed" },
  { id: "failed", label: "Failed" },
  { id: "skipped", label: "Skipped" },
  { id: "queued", label: "Waiting", optional: true },
];
const SKIP_LABELS = {
  cancelled: "Campaign stopped", reserved_domain: "Test domain (live mode)", unsubscribed: "Unsubscribed before send",
  bounced: "Bounced earlier", complained: "Complained earlier", contact_missing: "Contact deleted", contact_deleted: "Contact erased",
  campaign_missing: "Campaign deleted", campaign_failed: "Campaign failed",
};

function shortUrl(url) {
  try {
    const u = new URL(url);
    return `${u.host.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

function ProgressCard({ report, onStop, ratePerMinute }) {
  const p = report.progress;
  const t = report.totals;
  const remaining = p.queued + p.sending;
  const minutes = ratePerMinute ? Math.ceil(remaining / ratePerMinute) : null;
  const w = (n) => `${p.total ? (n / p.total) * 100 : 0}%`;
  return (
    <Card>
      <div className="mkc-progress-card" aria-live="polite">
        <div className="mkc-progress-top">
          <div>
            <div className="mkc-count-label">{p.enqueueing ? "Preparing recipients" : "Sending"}</div>
            <div className="mkc-progress-big">{formatNumber(p.done)} of {formatNumber(p.total)} processed · {pct(p.percent, 0)}</div>
          </div>
          <Button variant="danger" icon={Square} onClick={onStop}>Stop sending</Button>
        </div>
        <div className="mkc-progress-bar" role="progressbar" aria-label="Sending progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.percent)}>
          <span style={{ width: w(t.sent), background: "var(--mk-success)" }} />
          <span style={{ width: w(t.failed), background: "var(--mk-danger)" }} />
          <span style={{ width: w(t.skipped), background: "var(--mk-warning)" }} />
        </div>
        <div className="mkc-progress-legend">
          <span><span className="mkc-key" style={{ background: "var(--mk-success)" }} />{formatNumber(t.sent)} sent</span>
          {t.failed > 0 && <span><span className="mkc-key" style={{ background: "var(--mk-danger)" }} />{formatNumber(t.failed)} failed</span>}
          {t.skipped > 0 && <span><span className="mkc-key" style={{ background: "var(--mk-warning)" }} />{formatNumber(t.skipped)} skipped</span>}
          <span><span className="mkc-key" style={{ background: "#e6e8eb" }} />{formatNumber(remaining)} waiting</span>
        </div>
        <div className="mkc-small mkc-muted">
          Emails go out in batches whenever the marketing queue runs: every 20 seconds while a Marketing page is open, and once a day from the scheduled job.
          {minutes ? ` At ${formatNumber(ratePerMinute)} per minute, about ${minutes} ${minutes === 1 ? "minute" : "minutes"} of sending is left.` : ""}
        </div>
      </div>
    </Card>
  );
}

export default function CampaignReport({ id }) {
  const api = useApi();
  const router = useRouter();
  const { settings: mkSettings } = useMarketingSettings();
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [recipients, setRecipients] = useState(null);
  const [recLoading, setRecLoading] = useState(false);
  const [device, setDevice] = useState("desktop");
  const [preview, setPreview] = useState({ loading: true, html: "" });
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState("");
  const tz = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
  }, []);
  const recReq = useRef(0);
  const recQuery = useRef({ filter, q, page });
  useEffect(() => { recQuery.current = { filter, q, page }; });

  const load = useCallback(async () => {
    try {
      const { filter: f, q: qq, page: pg } = recQuery.current;
      const res = await api(`/api/admin/marketing/campaigns/${id}/report`, { query: { tz, filter: f, q: qq, page: pg } });
      setReport(res);
      setRecipients(res.recipients);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [api, id, tz]);

  useEffect(() => { load(); }, [load]);

  // Recipients page / filter / search changes only reload the table.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const my = ++recReq.current;
    setRecLoading(true);
    api(`/api/admin/marketing/campaigns/${id}/recipients`, { query: { filter, q, page } })
      .then((res) => { if (my === recReq.current) setRecipients(res); })
      .catch((err) => { if (my === recReq.current) toast.error(err.message); })
      .finally(() => { if (my === recReq.current) setRecLoading(false); });
    return undefined;
  }, [api, id, filter, q, page]);

  const status = report?.campaign?.status;
  const active = status === "sending" || (report && report.progress.queued + report.progress.sending > 0);
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, load]);
  useEffect(() => {
    window.addEventListener("mk:tick", load);
    return () => window.removeEventListener("mk:tick", load);
  }, [load]);

  useEffect(() => {
    let live = true;
    api(`/api/admin/marketing/campaigns/${id}/preview`)
      .then((res) => { if (live) setPreview({ loading: false, html: res.html, subject: res.subject, from: res.from }); })
      .catch((err) => { if (live) setPreview({ loading: false, html: "", error: err.message }); });
    return () => { live = false; };
  }, [api, id]);

  const stop = async () => {
    setBusy("stop");
    try {
      const res = await api(`/api/admin/marketing/campaigns/${id}/cancel`, { method: "POST" });
      toast.success(`Sending stopped · ${formatNumber(res.skipped || 0)} remaining emails skipped`);
      setConfirmStop(false);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };
  const duplicate = async () => {
    setBusy("dup");
    try {
      const res = await api(`/api/admin/marketing/campaigns/${id}/duplicate`, { method: "POST" });
      toast.success("Duplicated as a new draft");
      router.push(`/admin/marketing/campaigns/${res.campaign._id}/edit`);
    } catch (err) {
      toast.error(err.message);
      setBusy("");
    }
  };

  const columns = useMemo(() => [
    {
      key: "to",
      label: "Recipient",
      render: (r) => (
        <div className="mkc-recip-who">
          <span className="mkc-recip-email">{r.to}</span>
          {r.name && <span className="mkc-recip-name">{r.name}</span>}
        </div>
      ),
    },
    {
      key: "status",
      label: "Status",
      render: (r) => (
        <div>
          <div className="mkc-badges">
            <StatusBadge status={r.status === "sent" ? "delivered" : r.status} />
            {r.openedAt && <StatusBadge status="opened" />}
            {r.clickedAt && <StatusBadge status="clicked" />}
            {r.unsubscribedAt && <StatusBadge status="unsubscribed" />}
          </div>
          {r.status === "skipped" && r.skipReason && <span className="mkc-cell-sub">{SKIP_LABELS[r.skipReason] || r.skipReason}</span>}
          {r.status === "failed" && r.error && <span className="mkc-cell-sub" title={r.error}>{r.error.slice(0, 90)}</span>}
        </div>
      ),
    },
    { key: "sentAt", label: "Sent", render: (r) => (r.sentAt ? <span className="mkc-small">{formatWhen(r.sentAt)}</span> : null) },
    {
      key: "openedAt",
      label: "Opened",
      render: (r) => (r.openedAt ? <span className="mkc-small">{formatWhen(r.openedAt)}{r.openCount > 1 ? <span className="mkc-cell-sub">{r.openCount} opens</span> : null}</span> : null),
    },
    {
      key: "clickedAt",
      label: "Clicked",
      render: (r) => (r.clickedAt ? <span className="mkc-small">{formatWhen(r.clickedAt)}{r.clickCount > 1 ? <span className="mkc-cell-sub">{r.clickCount} clicks</span> : null}</span> : null),
    },
  ], []);

  if (error && !report) {
    return (
      <div className="mk-page">
        <PageHeader breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: "Report" }]} title="Campaign report" />
        <Notice tone="danger" title="The report could not be loaded" action={<Button size="sm" onClick={load}>Try again</Button>}>{error}</Notice>
      </div>
    );
  }
  if (!report) {
    return (
      <div className="mk-page" aria-busy="true">
        <Skeleton width={320} height={28} />
        <div className="mk-grid mk-grid--kpis">{Array.from({ length: 7 }, (_, i) => <StatCard key={i} label=" " loading />)}</div>
        <Skeleton height={300} radius={10} />
      </div>
    );
  }

  const c = report.campaign;
  const t = report.totals;
  const r = report.rates;
  const notSent = ["draft", "scheduled"].includes(c.status);
  const counts = report.filterCounts || {};
  const tabs = RECIPIENT_TABS.filter((x) => !x.optional || counts[x.id] > 0).map((x) => ({ id: x.id, label: x.label, count: counts[x.id] ?? 0 }));
  const exportHref = `/api/admin/marketing/campaigns/${id}/recipients/export?filter=${encodeURIComponent(filter)}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const sandboxRun = t.sent > 0 && mkSettings?.deliveryMode !== "live";

  return (
    <div className="mk-page">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: c.name }]}
        title={c.name}
        description={readableSubject(c.subject)}
        actions={
          <>
            {notSent && <Button icon={Pencil} href={`/admin/marketing/campaigns/${id}/edit`}>Edit</Button>}
            <Button icon={Copy} onClick={duplicate} loading={busy === "dup"}>Duplicate</Button>
            {!notSent && <a className="mk-btn" href={exportHref} download><Download aria-hidden="true" />Export CSV</a>}
          </>
        }
      />

      <div className="mkc-report-meta">
        <StatusBadge status={c.status} />
        {c.startedAt && <span>Started {formatWhen(c.startedAt)}</span>}
        {c.sentAt && <span>Finished {formatWhen(c.sentAt)}</span>}
        {c.cancelledAt && <span>Stopped {formatWhen(c.cancelledAt)}</span>}
        {c.status === "scheduled" && <span>Goes out {formatWhen(c.scheduledAt)}</span>}
        {sandboxRun && <StatusBadge status="sandbox" label="Sandbox: simulated delivery" />}
      </div>

      {c.status === "failed" && c.error && <Notice tone="danger" title="This campaign failed">{c.error}</Notice>}
      {c.status === "cancelled" && <Notice tone="info" title="Sending was stopped">Emails already sent stay sent; the rest were skipped. Duplicate it to send again.</Notice>}
      {notSent ? (
        <EmptyState
          icon={MailCheck}
          title={c.status === "scheduled" ? `Scheduled for ${formatWhen(c.scheduledAt)}` : "This campaign has not been sent yet"}
          body="Its report fills in as soon as it starts sending."
          action={<Button variant="primary" icon={Pencil} href={`/admin/marketing/campaigns/${id}/edit`}>Open campaign</Button>}
        />
      ) : (
        <>
          {active && <ProgressCard report={report} onStop={() => setConfirmStop(true)} ratePerMinute={mkSettings?.ratePerMinute} />}

          <div className="mk-grid mk-grid--kpis">
            <StatCard label="Recipients" icon={Users} value={formatNumber(t.total)} hint={t.skipped ? `${formatNumber(t.skipped)} skipped` : "Each contact once"} />
            <StatCard label="Delivered" icon={MailCheck} value={formatNumber(r.delivered)} hint={t.total ? `${pct((r.delivered / t.total) * 100)} of recipients` : undefined} />
            <StatCard label="Open rate" icon={Eye} value={pct(r.openRate)} hint={`${formatNumber(t.uniqueOpens)} people · ${formatNumber(t.opens)} opens`} />
            <StatCard label="Click rate" icon={MousePointerClick} value={pct(r.clickRate)} hint={`${formatNumber(t.uniqueClicks)} people · ${formatNumber(t.clicks)} clicks`} />
            <StatCard label="Click-to-open" icon={Percent} value={pct(r.ctor)} hint="Clickers among openers" />
            <StatCard label="Unsubscribes" icon={Ban} value={formatNumber(t.unsubscribes)} hint={`${pct(r.unsubscribeRate, 2)} of delivered`} />
            <StatCard label="Bounces" icon={MailX} value={formatNumber(t.bounces)} hint={t.failed > t.bounces ? `${formatNumber(t.failed)} failed in total` : `${pct(r.bounceRate, 2)} bounce rate`} />
          </div>

          <Card title="Opens and clicks over time">
            <TimelineChart timeline={report.timeline} key={report.timeline.granularity} />
          </Card>

          <div className="mk-grid mk-grid--2">
            <Card title={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Link2 aria-hidden="true" style={{ width: 16, height: 16 }} />Link performance</span>} padded={report.links.length === 0}>
              {report.links.length === 0 ? (
                <EmptyState compact icon={MousePointerClick} title="No clicks yet" body="Every tracked link in the email is listed here once someone clicks it." />
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="mkc-plain-table">
                    <caption className="mk-sr-only">Clicks per link</caption>
                    <thead><tr><th scope="col">Link</th><th scope="col" className="mkc-r">Clicks</th><th scope="col" className="mkc-r">People</th></tr></thead>
                    <tbody>
                      {report.links.map((l) => (
                        <tr key={l.url}>
                          <td>
                            <div className="mkc-link-url">
                              {/* Our own pages open in the preview panel; another site gets the panel's "open the site" hand-off. */}
                              <PreviewLink className="mkc-link-a" href={l.url} title={shortUrl(l.url)}>{shortUrl(l.url)}</PreviewLink>
                              <div className="mkc-share" aria-hidden="true"><span style={{ width: `${Math.max(2, l.share)}%` }} /></div>
                            </div>
                          </td>
                          <td className="mkc-r">{formatNumber(l.clicks)}<span className="mkc-cell-sub">{pct(l.share)}</span></td>
                          <td className="mkc-r">{formatNumber(l.uniqueClicks)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Globe2 aria-hidden="true" style={{ width: 16, height: 16 }} />Top email domains</span>} padded={report.domains.length === 0}>
              {report.domains.length === 0 ? (
                <EmptyState compact icon={CircleSlash} title="No recipients" />
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="mkc-plain-table">
                    <caption className="mk-sr-only">Recipients and engagement by email domain</caption>
                    <thead><tr><th scope="col">Domain</th><th scope="col" className="mkc-r">Recipients</th><th scope="col" className="mkc-r">Opened</th><th scope="col" className="mkc-r">Clicked</th></tr></thead>
                    <tbody>
                      {report.domains.map((d) => (
                        <tr key={d.domain}>
                          <td>{d.domain}</td>
                          <td className="mkc-r">{formatNumber(d.recipients)}</td>
                          <td className="mkc-r">{d.delivered ? pct((d.opened / d.delivered) * 100) : "–"}</td>
                          <td className="mkc-r">{d.delivered ? pct((d.clicked / d.delivered) * 100) : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <Card title="Recipients">
            <div className="mkc-tabs-scroll">
              <Tabs ariaLabel="Recipient filter" tabs={tabs} value={filter} onChange={(v) => { setFilter(v); setPage(1); }} />
            </div>
            <div className="mkc-table-tools">
              <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search by email" />
              <a className="mk-btn mk-btn--sm" href={exportHref} download><Download aria-hidden="true" />Export {filter === "all" ? "all" : tabs.find((x) => x.id === filter)?.label.toLowerCase()} as CSV</a>
            </div>
            <DataTable
              caption="Campaign recipients"
              columns={columns}
              rows={recipients?.rows || []}
              rowKey="_id"
              loading={recLoading && !recipients}
              page={page}
              pageSize={recipients?.pageSize || 25}
              total={recipients?.total || 0}
              onPageChange={setPage}
              empty={<EmptyState compact icon={Users} title="Nobody here" body={q ? `No recipient matches “${q}”.` : "No recipients in this group yet."} />}
            />
          </Card>
        </>
      )}

      <Card title="Email" actions={<DeviceToggle value={device} onChange={setDevice} />}>
        {preview.subject && (
          <div className="mkc-envelope">
            <div><b>{preview.from?.name}</b>{preview.from?.email ? <> &lt;{preview.from.email}&gt;</> : null}</div>
            <div>Subject: <b>{preview.subject}</b></div>
            {c.preheader && <div>Preview: {c.preheader}</div>}
          </div>
        )}
        <EmailPreview html={preview.html} loading={preview.loading} error={preview.error} device={device} title="Campaign email" />
      </Card>

      <ConfirmDialog
        open={confirmStop}
        title="Stop sending this campaign?"
        body={`Emails already sent stay sent. The ${formatNumber((report.progress.queued || 0) + (report.progress.sending || 0))} still waiting are skipped and the campaign is marked cancelled. This cannot be resumed.`}
        confirmLabel="Stop sending"
        cancelLabel="Keep sending"
        tone="danger"
        busy={busy === "stop"}
        onConfirm={stop}
        onCancel={() => setConfirmStop(false)}
      />
    </div>
  );
}
