"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Play,
  Copy,
  Trash2,
  CircleAlert,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
  Users,
  RefreshCw,
} from "lucide-react";
import {
  PageHeader,
  StatusBadge,
  Tabs,
  Button,
  Drawer,
  Notice,
  ConfirmDialog,
  Skeleton,
  Field,
  Card,
  Toggle,
  RelativeTime,
  api,
  toast,
  formatNumber,
  formatPercent,
} from "@/components/admin/marketing/ui";
import { stepsToTree, treeToSteps, validateFlow, flattenTree, GOAL_TRIGGERS, describeStep } from "./flow-model";
import { findNode, updateNode, insertNode, removeNode, moveNode, duplicateNode } from "./tree-ops";
import FlowCanvas from "./FlowCanvas";
import { TriggerPanel, StepPanel } from "./StepPanels";
import EmailStepModal from "./EmailStepModal";
import EnrollmentsTab from "./EnrollmentsTab";
import { Menu, ActivateDialog, StepTile, ConsentWarning, RecoveryWarning } from "./shared";
import { STEP_META } from "./meta";
import { sourceLabel } from "@/lib/marketing/sources";
import "./automations.css";

const WIDE_QUERY = "(min-width: 1180px)";
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE_QUERY);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true
  );
}

function draftOf(state) {
  return {
    name: state.name,
    description: state.description,
    trigger: state.trigger,
    steps: treeToSteps(state.tree),
    consentMode: state.consentMode,
    reEnroll: state.reEnroll,
    goal: state.goal,
  };
}

function fromServer(a) {
  return {
    name: a.name || "",
    description: a.description || "",
    trigger: a.trigger || { type: null, config: {} },
    tree: stepsToTree(a.steps || []),
    consentMode: a.consentMode || "opted_in",
    reEnroll: a.reEnroll || "never",
    goal: a.goal || "none",
  };
}

function SettingsTab({ state, setState, canEdit, isLive }) {
  const forcedGoal = GOAL_TRIGGERS.includes(state.trigger?.type);
  const startsOnOrder = state.trigger?.type === "order.placed";
  return (
    <div className="mkf-settings">
      <Card title="About this flow">
        <div className="mkf-form">
          <Field label="Name" required>
            <input className="mk-input" value={state.name} maxLength={120} disabled={!canEdit} onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))} />
          </Field>
          <Field label="Description" hint="For your team: what this flow is for.">
            <textarea className="mk-textarea" rows={3} maxLength={500} value={state.description} disabled={!canEdit} onChange={(e) => setState((s) => ({ ...s, description: e.target.value }))} />
          </Field>
        </div>
      </Card>
      <Card title="Who can receive these emails">
        <div className="mkf-form">
          <div className="mkf-radio-row" role="radiogroup" aria-label="Consent">
            {[
              ["opted_in", "Opted-in contacts only", "Recommended. Only people who explicitly agreed to marketing email."],
              ["all_eligible", "All eligible contacts", "Also people who gave their address without opting in (a form, an order)."],
            ].map(([v, title, body]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={state.consentMode === v}
                className="mkf-choice"
                disabled={!canEdit}
                onClick={() => setState((s) => ({ ...s, consentMode: v }))}
              >
                <div>
                  <strong>{title}</strong>
                  <small>{body}</small>
                </div>
              </button>
            ))}
          </div>
          {state.consentMode === "all_eligible" && <ConsentWarning />}
          <div className="mkf-help">Unsubscribed, bounced and complained contacts never get marketing email. Consent is checked again right before each email.</div>
        </div>
      </Card>
      <Card title="Re-entry and goal">
        <div className="mkf-form">
          <div className="mkf-radio-row" role="radiogroup" aria-label="Re-entry">
            {[
              ["never", "Once per person", "Someone who has been through this flow never enters it again."],
              ["after_exit", "Again after they finish", "They can enter again once their previous journey has ended."],
            ].map(([v, title, body]) => (
              <button key={v} type="button" role="radio" aria-checked={state.reEnroll === v} className="mkf-choice" disabled={!canEdit} onClick={() => setState((s) => ({ ...s, reEnroll: v }))}>
                <div>
                  <strong>{title}</strong>
                  <small>{body}</small>
                </div>
              </button>
            ))}
          </div>
          <div className="mk-row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
            <div>
              <strong style={{ color: "var(--mk-ink)" }}>Stop when they place an order</strong>
              <div className="mkf-help">
                {forcedGoal
                  ? "Always on for abandoned-checkout and win-back flows: a buyer leaves the flow the moment they order, and any email it still had queued for them is cancelled."
                  : startsOnOrder
                    ? "Not available for a flow that starts with an order. Use a “Placed an order since entering this flow” condition instead."
                    : "People leave the flow as soon as they order, and queued emails are cancelled."}
              </div>
            </div>
            <Toggle
              checked={forcedGoal || state.goal === "order_placed"}
              disabled={!canEdit || forcedGoal || startsOnOrder}
              label="Stop when they place an order"
              onChange={(v) => setState((s) => ({ ...s, goal: v ? "order_placed" : "none" }))}
            />
          </div>
          {isLive && <div className="mkf-help">Changes apply to everyone in the flow from their next step.</div>}
        </div>
      </Card>
    </div>
  );
}

