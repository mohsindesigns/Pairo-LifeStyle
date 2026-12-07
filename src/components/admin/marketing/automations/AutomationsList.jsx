"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  PageHeader,
  DataTable,
  EmptyState,
  ListViews,
  StatusBadge,
  Button,
  Modal,
  Field,
  ConfirmDialog,
  Notice,
  RelativeTime,
  api,
  toast,
  formatNumber,
  formatPercent,
} from "@/components/admin/marketing/ui";
import { can } from "@/lib/rbac";
import { RECIPES } from "./recipes";
import { ActivateDialog } from "./shared";
import RecipeGallery from "./RecipeGallery";
import "./automations.css";

export default function AutomationsList() {
  const router = useRouter();
  const { data: session } = useSession();
  const user = session?.user;
  const perms = {
    create: can(user, "marketing.create"),
    edit: can(user, "marketing.edit"),
    publish: can(user, "marketing.publish"),
    delete: can(user, "marketing.delete"),
  };
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [creating, setCreating] = useState(null); // recipe key or "blank"
  const [blankOpen, setBlankOpen] = useState(false);
  const [blankName, setBlankName] = useState("");
  const [blankError, setBlankError] = useState("");
  const [activating, setActivating] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const galleryRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await api("/api/admin/marketing/automations");
      setData(res);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    api("/api/admin/marketing/automations")
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err.message));
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [load]);

  const flows = useMemo(() => (data?.automations || []).filter((f) => tab === "all" || f.status === tab), [data, tab]);
  const counts = data?.counts || { all: 0, active: 0, paused: 0, draft: 0 };
  const totals = data?.totals || {};

  const createFrom = async (recipe) => {
    if (!perms.create) return;
    setCreating(recipe);
    try {
      const res = await api("/api/admin/marketing/automations", { method: "POST", body: { recipe } });
      toast.success("Draft created. Review the emails, then activate it.");
      router.push(`/admin/marketing/automations/${res.automation._id}`);
    } catch (err) {
      toast.error(err.message);
      setCreating(null);
    }
  };

  const createBlank = async (e) => {
    e?.preventDefault();
    const name = blankName.trim();
    if (!name) {
      setBlankError("Give the flow a name.");
      return;
    }
    setCreating("blank");
    try {
      const res = await api("/api/admin/marketing/automations", { method: "POST", body: { name } });
      router.push(`/admin/marketing/automations/${res.automation._id}`);
    } catch (err) {
      setBlankError(err.message);
      setCreating(null);
    }
  };

  const setStatus = async (flow, status) => {
    setBusyId(flow._id);
    try {
      await api(`/api/admin/marketing/automations/${flow._id}/toggle`, { method: "POST", body: { status } });
      toast.success(status === "active" ? `“${flow.name}” is live.` : `“${flow.name}” is paused. Nobody new enters and waiting steps hold.`);
      await load();
    } catch (err) {
      toast.error(err.message, { duration: 6000 });
    } finally {
      setBusyId(null);
      setActivating(null);
    }
  };

  const onToggle = (flow) => {
    if (flow.status === "active") setStatus(flow, "paused");
    else if (flow.errors > 0) {
      toast.error("This flow has steps to fix first. Opening the editor…");
      router.push(`/admin/marketing/automations/${flow._id}`);
    } else setActivating(flow);
  };

  const onDuplicate = async (flow) => {
    setBusyId(flow._id);
    try {
      const res = await api("/api/admin/marketing/automations", { method: "POST", body: { duplicateOf: flow._id } });
      toast.success("Copy created as a draft.");
      router.push(`/admin/marketing/automations/${res.automation._id}`);
    } catch (err) {
      toast.error(err.message);
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    const flow = deleting;
    setBusyId(flow._id);
    try {
      await api(`/api/admin/marketing/automations/${flow._id}`, { method: "DELETE" });
      toast.success(`“${flow.name}” deleted.`);
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const loading = !data && !error;
  const hasFlows = counts.all > 0;

  const views = [
    { id: "all", label: "All", count: counts.all },
    { id: "active", label: "Active", count: counts.active },
    { id: "paused", label: "Paused", count: counts.paused },
    { id: "draft", label: "Drafts", count: counts.draft },
  ];

  const columns = [
    {
      key: "name",
      label: "Name",
      render: (f) => (
        <span className="mk-cell-stack">
          <Link href={`/admin/marketing/automations/${f._id}`} className="mk-row-title">
            {f.name}
          </Link>
          <span className="mk-hint">{f.triggerSummary}</span>
          {f.errors > 0 && f.status !== "active" && <span className="mkf-issues-text">{f.errors} step{f.errors === 1 ? "" : "s"} to fix before it can go live</span>}
        </span>
      ),
    },
    { key: "status", label: "Status", render: (f) => <StatusBadge status={f.status} /> },
    {
      key: "steps",
      label: "Steps",
      hideOnMobile: true,
      render: (f) => `${f.stepCount} step${f.stepCount === 1 ? "" : "s"}, ${f.emailCount} email${f.emailCount === 1 ? "" : "s"}`,
    },
    { key: "enrolled", label: "Enrolled", align: "right", render: (f) => <span className="mk-num">{formatNumber(f.stats?.enrolled)}</span> },
    { key: "inFlow", label: "In flow", align: "right", render: (f) => <span className="mk-num">{formatNumber(f.stats?.inFlow)}</span> },
    { key: "completed", label: "Completed", align: "right", hideOnMobile: true, render: (f) => <span className="mk-num">{formatNumber(f.stats?.completed)}</span> },
    { key: "sent", label: "Emails sent", align: "right", render: (f) => <span className="mk-num">{formatNumber(f.stats?.emailsSent)}</span> },
    { key: "open", label: "Open rate", align: "right", render: (f) => (f.stats?.emailsSent ? formatPercent(f.stats.openRate) : "–") },
    { key: "click", label: "Click rate", align: "right", render: (f) => (f.stats?.emailsSent ? formatPercent(f.stats.clickRate) : "–") },
    { key: "updated", label: "Last edited", hideOnMobile: true, render: (f) => <RelativeTime date={f.updatedAt} /> },
  ];

  const rowActions = (f) => {
    const live = f.status === "active";
    const busy = busyId === f._id;
    const toggleAllowed = live ? perms.edit || perms.publish : perms.publish;
    return [
      { key: "edit", label: "Edit", href: `/admin/marketing/automations/${f._id}` },
      toggleAllowed ? { key: "toggle", label: live ? "Pause" : "Activate", disabled: busy, onClick: () => onToggle(f) } : null,
      perms.create ? { key: "dup", label: "Duplicate", disabled: busy, onClick: () => onDuplicate(f) } : null,
      perms.delete && !live ? { key: "delete", label: "Delete permanently", tone: "danger", onClick: () => setDeleting(f) } : null,
    ];
  };

  return (
    <div className="mk-page mka">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Automations" }]}
        title="Automations"
        actions={
          <>
            <Button
              disabled={!perms.create}
              onClick={() => {
                setBlankName("");
                setBlankError("");
                setBlankOpen(true);
              }}
            >
              Add New Automation
            </Button>
            <Button onClick={() => galleryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Add from a recipe</Button>
          </>
        }
      />

      {error && (
        <Notice tone="danger" title="Automations could not be loaded." action={<Button size="sm" onClick={load}>Retry</Button>}>
          {error}
        </Notice>
      )}

      <section aria-label="Your automations" className="mkf-list">
        <ListViews ariaLabel="Filter automations by status" views={views} value={tab} onChange={setTab} />
        <DataTable
          caption="Automations"
          columns={columns}
          rows={flows}
          rowKey="_id"
          loading={loading}
          skeletonRows={3}
          rowActions={rowActions}
          empty={
            <EmptyState
              compact
              title={hasFlows ? "No automations found." : "No automations yet."}
              body={hasFlows ? undefined : "Start from a recipe below (each one is created as a draft with its emails written) or add a blank automation."}
            />
          }
        />
        {!loading && hasFlows && (
          <p className="mkf-totals">
            All automations: {formatNumber(counts.active)} live · {formatNumber(totals.inFlow)} people in a flow now · {formatNumber(totals.emailsSent)} emails sent
            {totals.emailsSent ? ` · ${formatPercent(totals.opens / totals.emailsSent)} opened · ${formatPercent(totals.clicks / totals.emailsSent)} clicked` : ""} ·{" "}
            {formatNumber(totals.goal)} ordered (goal reached)
          </p>
        )}
      </section>

      <div ref={galleryRef} style={{ scrollMarginTop: 60 }}>
        <RecipeGallery recipes={RECIPES} onUse={createFrom} busyKey={creating} disabled={!perms.create} />
      </div>

      <Modal
        open={blankOpen}
        title="Create a flow"
        size="sm"
        onClose={() => creating !== "blank" && setBlankOpen(false)}
        footer={
          <>
            <Button onClick={() => setBlankOpen(false)} disabled={creating === "blank"}>
              Cancel
            </Button>
            <Button variant="primary" loading={creating === "blank"} onClick={createBlank}>
              Create draft
            </Button>
          </>
        }
      >
        <form onSubmit={createBlank} className="mkf-form">
          <Field label="Flow name" required error={blankError} hint="Only you see this. You can change it later.">
            <input
              className="mk-input"
              value={blankName}
              maxLength={120}
              data-autofocus
              placeholder="e.g. Contact lead follow-up"
              onChange={(e) => {
                setBlankName(e.target.value);
                setBlankError("");
              }}
            />
          </Field>
          <div className="mkf-help">You will pick the trigger and add steps in the editor. Nothing sends until you activate it.</div>
        </form>
      </Modal>

      <ActivateDialog
        open={Boolean(activating)}
        automation={activating}
        busy={Boolean(activating) && busyId === activating?._id}
        onConfirm={() => setStatus(activating, "active")}
        onCancel={() => setActivating(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        tone="danger"
        title={`Delete “${deleting?.name}”?`}
        body="The flow and everyone's progress through it are deleted. Emails it already sent stay in the email log. This cannot be undone."
        confirmLabel="Delete flow"
        busy={Boolean(deleting) && busyId === deleting?._id}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
