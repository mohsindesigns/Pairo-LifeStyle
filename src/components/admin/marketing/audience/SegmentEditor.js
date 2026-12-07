"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Save, Users } from "lucide-react";
import { Button, Field, Modal, Notice, Skeleton, StatusBadge, api, formatNumber, toast } from "@/components/admin/marketing/ui";
import SegmentRuleBuilder, { cleanRules, isComplete, newCondition } from "./SegmentRuleBuilder";
import { LIST_COLORS } from "./constants";
import { PreviewLink } from "@/components/ui/preview-panel";

/** Swatch picker for list / segment colours. */
export function ColorPicker({ value, onChange }) {
  return (
    <div className="mka-swatches" role="radiogroup" aria-label="Colour">
      {LIST_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} className="mka-swatch" style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

/** Debounced live preview of rules: count, subscribed count and a few matching contacts. */
function LivePreview({ rules, incomplete }) {
  const key = JSON.stringify(rules);
  const [res, setRes] = useState({ key: null, data: null, error: null });
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api("/api/admin/marketing/segments/preview", { method: "POST", body: { rules: JSON.parse(key), limit: 8 }, signal: ctrl.signal })
        .then((data) => setRes({ key, data, error: null }))
        .catch((err) => err?.name !== "AbortError" && setRes({ key, data: null, error: err.message }));
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key]);
  const stale = res.key !== key;
  const d = res.data;
  return (
    <div className="mka-preview mk-card" aria-live="polite">
      <div className="mk-card-head">
        <h2 className="mk-card-title">Matching contacts</h2>
        {stale && <span className="mk-muted">Updating…</span>}
      </div>
      <div className="mk-card-body mka-form">
        {res.error && !stale ? (
          <Notice tone="danger">{res.error}</Notice>
        ) : !d ? (
          <>
            <Skeleton width="50%" height={32} />
            <Skeleton width="70%" height={12} />
          </>
        ) : (
          <div className={stale ? "mka-stale" : undefined}>
            <div className="mka-preview-count">
              <span className="mka-preview-n">{formatNumber(d.count)}</span>
              <span className="mka-preview-l">contact{d.count === 1 ? "" : "s"} match right now</span>
            </div>
            <p className="mk-muted" style={{ margin: "4px 0 10px" }}>
              {formatNumber(d.subscribed)} subscribed (reachable by a normal campaign).
            </p>
            {d.sample?.length ? (
              <ul className="mka-preview-list">
                {d.sample.map((c) => (
                  <li key={c._id}>
                    <PreviewLink className="mk-link mk-truncate" href={`/admin/marketing/contacts/${c._id}`} title={c.email}>
                      {c.email}
                    </PreviewLink>
                    <StatusBadge status={c.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mk-muted" style={{ margin: 0 }}>
                <Users aria-hidden="true" style={{ width: 14, height: 14, verticalAlign: "-2px" }} /> Nobody matches yet. Contacts that match later join automatically.
              </p>
            )}
          </div>
        )}
        {incomplete > 0 && (
          <p className="mk-field-hint" style={{ margin: 0 }}>
            {incomplete} unfinished condition{incomplete === 1 ? " is" : "s are"} not counted.
          </p>
        )}
        <p className="mk-field-hint" style={{ margin: 0 }}>
          Segments update by themselves: campaigns always use whoever matches at send time.
        </p>
      </div>
    </div>
  );
}

/**
 * Create / edit a segment. segment: existing doc or null. onSaved(list).
 */
export default function SegmentEditor({ open, segment, onClose, onSaved, lists = [], tags = [] }) {
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setForm({
        name: segment?.name || "",
        description: segment?.description || "",
        color: segment?.color || LIST_COLORS[4],
        rules: segment?.rules?.conditions?.length ? segment.rules : { match: "all", conditions: [newCondition("source")] },
      });
      setErrors({});
      setShowErrors(false);
    }
  }
  if (!open || !form) return null;

  const cleaned = cleanRules(form.rules);
  const incomplete = (form.rules.conditions || []).filter((c) => !isComplete(c)).length;

  const save = async () => {
    const e = {};
    if (!form.name.trim()) e.name = "Give the segment a name.";
    if (!cleaned.conditions.length) e.rules = "Add at least one condition.";
    setShowErrors(true);
    if (incomplete) e.rules = "Finish or remove the highlighted conditions.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = { name: form.name.trim(), description: form.description, color: form.color, rules: cleaned };
      const r = segment?._id
        ? await api(`/api/admin/marketing/lists/${segment._id}`, { method: "PATCH", body })
        : await api("/api/admin/marketing/lists", { method: "POST", body: { ...body, type: "segment" } });
      toast.success(segment?._id ? "Segment saved." : "Segment created.");
      onSaved?.(r.list);
    } catch (err) {
      if (err.data?.field) setErrors({ [err.data.field]: err.message });
      else setErrors({ rules: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      closeOnBackdrop={false}
      title={segment?._id ? `Edit segment` : "New segment"}
      size="xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" icon={Save} loading={busy} onClick={save}>
            {segment?._id ? "Save segment" : "Create segment"}
          </Button>
        </>
      }
    >
      <div className="mka-builder">
        <div className="mka-form">
          <div className="mka-form-grid">
            <Field label="Name" required error={errors.name}>
              <input className="mk-input" value={form.name} maxLength={120} placeholder="e.g. Repeat buyers" onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name && e.target.value.trim()) setErrors({ ...errors, name: undefined }); }} data-autofocus />
            </Field>
            <Field label="Colour">
              <ColorPicker value={form.color} onChange={(color) => setForm({ ...form, color })} />
            </Field>
          </div>
          <Field label="Description" hint="Optional: what this segment is for.">
            <input className="mk-input" value={form.description} maxLength={500} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="mk-field">
            <span className="mk-label">Rules</span>
            <SegmentRuleBuilder value={form.rules} onChange={(rules) => setForm({ ...form, rules })} lists={lists} tags={tags} showErrors={showErrors} />
            {errors.rules && (
              <p className="mk-field-error" role="alert">
                {errors.rules}
              </p>
            )}
          </div>
        </div>
        <LivePreview rules={cleaned} incomplete={incomplete} />
      </div>
    </Modal>
  );
}
