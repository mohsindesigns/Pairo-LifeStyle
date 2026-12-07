"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleAlert, TriangleAlert, Info, Pencil, Trash2, Mail, Eye } from "lucide-react";
import { Field, Button, Toggle, api } from "@/components/admin/marketing/ui";
import { SOURCES, SOURCE_TYPES, CONTACT_STATUSES, CONTACT_STATUS_LABELS } from "@/lib/marketing/sources";
import {
  TRIGGERS,
  TRIGGER_TYPES,
  CONDITIONS,
  ACTIONS,
  WEEKDAYS,
  DEFAULT_TIMEZONE,
  computeWaitUntil,
  describeWait,
  emailHasContent,
} from "./flow-model";
import { TriggerIcon, COMMON_TIMEZONES } from "./meta";
import { RecoveryWarning } from "./shared";
import { emailsBefore } from "./tree-ops";
import Select from "@/components/ui/Select";
import ComboInput from "@/components/ui/ComboInput";
import TimePicker from "@/components/ui/TimePicker";

export function IssueList({ errors = [], warnings = [] }) {
  if (!errors.length && !warnings.length) return null;
  return (
    <div className="mkf-issue-list" role="status">
      {errors.map((m) => (
        <div key={`e-${m}`} className="mkf-issue">
          <CircleAlert aria-hidden="true" />
          {m}
        </div>
      ))}
      {warnings.map((m) => (
        <div key={`w-${m}`} className="mkf-issue" data-tone="warning">
          <TriangleAlert aria-hidden="true" />
          {m}
        </div>
      ))}
    </div>
  );
}

function TagInput({ value, onChange, tags, placeholder = "e.g. vip", id }) {
  return (
    <ComboInput
      className="mk-input"
      value={value || ""}
      maxLength={60}
      placeholder={placeholder}
      suggestions={(tags || []).slice(0, 200).map((t) => t.tag)}
      onChange={(e) => onChange(e.target.value)}
      id={id}
    />
  );
}

function ListSelect({ value, onChange, lists, staticOnly = false, id }) {
  const options = (lists || []).filter((l) => !staticOnly || l.type !== "segment");
  return (
    <Select className="mk-select" value={value || ""} onChange={(e) => onChange(e.target.value)} id={id}>
      <option value="">Choose a {staticOnly ? "list" : "list or segment"}…</option>
      {options.map((l) => (
        <option key={l._id} value={l._id}>
          {l.name}
          {l.type === "segment" ? " (segment)" : ""}
        </option>
      ))}
    </Select>
  );
}

// ───────────────────────── trigger ─────────────────────────

