"use client";

import { Fragment, useId, useRef, useState, useEffect } from "react";
import {
  Plus,
  CircleAlert,
  TriangleAlert,
  Users,
  Send,
  MailOpen,
  MousePointerClick,
  Check,
  X,
  Flag,
  ChevronUp,
  ChevronDown,
  Copy,
  Trash2,
  Pencil,
  Hourglass,
  UserCheck,
  LogOut,
} from "lucide-react";
import { formatNumber, formatPercent } from "@/components/admin/marketing/ui";
import { describeStep, describeTrigger, STEP_TYPES, TRIGGERS } from "./flow-model";
import { STEP_META, TriggerIcon } from "./meta";
import { moveOptions } from "./tree-ops";
import { Menu, StepTile, useDismiss, menuKeys } from "./shared";
import { sourceLabel } from "@/lib/marketing/sources";

const ADD_ORDER = ["email", "wait", "condition", "action", "exit"];

function AddButton({ seqPath, index, atEnd, onAdd, disabled, label }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuId = useId();
  useDismiss(open, ref, () => setOpen(false));
  useEffect(() => {
    if (open) requestAnimationFrame(() => ref.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus());
  }, [open]);
  if (disabled) return null;
  return (
    <div ref={ref} style={{ position: "relative", zIndex: open ? 40 : 2, margin: "auto 0" }}>
      <button
        type="button"
        className="mkf-add"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Plus aria-hidden="true" />
      </button>
      {open && (
        <div className="mkf-addmenu" role="menu" id={menuId} aria-label="Add a step" onKeyDown={menuKeys}>
          {ADD_ORDER.map((type) => {
            const meta = STEP_META[type];
            const blocked = type === "exit" && !atEnd;
            return (
              <button
                key={type}
                type="button"
                role="menuitem"
                className="mkf-addmenu-item"
                disabled={blocked}
                title={blocked ? "An exit can only end a path" : undefined}
                onClick={() => {
                  setOpen(false);
                  onAdd(seqPath, index, type);
                }}
              >
                <StepTile type={type} />
                <div>
                  <strong>{meta.label}</strong>
                  <small>{type === "condition" && !atEnd ? "Split here; the steps below move into Yes" : STEP_TYPES[type].description}</small>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Connector({ seqPath, index, atEnd, onAdd, canEdit, short }) {
  return (
    <div className={`mkf-conn${short ? " mkf-conn--short" : ""}`}>
      {!short && <AddButton seqPath={seqPath} index={index} atEnd={atEnd} onAdd={onAdd} disabled={!canEdit} label={`Add a step here (position ${index + 1})`} />}
    </div>
  );
}

function Chip({ icon: Icon, children, live, tone, title }) {
  return (
    <div className="mkf-chip" data-live={live ? "true" : undefined} data-tone={tone} title={title}>
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </div>
  );
}

function StepStats({ node, s }) {
  if (!s) return null;
  const chips = [];
  if (s.now > 0) {
    chips.push(
      <Chip key="now" icon={node.type === "wait" ? Hourglass : Users} live title="People on this step right now">
        <b>{formatNumber(s.now)}</b> {node.type === "wait" ? "waiting" : "here now"}
      </Chip>
    );
  }
  if (node.type === "email" && (s.total || s.sent)) {
    chips.push(
      <Chip key="sent" icon={Send} title={s.queued ? `${formatNumber(s.queued)} still queued` : undefined}>
        <b>{formatNumber(s.sent)}</b> sent
      </Chip>,
      <Chip key="open" icon={MailOpen}>
        <b>{s.sent ? formatPercent(s.openRate) : "–"}</b> open
      </Chip>,
      <Chip key="click" icon={MousePointerClick}>
        <b>{s.sent ? formatPercent(s.clickRate) : "–"}</b> click
      </Chip>
    );
  }
  if (node.type === "condition" && (s.yes || s.no)) {
    chips.push(
      <Chip key="yes" icon={Check} tone="yes">
        <b>{formatNumber(s.yes)}</b> yes
      </Chip>,
      <Chip key="no" icon={X} tone="no">
        <b>{formatNumber(s.no)}</b> no
      </Chip>
    );
  }
  if (node.type === "action" && s.passed) {
    chips.push(
      <Chip key="done" icon={UserCheck}>
        <b>{formatNumber(s.passed)}</b> done
      </Chip>
    );
  }
  if (node.type === "exit" && s.passed) {
    chips.push(
      <Chip key="exit" icon={LogOut}>
        <b>{formatNumber(s.passed)}</b> exited
      </Chip>
    );
  }
  if (node.type === "wait" && !s.now && s.passed) {
    chips.push(
      <Chip key="waited" icon={Hourglass}>
        <b>{formatNumber(s.passed)}</b> waited
      </Chip>
    );
  }
  if (!chips.length) return null;
  return <div className="mkf-card-stats">{chips}</div>;
}

function StepCard({ node, selected, issues, stats, onSelect, onAction, canEdit, tree, listName, flash }) {
  const meta = STEP_META[node.type] || STEP_META.exit;
  const errors = issues?.errors || [];
  const warnings = issues?.warnings || [];
  const moves = moveOptions(tree, node.id);
  const desc = describeStep(node, { categoryLabel: sourceLabel, listName });
  const title = node.name || (node.type === "email" ? node.config?.subject || "Untitled email" : desc);
  const sub = node.type === "email" ? (node.name ? node.config?.subject || "No subject yet" : node.config?.preheader || "") : node.name ? desc : "";
  return (
    <div className="mkf-card" data-step-id={node.id} data-selected={selected ? "true" : undefined} data-invalid={errors.length ? "true" : undefined} data-flash={flash ? "true" : undefined}>
      <button type="button" className="mkf-card-hit" onClick={() => onSelect(node.id)} aria-label={`${meta.label}: ${title}${errors.length ? `. ${errors.length} to fix` : ""}`}>
        <StepTile type={node.type} />
        <div className="mkf-card-text">
          <div className="mkf-eyebrow">
            {meta.label}
            {errors.length > 0 && (
              <div className="mkf-badge-err" title={errors.join("\n")}>
                <CircleAlert aria-hidden="true" />
                {errors.length === 1 ? "Needs attention" : `${errors.length} to fix`}
              </div>
            )}
            {!errors.length && warnings.length > 0 && (
              <div className="mkf-badge-err mkf-badge-warn" title={warnings.join("\n")}>
                <TriangleAlert aria-hidden="true" />
                Tip
              </div>
            )}
          </div>
          <div className="mkf-card-title">{title}</div>
          {sub && <div className="mkf-card-desc">{sub}</div>}
        </div>
      </button>
      {canEdit && (
        <div className="mkf-card-menu">
          <Menu
            label={`Actions for this ${meta.label.toLowerCase()} step`}
            items={[
              { label: node.type === "email" ? "Edit email" : "Edit", icon: Pencil, onClick: () => onAction(node.id, "edit") },
              { label: "Move up", icon: ChevronUp, disabled: !moves.up, onClick: () => onAction(node.id, "up") },
              { label: "Move down", icon: ChevronDown, disabled: !moves.down, onClick: () => onAction(node.id, "down") },
              node.type !== "condition" && node.type !== "exit" ? { label: "Duplicate", icon: Copy, onClick: () => onAction(node.id, "duplicate") } : null,
              { separator: true },
              { label: node.type === "condition" ? "Delete split and its paths" : "Delete step", icon: Trash2, tone: "danger", onClick: () => onAction(node.id, "delete") },
            ]}
          />
        </div>
      )}
      <StepStats node={node} s={stats} />
    </div>
  );
}

function EndMarker({ label = "End of flow" }) {
  return (
    <div className="mkf-end">
      <Flag aria-hidden="true" />
      {label}
    </div>
  );
}

function Sequence({ nodes, seqPath, ctx, branch }) {
  const last = nodes[nodes.length - 1];
  const ended = last && (last.type === "condition" || last.type === "exit");
  return (
    <div className="mkf-seq">
      <Connector seqPath={seqPath} index={0} atEnd={nodes.length === 0} onAdd={ctx.onAdd} canEdit={ctx.canEdit} short={branch && !ctx.canEdit} />
      {nodes.map((n, i) => (
        <Fragment key={n.id}>
          <StepCard
            node={n}
            tree={ctx.tree}
            selected={ctx.selectedId === n.id}
            flash={ctx.flashId === n.id}
            issues={ctx.byStep[n.id]}
            stats={ctx.stepStats[n.id]}
            onSelect={ctx.onSelect}
            onAction={ctx.onAction}
            canEdit={ctx.canEdit}
            listName={ctx.listName}
          />
          {n.type === "condition" ? (
            <div className="mkf-split">
              <div className="mkf-split-stem" />
              <div className="mkf-branches">
                {["yes", "no"].map((b) => (
                  <div key={b} className={`mkf-branch mkf-branch--${b}`}>
                    <div className="mkf-branch-stem" />
                    <div className="mkf-branch-label">
                      {b === "yes" ? <Check aria-hidden="true" style={{ width: 13, height: 13 }} /> : <X aria-hidden="true" style={{ width: 13, height: 13 }} />}
                      {b === "yes" ? "Yes" : "No"}
                      {(ctx.stepStats[n.id]?.[b] || 0) > 0 && <small>{formatNumber(ctx.stepStats[n.id][b])}</small>}
                    </div>
                    <Sequence nodes={n[b] || []} seqPath={[...seqPath, i, b]} ctx={ctx} branch />
                  </div>
                ))}
              </div>
            </div>
          ) : n.type === "exit" ? null : (
            <Connector seqPath={seqPath} index={i + 1} atEnd={i === nodes.length - 1} onAdd={ctx.onAdd} canEdit={ctx.canEdit} />
          )}
        </Fragment>
      ))}
      {!ended && <EndMarker label={branch ? "End of path" : "End of flow"} />}
    </div>
  );
}

export function TriggerCard({ trigger, selected, issues, stats, onSelect }) {
  const def = TRIGGERS[trigger?.type];
  const summary = describeTrigger(trigger, { categoryLabel: sourceLabel });
  return (
    <div className="mkf-card mkf-trigger" data-selected={selected ? "true" : undefined} data-invalid={issues?.length ? "true" : undefined}>
      <button type="button" className="mkf-card-hit" onClick={onSelect} aria-label={`Trigger: ${summary}${issues?.length ? ". Needs attention" : ""}`}>
        <div className="mkf-tile" data-tone="trigger" aria-hidden="true">
          <TriggerIcon type={trigger?.type} />
        </div>
        <div className="mkf-card-text">
          <div className="mkf-eyebrow">
            Trigger
            {issues?.length > 0 && (
              <div className="mkf-badge-err" title={issues.join("\n")}>
                <CircleAlert aria-hidden="true" />
                Needs attention
              </div>
            )}
          </div>
          <div className="mkf-card-title">{def ? summary : "Choose what starts this flow"}</div>
          <div className="mkf-card-desc">{def ? def.description : "Click to pick a trigger: a subscription, an order, an abandoned checkout and more."}</div>
        </div>
      </button>
      {stats && stats.enrolled > 0 && (
        <div className="mkf-card-stats">
          <Chip icon={Users}>
            <b>{formatNumber(stats.enrolled)}</b> enrolled
          </Chip>
          {stats.inFlow > 0 && (
            <Chip icon={Users} live>
              <b>{formatNumber(stats.inFlow)}</b> in flow
            </Chip>
          )}
          {stats.completed > 0 && (
            <Chip icon={Check}>
              <b>{formatNumber(stats.completed)}</b> completed
            </Chip>
          )}
        </div>
      )}
    </div>
  );
}

/** The vertical flow: trigger card, then the steps with + connectors and Yes/No branches. */
export default function FlowCanvas({ tree, trigger, selectedId, byStep, triggerIssues, stepStats, stats, onSelect, onAdd, onAction, canEdit, listName, flashId }) {
  const ctx = { tree, selectedId, byStep: byStep || {}, stepStats: stepStats || {}, onSelect, onAdd, onAction, canEdit, listName, flashId };
  return (
    <div className="mkf-seq">
      <TriggerCard trigger={trigger} selected={selectedId === "trigger"} issues={triggerIssues} stats={stats} onSelect={() => onSelect("trigger")} />
      {tree.length === 0 && !canEdit ? (
        <>
          <div className="mkf-conn mkf-conn--short" />
          <EndMarker label="No steps yet" />
        </>
      ) : (
        <Sequence nodes={tree} seqPath={[]} ctx={ctx} />
      )}
    </div>
  );
}
