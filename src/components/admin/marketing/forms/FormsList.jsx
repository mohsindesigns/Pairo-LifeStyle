"use client";

// Email Marketing › Sign-up forms: every storefront form (popup, slide-in, top bar, footer column,
// page section) with its 30-day views, sign-ups and sign-up rate. The old Settings › General ›
// Popup is turned into the first form by the API on the first load.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  PageHeader,
  DataTable,
  EmptyState,
  ListViews,
  StatusBadge,
  StatCard,
  Button,
  Modal,
  Field,
  ConfirmDialog,
  Notice,
  api,
  toast,
  formatNumber,
  formatPercent,
} from "@/components/admin/marketing/ui";
import { can } from "@/lib/rbac";
import { FORM_TYPES, formTypeLabel } from "@/lib/signupForms/defaults";
import { shownOnSummary } from "@/lib/signupForms/rules";
import "./forms.css";

const STEPS = [
  ["A visitor submits any form", "Popup, slide-in, top bar, footer or page section. Bots are stopped by a hidden honeypot field and a rate limit."],
  ["Saved as a contact", "In Email Marketing › Contacts, with the form's name as the source and the consent wording they saw as proof of opt-in."],
  ["Added to lists and tags", "The lists and tags you choose on the form's After sign-up tab."],
  ["Thank-you, then welcome", "Thank-you message or coupon on screen, then your welcome automation. Optional double opt-in sends a confirm email first."],
];