export function TriggerPanel({ trigger, onChange, issues, tags, canEdit, isLive }) {
  const t = trigger || { type: null, config: {} };
  const c = t.config || {};
  const setType = (type) => {
    if (type === t.type) return;
    const config = {};
    if (["contact.created", "contact.subscribed", "source.added"].includes(type)) config.categories = [];
    if (type === "order.placed") config.firstOrderOnly = false;
    if (type === "inactivity") config.days = 60;
    if (type === "tag.added") config.tag = "";
    onChange({ type, config });
  };
  const setConfig = (patch) => onChange({ ...t, config: { ...c, ...patch } });
  const cats = Array.isArray(c.categories) ? c.categories : [];
  const toggleCat = (type) => setConfig({ categories: cats.includes(type) ? cats.filter((x) => x !== type) : [...cats, type] });
  const filters = TRIGGERS[t.type]?.filters || [];

  return (
    <div className="mkf-form">
      {isLive && (
        <div className="mkf-preview-note">
          <Info aria-hidden="true" />
          This flow is live. A new trigger only affects people who enter from now on.
        </div>
      )}
      <IssueList errors={issues} />
      <div className="mkf-section-label">Starts when someone…</div>
      <div className="mkf-choices" role="radiogroup" aria-label="Trigger">
        {TRIGGER_TYPES.map((type) => {
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={t.type === type}
              className="mkf-choice"
              disabled={!canEdit}
              onClick={() => setType(type)}
            >
              <div className="mkf-tile" data-tone={t.type === type ? "email" : "exit"} aria-hidden="true">
                <TriggerIcon type={type} />
              </div>
              <div>
                <strong>{TRIGGERS[type].label}</strong>
                <small>{TRIGGERS[type].description}</small>
              </div>
            </button>
          );
        })}
      </div>

      {filters.includes("categories") && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="mkf-section-label" style={{ marginBottom: 8 }}>
            {t.type === "source.added" ? "Which categories?" : "Only from these categories (optional)"}
          </legend>
          <div className="mkf-checks">
            {SOURCE_TYPES.map((type) => (
              <label key={type} className="mkf-check">
                <input type="checkbox" checked={cats.includes(type)} disabled={!canEdit} onChange={() => toggleCat(type)} />
                <div>{SOURCES[type].label}</div>
              </label>
            ))}
          </div>
          <div className="mkf-help" style={{ marginTop: 6 }}>
            {cats.length ? `Only ${cats.length === 1 ? "this category" : "these categories"} start the flow.` : "None ticked: every category starts the flow."}
          </div>
        </fieldset>
      )}
      {filters.includes("firstOrderOnly") && (
        <div className="mk-row" style={{ justifyContent: "space-between" }}>
          <div>
            <strong style={{ color: "var(--mk-ink)" }}>First order only</strong>
            <div className="mkf-help">Off: every order starts the flow (when re-entry allows it).</div>
          </div>
          <Toggle checked={Boolean(c.firstOrderOnly)} disabled={!canEdit} label="First order only" onChange={(v) => setConfig({ firstOrderOnly: v })} />
        </div>
      )}
      {filters.includes("tag") && (
        <Field label="Tag" required hint="Tags are not case-sensitive (they are stored in lowercase).">
          <TagInput value={c.tag} tags={tags} id="mkf-trigger-tag" onChange={(v) => setConfig({ tag: v })} />
        </Field>
      )}
      {filters.includes("days") && (
        <Field label="Days without an order" required hint="Checked once a day. Each buyer enters at most once per quiet spell. On first activation, everyone who already matches enters.">
          <input
            className="mk-input"
            type="number"
            min={1}
            max={3650}
            inputMode="numeric"
            value={c.days ?? ""}
            disabled={!canEdit}
            onChange={(e) => setConfig({ days: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </Field>
      )}
      {t.type === "cart.abandoned" && <RecoveryWarning />}
      {t.type === "manual" && (
        <div className="mkf-preview-note">
          <Info aria-hidden="true" />
          Activate the flow, then use “Enrol people” on the Enrollments tab to add a list or a segment.
        </div>
      )}
      {t.type === "cart.abandoned" && (
        <div className="mkf-help">
          Use <code>{"{{cart_url}}"}</code> as a button link to send people back to checkout, and <code>{"{{cart_total}}"}</code> for the cart value.
        </div>
      )}
    </div>
  );
}

// ───────────────────────── steps ─────────────────────────

function NameField({ node, onChange, canEdit }) {
  return (
    <Field label="Step label" hint="Optional, shown on the canvas and in reports.">
      <input
        className="mk-input"
        value={node.name || ""}
        maxLength={120}
        disabled={!canEdit}
        placeholder={node.type === "email" ? "e.g. Welcome" : "Optional"}
        onChange={(e) => onChange({ name: e.target.value })}
      />
    </Field>
  );
}

function WaitPanel({ node, setConfig, canEdit }) {
  const c = node.config || {};
  const mode = c.mode === "until" ? "until" : "duration";
  const [openedAt] = useState(() => Date.now());
  const preview = useMemo(() => {
    try {
      const until = computeWaitUntil(node.config || {}, new Date(openedAt));
      return until.getTime() > openedAt + 1000 ? until : null;
    } catch {
      return null;
    }
  }, [node.config, openedAt]);
  const days = Array.isArray(c.weekdays) ? c.weekdays : [];
  return (
    <>
      <div className="mk-seg" role="group" aria-label="Wait type">
        <button type="button" className="mk-seg-btn" aria-pressed={mode === "duration"} disabled={!canEdit} onClick={() => setConfig({ mode: "duration", amount: c.amount || 1, unit: c.unit || "days" }, true)}>
          For a time
        </button>
        <button
          type="button"
          className="mk-seg-btn"
          aria-pressed={mode === "until"}
          disabled={!canEdit}
          onClick={() => setConfig({ mode: "until", weekdays: c.weekdays?.length ? c.weekdays : [1, 2, 3, 4, 5], time: c.time || "10:00", timezone: c.timezone || DEFAULT_TIMEZONE }, true)}
        >
          Until a day & time
        </button>
      </div>
      {mode === "duration" ? (
        <div className="mkf-inline">
          <Field label="Wait for" required>
            <input
              className="mk-input"
              type="number"
              min={1}
              inputMode="numeric"
              disabled={!canEdit}
              value={c.amount ?? ""}
              onChange={(e) => setConfig({ amount: e.target.value === "" ? null : Number(e.target.value) })}
            />
          </Field>
          <Field label="Unit">
            <Select className="mk-select" value={c.unit || "days"} disabled={!canEdit} onChange={(e) => setConfig({ unit: e.target.value })}>
              <option value="minutes">Minutes</option>
              <option value="hours">Hours</option>
              <option value="days">Days</option>
            </Select>
          </Field>
        </div>
      ) : (
        <>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="mkf-section-label" style={{ marginBottom: 8 }}>
              On these days
            </legend>
            <div className="mkf-days">
              {WEEKDAYS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  className="mkf-day"
                  aria-pressed={days.includes(i)}
                  disabled={!canEdit}
                  onClick={() => setConfig({ weekdays: days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort() })}
                >
                  {d}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="mkf-inline">
            <Field label="At" required>
              <TimePicker className="mk-input" value={c.time || ""} disabled={!canEdit} onChange={(e) => setConfig({ time: e.target.value })} />
            </Field>
            <Field label="Time zone">
              <Select className="mk-select" value={c.timezone || DEFAULT_TIMEZONE} disabled={!canEdit} onChange={(e) => setConfig({ timezone: e.target.value })}>
                {[...new Set([...COMMON_TIMEZONES, c.timezone || DEFAULT_TIMEZONE])].map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </>
      )}
      <div className="mkf-preview-note">
        <Info aria-hidden="true" />
        <div>
          {describeWait(c)}.{" "}
          {preview
            ? `Someone reaching this step now would continue ${preview.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} (your time).`
            : "Set the wait to see when people continue."}{" "}
          Changing a wait does not move people who are already waiting.
        </div>
      </div>
    </>
  );
}

function ConditionPanel({ node, setConfig, canEdit, lists, tags, tree }) {
  const c = node.config || {};
  const def = CONDITIONS[c.kind];
  const emails = useMemo(() => emailsBefore(tree, node.id), [tree, node.id]);
  return (
    <>
      <Field label="Check whether the person…" required>
        <Select className="mk-select" value={c.kind || ""} disabled={!canEdit} onChange={(e) => setConfig({ kind: e.target.value, value: "", emailStepId: null }, true)}>
          <option value="">Choose…</option>
          {Object.entries(CONDITIONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </Field>
      {def?.needsEmail && (
        <Field label="Which email" hint="People who opened (or clicked) go down Yes.">
          <Select className="mk-select" value={c.emailStepId || ""} disabled={!canEdit} onChange={(e) => setConfig({ emailStepId: e.target.value || null })}>
            <option value="">The previous email on this path</option>
            {emails.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name || e.config?.subject || "Untitled email"}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {def?.needsValue === "tag" && (
        <Field label="Tag" required>
          <TagInput value={c.value} tags={tags} id={`mkf-cond-tag-${node.id}`} onChange={(v) => setConfig({ value: v })} />
        </Field>
      )}
      {def?.needsValue === "category" && (
        <Field label="Category" required>
          <Select className="mk-select" value={c.value || ""} disabled={!canEdit} onChange={(e) => setConfig({ value: e.target.value })}>
            <option value="">Choose a category…</option>
            {SOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {SOURCES[t].label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {def?.needsValue === "list" && (
        <Field label="List or segment" required hint={lists?.length ? undefined : "No lists yet: create one under Lists & segments."}>
          <ListSelect value={c.value} lists={lists} onChange={(v) => setConfig({ value: v })} />
        </Field>
      )}
      {def?.needsValue === "status" && (
        <Field label="Status" required>
          <Select className="mk-select" value={c.value || ""} disabled={!canEdit} onChange={(e) => setConfig({ value: e.target.value })}>
            <option value="">Choose a status…</option>
            {CONTACT_STATUSES.filter((s) => s === "subscribed" || s === "not_subscribed").map((s) => (
              <option key={s} value={s}>
                {CONTACT_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="mkf-preview-note">
        <Info aria-hidden="true" />
        <div>
          The check runs the moment someone reaches it. Yes and No each continue on their own path; add steps under each one on the
          canvas. Unsubscribed people always leave the flow before any email.
        </div>
      </div>
    </>
  );
}

function ActionPanel({ node, setConfig, canEdit, lists, tags }) {
  const c = node.config || {};
  const def = ACTIONS[c.action];
  return (
    <>
      <Field label="Action" required>
        <Select className="mk-select" value={c.action || ""} disabled={!canEdit} onChange={(e) => setConfig({ action: e.target.value, value: "" }, true)}>
          <option value="">Choose…</option>
          {Object.entries(ACTIONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </Field>
      {def?.needsValue === "tag" && (
        <Field label="Tag" required hint="Adding a tag can start other flows that use “Gets a tag”.">
          <TagInput value={c.value} tags={tags} id={`mkf-act-tag-${node.id}`} onChange={(v) => setConfig({ value: v })} />
        </Field>
      )}
      {def?.needsValue === "list" && (
        <Field label="List" required hint="Static lists only: segments fill themselves from their rules.">
          <ListSelect value={c.value} lists={lists} staticOnly onChange={(v) => setConfig({ value: v })} />
        </Field>
      )}
    </>
  );
}

function EmailPanel({ node, onEditEmail, canEdit, stats }) {
  const c = node.config || {};
  const [preview, setPreview] = useState({ html: "", error: "", key: "" });
  const key = JSON.stringify([c.blocks, c.design, c.subject, c.preheader]);
  useEffect(() => {
    if (!emailHasContent(c)) return undefined;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api("/api/admin/marketing/render", { method: "POST", body: { blocks: c.blocks || [], design: c.design || {}, subject: c.subject || "", preheader: c.preheader || "" }, signal: ctrl.signal })
        .then((res) => setPreview({ html: res?.html || "", error: "", key }))
        .catch((err) => err?.name !== "AbortError" && setPreview({ html: "", error: err.message, key }));
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const has = emailHasContent(c);
  return (
    <>
      <div className="mkf-email-summary">
        <div className="mkf-section-label">Subject</div>
        <div className="mkf-email-subject">{c.subject || "No subject yet"}</div>
        {c.preheader && <div className="mkf-email-pre">{c.preheader}</div>}
        <div className="mkf-help">{has ? `${(c.blocks || []).filter((b) => b.type !== "footer").length} content blocks` : "No content yet"}</div>
      </div>
      <Button variant="primary" icon={canEdit ? Pencil : Eye} onClick={onEditEmail} block>
        {canEdit ? (has ? "Edit email" : "Design email") : "View email"}
      </Button>
      {stats?.sent > 0 && (
        <div className="mkf-help">
          {stats.sent} sent from this step
          {stats.queued ? `, ${stats.queued} queued` : ""}
          {stats.failed ? `, ${stats.failed} failed or skipped` : ""}.
        </div>
      )}
      {has && (
        <div>
          <div className="mkf-section-label" style={{ marginBottom: 6 }}>
            Preview
          </div>
          {preview.html && preview.key === key ? (
            <div className="mkf-email-frame">
              <iframe title="Email preview (scaled)" srcDoc={preview.html} sandbox="" loading="lazy" tabIndex={-1} />
            </div>
          ) : preview.error ? (
            <div className="mkf-issue">
              <CircleAlert aria-hidden="true" />
              {preview.error}
            </div>
          ) : (
            <div className="mkf-email-frame" role="status" style={{ display: "grid", placeItems: "center", alignContent: "center", gap: 6, color: "var(--mk-muted)", fontSize: 12 }}>
              <Mail aria-hidden="true" />
              <div>Loading preview…</div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** The side-panel body for one step. */
export function StepPanel({ node, onChange, onDelete, onEditEmail, issues, canEdit, lists, tags, tree, stats }) {
  const setConfig = (patch, replace = false) => onChange({ config: replace ? { ...patch } : { ...(node.config || {}), ...patch } });
  return (
    <div className="mkf-form">
      <IssueList errors={issues?.errors} warnings={issues?.warnings} />
      {node.type === "email" && <EmailPanel node={node} onEditEmail={onEditEmail} canEdit={canEdit} stats={stats} />}
      {node.type === "wait" && <WaitPanel node={node} setConfig={setConfig} canEdit={canEdit} />}
      {node.type === "condition" && <ConditionPanel node={node} setConfig={setConfig} canEdit={canEdit} lists={lists} tags={tags} tree={tree} />}
      {node.type === "action" && <ActionPanel node={node} setConfig={setConfig} canEdit={canEdit} lists={lists} tags={tags} />}
      {node.type === "exit" && (
        <div className="mkf-preview-note">
          <Info aria-hidden="true" />
          People who reach this step leave the flow. Nothing after it runs.
        </div>
      )}
      <NameField node={node} onChange={onChange} canEdit={canEdit} />
      {canEdit && (
        <div>
          <Button variant="ghost" icon={Trash2} onClick={onDelete} style={{ color: "var(--mk-danger-ink)" }}>
            {node.type === "condition" ? "Delete split and its paths" : "Delete step"}
          </Button>
        </div>
      )}
    </div>
  );
}
