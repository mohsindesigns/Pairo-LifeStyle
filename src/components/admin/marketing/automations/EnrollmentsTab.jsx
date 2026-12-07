"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Users,
  UserPlus,
  Zap,
  Mail,
  Hourglass,
  Split,
  Tag,
  CircleStop,
  Target,
  CircleAlert,
  CircleCheck,
  ArrowRightLeft,
  Ban,
  ExternalLink,
  Clock,
  Flag,
} from "lucide-react";
import {
  Tabs,
  DataTable,
  SearchInput,
  StatusBadge,
  Drawer,
  Modal,
  Field,
  Button,
  Notice,
  ConfirmDialog,
  EmptyState,
  RelativeTime,
  Skeleton,
  api,
  toast,
  formatDateTime,
  formatNumber,
} from "@/components/admin/marketing/ui";
import { EXIT_REASONS, describeStep } from "./flow-model";
import { StepTile } from "./shared";
import { sourceLabel } from "@/lib/marketing/sources";
import Select from "@/components/ui/Select";

const PAGE_SIZE = 25;

function stepLabel(step, listName) {
  if (!step) return "A removed step";
  return step.name || describeStep(step, { categoryLabel: sourceLabel, listName });
}

function Where({ row, stepsById, listName }) {
  if (row.status === "active" || row.status === "waiting") {
    const step = stepsById.get(row.currentStepId);
    return (
      <div className="mkf-where">
        {step ? <StepTile type={step.type} /> : <StepTile type="exit" />}
        <div>
          {stepLabel(step, listName)}
          {row.status === "waiting" && row.nextRunAt && (
            <div className="mkf-help">
              until <RelativeTime date={row.nextRunAt} />
            </div>
          )}
        </div>
      </div>
    );
  }
  if (row.status === "completed") return <div className="mkf-help">{EXIT_REASONS.completed}</div>;
  return <div className="mkf-help">{EXIT_REASONS[row.exitReason] || row.exitReason || "Left the flow"}</div>;
}

const RESULT_META = {
  enrolled: { icon: Zap, tone: "trigger", title: "Entered the flow" },
  "re-enrolled": { icon: Zap, tone: "trigger", title: "Entered the flow again" },
  queued: { icon: Mail, tone: "email", title: "Email queued" },
  waiting: { icon: Hourglass, tone: "wait", title: "Waiting" },
  waited: { icon: Hourglass, tone: "wait", title: "Wait finished" },
  yes: { icon: Split, tone: "condition", title: "Condition: Yes" },
  no: { icon: Split, tone: "condition", title: "Condition: No" },
  done: { icon: Tag, tone: "action", title: "Action done" },
  moved: { icon: ArrowRightLeft, tone: "wait", title: "Moved after an edit" },
  held: { icon: Clock, tone: "wait", title: "On hold" },
  goal_reached: { icon: Target, tone: "good", title: "Goal reached" },
  completed: { icon: Flag, tone: "good", title: "Completed the flow" },
  exited: { icon: CircleStop, tone: "bad", title: "Left the flow" },
  error: { icon: CircleAlert, tone: "bad", title: "Error" },
};