export default function FormsList() {
  const router = useRouter();
  const { data: session } = useSession();
  const user = session?.user;
  const perms = { create: can(user, "marketing.create"), delete: can(user, "marketing.delete") };
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState("popup");
  const [newError, setNewError] = useState("");
  const [creating, setCreating] = useState(false);
  const [trashing, setTrashing] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api("/api/admin/marketing/forms"));
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    api("/api/admin/marketing/forms")
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, []);

  const forms = useMemo(() => (data?.forms || []).filter((f) => tab === "all" || (tab === "live" ? f.status === "live" : f.status !== "live")), [data, tab]);
  const counts = data?.counts || { all: 0, live: 0, draft: 0 };
  const totals = data?.totals || {};
  const loading = !data && !error;

  const create = async (e) => {
    e?.preventDefault();
    const name = newName.trim();
    if (!name) {
      setNewError("Give the form a name.");
      return;
    }
    setCreating(true);
    try {
      const res = await api("/api/admin/marketing/forms", { method: "POST", body: { name, type: newType } });
      router.push(`/admin/marketing/forms/${res.form._id}`);
    } catch (err) {
      setNewError(err.message);
      setCreating(false);
    }
  };

  const duplicate = async (f) => {
    setBusyId(f._id);
    try {
      const res = await api("/api/admin/marketing/forms", { method: "POST", body: { duplicateOf: f._id } });
      toast.success("Copy created as a draft.");
      router.push(`/admin/marketing/forms/${res.form._id}`);
    } catch (err) {
      toast.error(err.message);
      setBusyId(null);
    }
  };

  const trash = async () => {
    const f = trashing;
    setBusyId(f._id);
    try {
      await api(`/api/admin/marketing/forms/${f._id}`, { method: "DELETE" });
      toast.success(`“${f.name}” moved to the trash.`);
      setTrashing(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    {
      key: "name",
      label: "Form",
      render: (f) => (
        <span className="mk-cell-stack">
          <Link href={`/admin/marketing/forms/${f._id}`} className="mk-row-title">
            {f.name}
          </Link>
          {f.kind === "announcement" && <span className="mk-hint">Announcement (no email field)</span>}
        </span>
      ),
    },
    { key: "type", label: "Type", render: (f) => formTypeLabel(f.type) },
    { key: "shown", label: "Shown on", hideOnMobile: true, render: (f) => shownOnSummary(f) },
    { key: "content", label: "Content", hideOnMobile: true, render: (f) => (f.kind === "announcement" ? "Announcement" : f.contentMode === "html" ? "HTML code" : "Visual builder") },
    { key: "views", label: "Views", align: "right", render: (f) => <span className="mk-num">{formatNumber(f.stats?.views)}</span> },
    { key: "signups", label: "Sign-ups", align: "right", render: (f) => <span className="mk-num">{formatNumber(f.stats?.signups)}</span> },
    { key: "rate", label: "Rate", align: "right", render: (f) => (f.stats?.views ? formatPercent(f.stats.rate) : "–") },
    { key: "status", label: "Status", render: (f) => <StatusBadge status={f.status === "live" ? "active" : "draft"} label={f.status === "live" ? "Live" : "Draft"} /> },
  ];

  const rowActions = (f) => [
    { key: "edit", label: "Edit", href: `/admin/marketing/forms/${f._id}` },
    perms.create ? { key: "dup", label: "Duplicate", disabled: busyId === f._id, onClick: () => duplicate(f) } : null,
    { key: "signups", label: "Sign-ups", href: `/admin/marketing/forms/${f._id}?tab=signups` },
    perms.delete ? { key: "trash", label: "Trash", tone: "danger", onClick: () => setTrashing(f) } : null,
  ];

  return (
    <div className="mk-page mkfo">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Sign-up forms" }]}
        title="Sign-up forms"
        actions={
          <Button
            disabled={!perms.create}
            onClick={() => {
              setNewName("");
              setNewType("popup");
              setNewError("");
              setAdding(true);
            }}
          >
            Add new form
          </Button>
        }
      />
      {error && (
        <Notice tone="danger" title="Sign-up forms could not be loaded." action={<Button size="sm" onClick={load}>Retry</Button>}>
          {error}
        </Notice>
      )}

      <h2 className="mkfo-section-title">How a sign-up is captured</h2>
      <ol className="mkfo-steps">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="mkfo-step">
            <span className="mkfo-step-num" aria-hidden="true">{i + 1}</span>
            <div>
              <p className="mkfo-step-title">{title}</p>
              <p className="mkfo-step-text">{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <h2 className="mkfo-section-title">Last 30 days</h2>
      <div className="mk-grid mk-grid--kpis">
        <StatCard label="New subscribers" value={formatNumber(totals.signups)} loading={loading} hint="through sign-up forms" />
        <StatCard label="Form views" value={formatNumber(totals.views)} loading={loading} />
        <StatCard label="Average sign-up rate" value={totals.views ? formatPercent(totals.rate) : "–"} loading={loading} hint="sign-ups ÷ views" />
        <StatCard
          label="Best form"
          value={totals.best ? totals.best.name : "–"}
          loading={loading}
          hint={totals.best ? `${formatNumber(totals.best.signups)} sign-ups${totals.best.rate ? ` · ${formatPercent(totals.best.rate)}` : ""}` : "no sign-ups yet"}
          href={totals.best ? `/admin/marketing/forms/${totals.best._id}` : undefined}
        />
      </div>

      <section aria-label="Your sign-up forms" style={{ marginTop: 20 }}>
        <ListViews
          ariaLabel="Filter forms by status"
          views={[
            { id: "all", label: "All", count: counts.all },
            { id: "live", label: "Live", count: counts.live },
            { id: "draft", label: "Draft", count: counts.draft },
          ]}
          value={tab}
          onChange={setTab}
        />
        <DataTable
          caption="Sign-up forms"
          columns={columns}
          rows={forms}
          rowKey="_id"
          loading={loading}
          skeletonRows={3}
          rowActions={rowActions}
          empty={<EmptyState compact title={counts.all ? "No forms found." : "No sign-up forms yet."} body={counts.all ? undefined : "Add a popup, slide-in, top bar, footer or page-section form to start collecting subscribers."} />}
        />
        <p className="mkfo-note">
          The opt-in boxes at checkout, on the account sign-up page and on the contact form stay where they are. People who tick them appear in{" "}
          <Link href="/admin/marketing/contacts">Contacts</Link> with those places as their source.
        </p>
      </section>

      <Modal
        open={adding}
        title="Add new form"
        size="md"
        onClose={() => !creating && setAdding(false)}
        footer={
          <>
            <Button onClick={() => setAdding(false)} disabled={creating}>
              Cancel
            </Button>
            <Button variant="primary" loading={creating} onClick={create}>
              Create draft
            </Button>
          </>
        }
      >
        <form onSubmit={create} className="mk-stack">
          <Field label="Form name" required error={newError} hint="Only you see this. It is also the source name on the contacts it captures, unless you set another.">
            <input
              className="mk-input"
              value={newName}
              maxLength={120}
              data-autofocus
              placeholder="e.g. Welcome 10% popup"
              onChange={(e) => {
                setNewName(e.target.value);
                setNewError("");
              }}
            />
          </Field>
          <div className="mk-field">
            <span className="mk-label">Form type</span>
            <div className="mkfo-types" role="group" aria-label="Form type">
              {FORM_TYPES.map((t) => (
                <button key={t.id} type="button" className="mkfo-type" aria-pressed={newType === t.id} onClick={() => setNewType(t.id)}>
                  <span className="mkfo-type-name">{t.label}</span>
                  <span className="mkfo-type-hint">{t.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(trashing)}
        tone="danger"
        title={`Move “${trashing?.name}” to the trash?`}
        body="It stops showing on the site at once. The people it already signed up stay in Contacts."
        confirmLabel="Move to trash"
        busy={Boolean(trashing) && busyId === trashing?._id}
        onConfirm={trash}
        onCancel={() => setTrashing(null)}
      />
    </div>
  );
}