export default function FlowEditor({ id }) {
  const router = useRouter();
  const wide = useWide();
  const [server, setServer] = useState(null); // last loaded / saved automation
  const [state, setState] = useState(null);
  const [savedJson, setSavedJson] = useState("");
  const [meta, setMeta] = useState({ stats: null, stepStats: {}, lists: [], tags: [], permissions: { edit: false, publish: false, delete: false } });
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState("flow");
  const [selected, setSelected] = useState(null); // "trigger" | step id
  const [emailStepId, setEmailStepId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);
  const [pending, setPending] = useState(null); // { kind: "delete"|"move"|"leave", ... }
  const [deleteFlowOpen, setDeleteFlowOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [flashId, setFlashId] = useState(null);
  const [focusStepId, setFocusStepId] = useState(null);
  const canvasRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await api(`/api/admin/marketing/automations/${id}`);
      const next = fromServer(res.automation);
      setServer(res.automation);
      setState(next);
      setSavedJson(JSON.stringify(draftOf(next)));
      setMeta({ stats: res.stats, stepStats: res.stepStats || {}, lists: res.lists || [], tags: res.tags || [], permissions: res.permissions || {} });
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    }
  }, [id]);

  useEffect(() => {
    let alive = true;
    api(`/api/admin/marketing/automations/${id}`)
      .then((res) => {
        if (!alive) return;
        const next = fromServer(res.automation);
        setServer(res.automation);
        setState(next);
        setSavedJson(JSON.stringify(draftOf(next)));
        setMeta({ stats: res.stats, stepStats: res.stepStats || {}, lists: res.lists || [], tags: res.tags || [], permissions: res.permissions || {} });
      })
      .catch((err) => alive && setLoadError(err));
    return () => {
      alive = false;
    };
  }, [id]);

  // Live per-step stats.
  const refreshStats = useCallback(async () => {
    try {
      const res = await api(`/api/admin/marketing/automations/${id}`, { query: { only: "stats" } });
      setMeta((m) => ({ ...m, stats: res.stats, stepStats: res.stepStats || {} }));
      setServer((s) => (s && s.status !== res.status ? { ...s, status: res.status } : s));
    } catch {
      // keep the last numbers
    }
  }, [id]);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && refreshStats(), 20000);
    return () => clearInterval(t);
  }, [refreshStats]);

  // Keep the main path in view: centre the canvas horizontally when it is wider than the screen.
  const loaded = Boolean(state);
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !loaded) return;
    const raf = requestAnimationFrame(() => {
      if (el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    });
    return () => cancelAnimationFrame(raf);
  }, [loaded, zoom, tab]);

  const draft = useMemo(() => (state ? draftOf(state) : null), [state]);
  const dirty = Boolean(draft) && JSON.stringify(draft) !== savedJson;
  const validation = useMemo(() => (draft ? validateFlow(draft) : { ok: false, errors: [], warnings: [], byStep: {} }), [draft]);
  const status = server?.status || "draft";
  const isLive = status === "active";
  const perms = meta.permissions || {};
  const canEdit = Boolean(perms.edit);
  const listName = useCallback((lid) => meta.lists.find((l) => l._id === lid)?.name || "a list", [meta.lists]);
  const triggerIssues = validation.errors.filter((e) => !e.stepId && (e.field === "trigger" || e.field === "goal")).map((e) => e.message);
  const flowIssues = validation.errors.filter((e) => !e.stepId && e.field !== "trigger" && e.field !== "goal");
  const allNodes = useMemo(() => (state ? flattenTree(state.tree) : []), [state]);
  const stepsFlat = draft?.steps || [];

  // Unsaved-changes guard: closing the tab, and in-app links.
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ kind: "leave", href: url.pathname + url.search + url.hash });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const save = useCallback(async () => {
    if (!state || saving) return false;
    if (!state.name.trim()) {
      toast.error("Give the flow a name before saving.");
      setTab("settings");
      return false;
    }
    if (isLive && !validation.ok) {
      toast.error("This flow is live, so it has to stay complete. Fix the marked steps, or pause it first.");
      return false;
    }
    setSaving(true);
    try {
      const res = await api(`/api/admin/marketing/automations/${id}`, { method: "PUT", body: { ...draftOf(state), version: server.version } });
      const next = fromServer(res.automation);
      setServer(res.automation);
      setState(next);
      setSavedJson(JSON.stringify(draftOf(next)));
      const r = res.removal || {};
      if (r.moved || r.exited) {
        toast.success(
          `Saved. ${r.moved ? `${r.moved} ${r.moved === 1 ? "person" : "people"} moved on to the next step` : ""}${r.moved && r.exited ? "; " : ""}${r.exited ? `${r.exited} left the flow (nothing followed their step)` : ""}.`,
          { duration: 6000 }
        );
      } else toast.success("Flow saved.");
      refreshStats();
      return true;
    } catch (err) {
      if (err.status === 409 && err.data?.conflict) {
        toast.error(err.message, { duration: 8000 });
      } else toast.error(err.message, { duration: 6000 });
      return false;
    } finally {
      setSaving(false);
    }
  }, [state, saving, isLive, validation.ok, id, server, refreshStats]);

  // Ctrl/Cmd + S
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && canEdit) save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, canEdit, save]);

  const setTree = (fn) => setState((s) => ({ ...s, tree: fn(s.tree) }));

  const flash = (stepId) => {
    setFlashId(stepId);
    setTimeout(() => setFlashId((f) => (f === stepId ? null : f)), 1300);
    requestAnimationFrame(() => {
      const el = canvasRef.current?.querySelector(`[data-step-id="${stepId}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    });
  };

  const onAdd = (seqPath, index, type) => {
    const res = insertNode(state.tree, seqPath, index, type);
    setState((s) => ({ ...s, tree: res.tree }));
    if (res.movedIntoYes) toast(`The ${res.movedIntoYes} step${res.movedIntoYes === 1 ? "" : "s"} below moved into the Yes path.`, { icon: "↳" });
    setSelected(res.node.id);
    if (type === "email") setEmailStepId(res.node.id);
    flash(res.node.id);
  };

  const peopleOn = (ids) => ids.reduce((n, sid) => n + (meta.stepStats[sid]?.now || 0), 0);

  const onAction = (stepId, action) => {
    if (action === "edit") {
      setSelected(stepId);
      const hit = findNode(state.tree, stepId);
      if (hit?.node.type === "email") setEmailStepId(stepId);
      return;
    }
    if (action === "delete") {
      const hit = findNode(state.tree, stepId);
      const ids = flattenTree([hit.node]).map((n) => n.id);
      setPending({ kind: "delete", stepId, count: ids.length, people: peopleOn(ids), type: hit.node.type });
      return;
    }
    if (action === "up" || action === "down") {
      const inFlow = meta.stats?.inFlow || 0;
      if (isLive && inFlow > 0) setPending({ kind: "move", stepId, dir: action, people: inFlow });
      else {
        setTree((t) => moveNode(t, stepId, action));
        flash(stepId);
      }
      return;
    }
    if (action === "duplicate") {
      const res = duplicateNode(state.tree, stepId);
      if (res.node) {
        setState((s) => ({ ...s, tree: res.tree }));
        setSelected(res.node.id);
        flash(res.node.id);
      }
    }
  };

  const confirmPending = () => {
    const p = pending;
    setPending(null);
    if (!p) return;
    if (p.kind === "delete") {
      setTree((t) => removeNode(t, p.stepId).tree);
      if (selected && !findNode(removeNode(state.tree, p.stepId).tree, selected)) setSelected(null);
      toast("Step removed. Save to apply it.", { icon: "🗑️" });
    } else if (p.kind === "move") {
      setTree((t) => moveNode(t, p.stepId, p.dir));
      flash(p.stepId);
    } else if (p.kind === "leave" && p.reload) {
      load();
    } else if (p.kind === "leave") {
      setSavedJson(JSON.stringify(draft)); // disarm the guard
      router.push(p.href);
    }
  };

  const setStatus = async (next) => {
    setToggling(true);
    try {
      const res = await api(`/api/admin/marketing/automations/${id}/toggle`, { method: "POST", body: { status: next } });
      setServer((s) => ({ ...s, ...res.automation }));
      toast.success(next === "active" ? "The flow is live." : "Paused. Nobody new enters; people in the flow hold where they are.");
      setActivateOpen(false);
      refreshStats();
    } catch (err) {
      toast.error(err.message, { duration: 7000 });
      if (err.data?.issues?.length) setTab("flow");
    } finally {
      setToggling(false);
    }
  };

  const startActivation = async () => {
    if (!validation.ok) {
      toast.error(`Not ready yet: ${validation.errors[0]?.message}`);
      const first = validation.errors.find((e) => e.stepId);
      setTab("flow");
      if (first) {
        setSelected(first.stepId);
        flash(first.stepId);
      } else if (validation.errors.some((e) => e.field === "trigger")) setSelected("trigger");
      return;
    }
    if (dirty) {
      const ok = await save();
      if (!ok) return;
    }
    setActivateOpen(true);
  };

  const duplicateFlow = async () => {
    try {
      const res = await api("/api/admin/marketing/automations", { method: "POST", body: { duplicateOf: id } });
      toast.success("Copy created as a draft.");
      router.push(`/admin/marketing/automations/${res.automation._id}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const deleteFlow = async () => {
    try {
      await api(`/api/admin/marketing/automations/${id}`, { method: "DELETE" });
      toast.success("Flow deleted.");
      setSavedJson(JSON.stringify(draft));
      router.push("/admin/marketing/automations");
    } catch (err) {
      toast.error(err.message);
      setDeleteFlowOpen(false);
    }
  };

  if (loadError) {
    return (
      <div className="mk-page mka">
        <Notice
          tone="danger"
          title={loadError.status === 404 ? "This automation does not exist" : "Couldn't load this automation"}
          action={
            <Button size="sm" href="/admin/marketing/automations">
              Back to automations
            </Button>
          }
        >
          {loadError.status === 404 ? "It may have been deleted." : loadError.message}
        </Notice>
      </div>
    );
  }

  if (!state || !server) {
    return (
      <div className="mk-page mka" aria-busy="true">
        <Skeleton width={240} height={14} />
        <Skeleton width="40%" height={32} />
        <div className="mkf-canvas" style={{ display: "grid", placeItems: "center", gap: 18, padding: 40 }}>
          <Skeleton width={320} height={78} radius={12} />
          <Skeleton width={296} height={70} radius={12} />
          <Skeleton width={296} height={70} radius={12} />
        </div>
      </div>
    );
  }

  const selectedHit = selected && selected !== "trigger" ? findNode(state.tree, selected) : null;
  const selectedNode = selectedHit?.node || null;
  const emailNode = emailStepId ? findNode(state.tree, emailStepId)?.node : null;
  const stats = meta.stats || {};
  const errorSteps = validation.errors.filter((e) => e.stepId);
  const panelOpen = selected === "trigger" || Boolean(selectedNode);

  const panelTitle = selected === "trigger" ? "Trigger" : selectedNode ? `${STEP_META[selectedNode.type]?.label || "Step"} step` : "";
  const panelBody =
    selected === "trigger" ? (
      <TriggerPanel
        trigger={state.trigger}
        onChange={(t) => setState((s) => ({ ...s, trigger: t }))}
        issues={triggerIssues}
        tags={meta.tags}
        canEdit={canEdit}
        isLive={isLive}
      />
    ) : selectedNode ? (
      <StepPanel
        key={selectedNode.id}
        node={selectedNode}
        tree={state.tree}
        issues={validation.byStep[selectedNode.id]}
        stats={meta.stepStats[selectedNode.id]}
        canEdit={canEdit}
        lists={meta.lists}
        tags={meta.tags}
        onChange={(patch) => setTree((t) => updateNode(t, selectedNode.id, patch))}
        onDelete={() => onAction(selectedNode.id, "delete")}
        onEditEmail={() => setEmailStepId(selectedNode.id)}
      />
    ) : null;

  const panelFooter =
    selectedNode && meta.stepStats[selectedNode.id]?.now > 0 ? (
      <Button
        size="sm"
        icon={Users}
        onClick={() => {
          setFocusStepId(selectedNode.id);
          setTab("enrollments");
        }}
      >
        See the {meta.stepStats[selectedNode.id].now} {meta.stepStats[selectedNode.id].now === 1 ? "person" : "people"} here
      </Button>
    ) : null;

  return (
    <div className="mk-page mka">
      <PageHeader
        title={isLive ? "Edit Automation (live)" : "Edit Automation"}
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Automations", href: "/admin/marketing/automations" }, { label: server.name }]}
      />

      <div className="mkf-editor-head">
        <div className="mkf-editor-title">
          <input
            className="mkf-name-input"
            aria-label="Flow name"
            value={state.name}
            maxLength={120}
            disabled={!canEdit}
            placeholder="Untitled flow"
            onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))}
          />
          <div className="mkf-editor-meta">
            <StatusBadge status={status} />
            <div>
              {allNodes.length} step{allNodes.length === 1 ? "" : "s"} · {allNodes.filter((n) => n.type === "email").length} email
              {allNodes.filter((n) => n.type === "email").length === 1 ? "" : "s"}
            </div>
            <div>
              Saved <RelativeTime date={server.updatedAt} />
            </div>
            {dirty && <div className="mkf-dirty">Unsaved changes</div>}
          </div>
        </div>
        <div className="mkf-editor-actions">
          {canEdit && (
            <Button variant={isLive || !dirty ? "secondary" : "primary"} loading={saving} disabled={!dirty || saving} onClick={save} title="Save (Ctrl+S)">
              {dirty ? "Save" : "Saved"}
            </Button>
          )}
          {isLive ? (
            <Button loading={toggling} disabled={!(perms.edit || perms.publish)} onClick={() => setStatus("paused")}>
              Pause
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={toggling}
              disabled={!perms.publish || saving}
              title={!perms.publish ? "You need the marketing publish permission" : undefined}
              onClick={startActivation}
            >
              {status === "paused" ? "Resume" : dirty ? "Save & activate" : "Activate"}
            </Button>
          )}
          <Menu
            label="More flow actions"
            items={[
              { label: "Duplicate flow", icon: Copy, onClick: duplicateFlow, disabled: !perms.edit && !perms.publish },
              { label: "Reload", icon: RefreshCw, onClick: () => (dirty ? setPending({ kind: "leave", reload: true }) : load()) },
              { separator: true },
              {
                label: "Delete flow",
                icon: Trash2,
                tone: "danger",
                disabled: !perms.delete || isLive,
                title: isLive ? "Pause the flow before deleting it" : undefined,
                onClick: () => setDeleteFlowOpen(true),
              },
            ]}
          />
        </div>
      </div>

      <Tabs
        ariaLabel="Flow sections"
        value={tab}
        onChange={(v) => {
          setTab(v);
          if (v !== "enrollments") setFocusStepId(null);
        }}
        tabs={[
          { id: "flow", label: "Flow" },
          { id: "enrollments", label: "Enrollments", count: stats.enrolled || 0 },
          { id: "settings", label: "Settings" },
        ]}
      />

      {tab === "flow" && (
        <>
          <p className="mkf-strip-text" aria-label="Flow results">
            {formatNumber(stats.inFlow)} in flow now · {formatNumber(stats.enrolled)} enrolled · {formatNumber(stats.completed)} completed
            {stats.goal ? ` (${formatNumber(stats.goal)} ordered)` : ` · ${formatNumber(stats.exited)} exited`} · {formatNumber(stats.emailsSent)} emails sent
            {stats.queued ? ` (${formatNumber(stats.queued)} queued)` : ""}
            {stats.emailsSent ? ` · ${formatPercent(stats.openRate)} opened · ${formatPercent(stats.clickRate)} clicked` : ""}
          </p>

          {state.trigger?.type === "cart.abandoned" && <RecoveryWarning />}

          {(errorSteps.length > 0 || flowIssues.length > 0 || triggerIssues.length > 0) && (
            <div className="mkf-issuebar" role="status">
              <CircleAlert aria-hidden="true" />
              <strong>
                {validation.errors.length} thing{validation.errors.length === 1 ? "" : "s"} to finish before this flow can go live
              </strong>
              <div className="mkf-issuebar-list">
                {triggerIssues.length > 0 && (
                  <button type="button" className="mkf-issuebar-btn" onClick={() => setSelected("trigger")}>
                    Trigger
                  </button>
                )}
                {flowIssues.map((e) => (
                  <div key={e.message} className="mkf-issuebar-btn" style={{ cursor: "default" }}>
                    {e.message}
                  </div>
                ))}
                {[...new Set(errorSteps.map((e) => e.stepId))].slice(0, 8).map((sid) => {
                  const n = findNode(state.tree, sid)?.node;
                  if (!n) return null;
                  return (
                    <button
                      key={sid}
                      type="button"
                      className="mkf-issuebar-btn"
                      onClick={() => {
                        setSelected(sid);
                        flash(sid);
                      }}
                    >
                      {n.name || describeStep(n, { categoryLabel: sourceLabel, listName })}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mkf-workspace" data-panel={wide && panelOpen ? "open" : "closed"}>
            <div className="mkf-canvas" ref={canvasRef}>
              <div className="mkf-canvas-tools" role="toolbar" aria-label="Zoom">
                <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}>
                  <ZoomOut aria-hidden="true" />
                </button>
                <small aria-live="polite">{Math.round(zoom * 100)}%</small>
                <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.1).toFixed(2)))}>
                  <ZoomIn aria-hidden="true" />
                </button>
                <button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)}>
                  <Maximize2 aria-hidden="true" />
                </button>
              </div>
              <div className="mkf-stage" style={{ zoom }}>
                <FlowCanvas
                  tree={state.tree}
                  trigger={state.trigger}
                  selectedId={selected}
                  byStep={validation.byStep}
                  triggerIssues={triggerIssues}
                  stepStats={meta.stepStats}
                  stats={stats}
                  onSelect={setSelected}
                  onAdd={onAdd}
                  onAction={onAction}
                  canEdit={canEdit}
                  listName={listName}
                  flashId={flashId}
                />
              </div>
            </div>
            {wide && panelOpen && (
              <aside className="mkf-aside" aria-label={`${panelTitle} settings`}>
                <div className="mkf-aside-head">
                  {selected === "trigger" ? (
                    <div className="mkf-tile" data-tone="trigger" aria-hidden="true">
                      <Play />
                    </div>
                  ) : (
                    <StepTile type={selectedNode.type} />
                  )}
                  <div className="mkf-aside-title">{panelTitle}</div>
                  <button type="button" className="mk-iconbtn" aria-label="Close panel" onClick={() => setSelected(null)}>
                    <X aria-hidden="true" />
                  </button>
                </div>
                <div className="mkf-aside-body">{panelBody}</div>
                {panelFooter && <div className="mkf-aside-foot">{panelFooter}</div>}
              </aside>
            )}
          </div>
          {!wide && (
            <Drawer open={panelOpen} title={panelTitle} onClose={() => setSelected(null)} width={480} footer={panelFooter}>
              {panelBody}
            </Drawer>
          )}
        </>
      )}

      {tab === "enrollments" && (
        <EnrollmentsTab
          automation={server}
          steps={stepsFlat}
          lists={meta.lists}
          canPublish={perms.publish}
          canEdit={perms.edit}
          listName={listName}
          focusStepId={focusStepId}
          onClearFocus={() => setFocusStepId(null)}
          onChanged={refreshStats}
        />
      )}

      {tab === "settings" && <SettingsTab state={state} setState={setState} canEdit={canEdit} isLive={isLive} />}

      <EmailStepModal
        open={Boolean(emailNode)}
        node={emailNode}
        canEdit={canEdit}
        triggerType={state.trigger?.type}
        onClose={() => setEmailStepId(null)}
        onApply={(patch) => {
          setTree((t) => updateNode(t, emailNode.id, patch));
          setEmailStepId(null);
          setSelected(emailNode.id);
        }}
      />

      <ActivateDialog
        open={activateOpen}
        automation={{ ...server, emailCount: allNodes.filter((n) => n.type === "email").length, trigger: state.trigger, consentMode: state.consentMode }}
        busy={toggling}
        onConfirm={() => setStatus("active")}
        onCancel={() => setActivateOpen(false)}
      />

      <ConfirmDialog
        open={pending?.kind === "delete"}
        tone="danger"
        title={pending?.type === "condition" ? "Delete this split?" : "Delete this step?"}
        body={
          <>
            {pending?.type === "condition"
              ? `The split and the ${Math.max(0, (pending?.count || 1) - 1)} step${pending?.count - 1 === 1 ? "" : "s"} in its Yes and No paths are removed.`
              : "The step is removed and the steps after it move up."}
            {pending?.people > 0 &&
              ` ${pending.people} ${pending.people === 1 ? "person is" : "people are"} on ${pending.count > 1 ? "these steps" : "this step"} right now: when you save, they move on to the next step that remains, or leave the flow if nothing follows.`}{" "}
            Nothing changes until you save.
          </>
        }
        confirmLabel="Delete"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending?.kind === "move"}
        tone="primary"
        title="Move a step in a live flow?"
        body={`${pending?.people || 0} ${pending?.people === 1 ? "person is" : "people are"} in this flow. After you save, everyone continues from where they are, so the new order applies to the steps they have not reached yet.`}
        confirmLabel="Move step"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending?.kind === "leave"}
        tone="danger"
        title="Leave without saving?"
        body="Your changes to this flow will be lost."
        confirmLabel="Discard changes"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={deleteFlowOpen}
        tone="danger"
        title={`Delete “${server.name}”?`}
        body="The flow and everyone's progress through it are deleted. Emails it already sent stay in the email log. This cannot be undone."
        requireText="DELETE"
        confirmLabel="Delete flow"
        onConfirm={deleteFlow}
        onCancel={() => setDeleteFlowOpen(false)}
      />
    </div>
  );
}