function Timeline({ history, stepsById, listName }) {
  return (
    <ol className="mkf-timeline">
      {history.map((h, i) => {
        const meta = RESULT_META[h.result] || { icon: CircleCheck, tone: undefined, title: h.result };
        const Icon = meta.icon;
        const step = h.stepId ? stepsById.get(h.stepId) : null;
        return (
          <li key={`${h.at}-${i}`} className="mkf-tl-item">
            <div className="mkf-tl-dot" data-tone={meta.tone} aria-hidden="true">
              <Icon />
            </div>
            <div>
              <div className="mkf-tl-title">{meta.title}</div>
              {h.detail && <div className="mkf-tl-detail">{String(h.detail).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (iso) => formatDateTime(iso))}</div>}
              {step && h.result !== "enrolled" && <div className="mkf-tl-detail mkf-help">Step: {stepLabel(step, listName)}</div>}
              <div className="mkf-tl-time">{formatDateTime(h.at)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function PersonDrawer({ automationId, enrollmentId, onClose, stepsById, listName, canEdit, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!enrollmentId) return undefined;
    let alive = true;
    api(`/api/admin/marketing/automations/${automationId}/enrollments/${enrollmentId}`)
      .then((res) => alive && (setData(res), setError(null)))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [automationId, enrollmentId]);
  const e = data?.enrollment;
  const live = e && (e.status === "active" || e.status === "waiting");
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/admin/marketing/automations/${automationId}/enrollments/${enrollmentId}`, { method: "DELETE" });
      toast.success("Removed from the flow. Anything it had queued for them was cancelled.");
      setConfirm(false);
      onChanged?.();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer
      open={Boolean(enrollmentId)}
      onClose={onClose}
      width={520}
      title={data?.contact?.email || "Journey"}
      footer={
        live && canEdit ? (
          <Button variant="danger" icon={Ban} onClick={() => setConfirm(true)}>
            Remove from flow
          </Button>
        ) : null
      }
    >
      {error && <Notice tone="danger">{error}</Notice>}
      {!data && !error && (
        <div className="mk-stack">
          <Skeleton height={18} width="60%" />
          <Skeleton height={60} />
          <Skeleton height={120} />
        </div>
      )}
      {e && (
        <div className="mk-stack">
          <div className="mk-row" style={{ justifyContent: "space-between" }}>
            <div className="mkf-person">
              <strong>{data.contact?.name || data.contact?.email || "Deleted contact"}</strong>
              {data.contact?.name && <small>{data.contact.email}</small>}
            </div>
            <StatusBadge status={e.status} />
          </div>
          <dl className="mk-dl">
            <dt>Entered</dt>
            <dd>
              {formatDateTime(e.cycleStartedAt || e.enrolledAt)}
              {e.cycle > 1 ? ` (time ${e.cycle})` : ""}
            </dd>
            {live && (
              <>
                <dt>Now at</dt>
                <dd>{stepLabel(stepsById.get(e.currentStepId), listName)}</dd>
              </>
            )}
            {e.status === "waiting" && e.nextRunAt && (
              <>
                <dt>Continues</dt>
                <dd>{formatDateTime(e.nextRunAt)}</dd>
              </>
            )}
            {!live && (
              <>
                <dt>Ended</dt>
                <dd>
                  {formatDateTime(e.exitedAt || e.completedAt)} · {e.status === "completed" ? EXIT_REASONS.completed : EXIT_REASONS[e.exitReason] || e.exitReason || "Left the flow"}
                </dd>
              </>
            )}
            {e.error && (
              <>
                <dt>Last error</dt>
                <dd style={{ color: "var(--mk-danger-ink)" }}>{e.error}</dd>
              </>
            )}
            {data.contact && (
              <>
                <dt>Contact</dt>
                <dd>
                  <StatusBadge status={data.contact.status} />{" "}
                  <Link className="mk-link" style={{ whiteSpace: "nowrap" }} href={`/admin/marketing/contacts/${data.contact._id}`}>
                    Open profile <ExternalLink aria-hidden="true" style={{ display: "inline-block", width: 12, height: 12, verticalAlign: "-1px" }} />
                  </Link>
                </dd>
              </>
            )}
          </dl>
          {data.messages?.length > 0 && (
            <div>
              <div className="mkf-section-label" style={{ marginBottom: 8 }}>
                Emails from this flow
              </div>
              <div className="mkf-msgs">
                {data.messages.map((m) => (
                  <div key={m._id} className="mkf-msg">
                    <div className="mkf-msg-top">
                      <strong>{m.subject || "(no subject)"}</strong>
                      <StatusBadge status={m.status} />
                    </div>
                    <div className="mkf-msg-meta">
                      <div>{m.sentAt ? `Sent ${formatDateTime(m.sentAt)}` : `Queued ${formatDateTime(m.createdAt)}`}</div>
                      {m.sandbox && <div>Sandbox</div>}
                      {m.openedAt && <div>Opened {formatDateTime(m.openedAt)}</div>}
                      {m.clickedAt && <div>Clicked {formatDateTime(m.clickedAt)}</div>}
                      {m.skipReason && <div>Skipped: {m.skipReason.replace(/_/g, " ")}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div>
            <div className="mkf-section-label" style={{ marginBottom: 8 }}>
              Journey
            </div>
            <Timeline history={e.history || []} stepsById={stepsById} listName={listName} />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        tone="danger"
        title="Remove from this flow?"
        body="They leave the flow now and get no more emails from it. Emails it already queued for them are cancelled. They can only enter again if re-entry is allowed."
        confirmLabel="Remove"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setConfirm(false)}
      />
    </Drawer>
  );
}

function EnrolModal({ open, onClose, automation, lists, onDone }) {
  const [kind, setKind] = useState("list");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = (lists || []).filter((l) => (kind === "segment" ? l.type === "segment" : l.type !== "segment"));
  const submit = async () => {
    if (!value) {
      setError(`Choose a ${kind}.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api(`/api/admin/marketing/automations/${automation._id}/enrollments`, {
        method: "POST",
        body: kind === "segment" ? { segmentId: value } : { listId: value },
      });
      const parts = [`${formatNumber(res.enrolled)} enrolled`];
      if (res.already) parts.push(`${formatNumber(res.already)} already in this flow`);
      if (res.skipped) parts.push(`${formatNumber(res.skipped)} skipped`);
      toast.success(parts.join(", ") + ".");
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="Enrol people"
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Enrol
          </Button>
        </>
      }
    >
      <div className="mkf-form">
        <div className="mk-seg" role="group" aria-label="Enrol from">
          {["list", "segment"].map((k) => (
            <button
              key={k}
              type="button"
              className="mk-seg-btn"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setValue("");
                setError("");
              }}
            >
              {k === "list" ? "A list" : "A segment"}
            </button>
          ))}
        </div>
        <Field label={kind === "list" ? "List" : "Segment"} required error={error}>
          <Select className="mk-select" value={value} onChange={(e) => setValue(e.target.value)} data-autofocus>
            <option value="">Choose…</option>
            {options.map((l) => (
              <option key={l._id} value={l._id}>
                {l.name}
                {l.type !== "segment" && l.contactCount ? ` (${formatNumber(l.contactCount)})` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <div className="mkf-help">
          Only contacts this flow may email are added ({automation.consentMode === "all_eligible" ? "subscribed and not subscribed" : "subscribed only"}).
          People already in the flow are not added twice. They start at the first step straight away.
        </div>
      </div>
    </Modal>
  );
}

export default function EnrollmentsTab({ automation, steps, lists, canPublish, canEdit, listName, focusStepId, onClearFocus, onChanged }) {
  const [status, setStatus] = useState("in_flow");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const stepsById = useMemo(() => new Map((steps || []).map((s) => [s.id, s])), [steps]);

  const fetchPage = useCallback(
    (signal) =>
      api(`/api/admin/marketing/automations/${automation._id}/enrollments`, {
        query: { status, q, page, pageSize: PAGE_SIZE, stepId: focusStepId || undefined },
        signal,
      }),
    [automation._id, status, q, page, focusStepId]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    const run = () =>
      fetchPage(ctrl.signal)
        .then((res) => {
          setData(res);
          setError(null);
        })
        .catch((err) => {
          if (err?.name !== "AbortError") setError(err.message);
        });
    run();
    const t = setInterval(() => document.visibilityState === "visible" && run(), 20000);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
  }, [fetchPage, reloadKey]);

  const counts = data?.counts || {};
  const focusStep = focusStepId ? stepsById.get(focusStepId) : null;
  const canEnrol = canPublish && automation.status === "active";

  const columns = [
    {
      key: "email",
      label: "Contact",
      render: (r) => (
        <div className="mkf-person">
          <strong>{r.name || r.email}</strong>
          {r.name && <small>{r.email}</small>}
        </div>
      ),
    },
    { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} />, width: 120 },
    { key: "where", label: "Where", render: (r) => <Where row={r} stepsById={stepsById} listName={listName} /> },
    { key: "enrolledAt", label: "Entered", render: (r) => <RelativeTime date={r.cycleStartedAt || r.enrolledAt} />, width: 130, hideOnMobile: false },
    { key: "last", label: "Last activity", render: (r) => (r.last ? <RelativeTime date={r.last.at} /> : "–"), width: 130, hideOnMobile: true },
  ];

  return (
    <div className="mk-stack">
      <div className="mk-toolbar" style={{ justifyContent: "space-between" }}>
        <Tabs
          ariaLabel="Filter enrollments"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          tabs={[
            { id: "in_flow", label: "In flow", count: counts.in_flow },
            { id: "completed", label: "Completed", count: counts.completed },
            { id: "exited", label: "Exited", count: counts.exited },
            { id: "failed", label: "Failed", count: counts.failed },
            { id: "all", label: "All", count: counts.all },
          ]}
        />
        <Button
          variant="primary"
          icon={UserPlus}
          disabled={!canEnrol}
          title={!canPublish ? "You need the publish permission" : automation.status !== "active" ? "Activate the flow first" : undefined}
          onClick={() => setEnrolOpen(true)}
        >
          Enrol people
        </Button>
      </div>
      <div className="mk-toolbar">
        <SearchInput
          value={q}
          placeholder="Search by email"
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
        />
        {focusStep && (
          <Button size="sm" onClick={onClearFocus}>
            Showing people at “{stepLabel(focusStep, listName)}” · Clear
          </Button>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <DataTable
        columns={columns}
        rows={data?.enrollments || []}
        rowKey="_id"
        loading={!data && !error}
        page={page}
        pageSize={PAGE_SIZE}
        total={data?.total || 0}
        onPageChange={setPage}
        onRowClick={(r) => setOpen(r._id)}
        caption="People in this flow"
        empty={
          <EmptyState
            compact
            icon={Users}
            title={q ? "Nobody matches that search" : status === "in_flow" ? "Nobody is in this flow right now" : "Nobody here yet"}
            body={
              automation.status === "active"
                ? "People appear here as soon as the trigger happens for them."
                : "Activate the flow and people will appear here as they enter it."
            }
          />
        }
      />
      <PersonDrawer
        automationId={automation._id}
        enrollmentId={open}
        onClose={() => setOpen(null)}
        stepsById={stepsById}
        listName={listName}
        canEdit={canEdit}
        onChanged={() => {
          setReloadKey((k) => k + 1);
          onChanged?.();
        }}
      />
      <EnrolModal
        open={enrolOpen}
        onClose={() => setEnrolOpen(false)}
        automation={automation}
        lists={lists}
        onDone={() => {
          setReloadKey((k) => k + 1);
          onChanged?.();
        }}
      />
    </div>
  );
}
