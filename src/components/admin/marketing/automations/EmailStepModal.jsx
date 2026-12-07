"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { LayoutTemplate } from "lucide-react";
import { Modal, Field, Button, ConfirmDialog, Skeleton, api, toast } from "@/components/admin/marketing/ui";
import { emailHasContent } from "./flow-model";
import { IssueList } from "./StepPanels";

const EmailBuilder = dynamic(() => import("../builder/EmailBuilder"), {
  ssr: false,
  loading: () => (
    <div style={{ padding: 16 }} aria-busy="true">
      <Skeleton height={420} radius={10} />
    </div>
  ),
});

const SUBJECT_MAX = 200;
const FLOW_TAGS = {
  "cart.abandoned": ["{{cart_url}}", "{{cart_total}}"],
  "order.placed": ["{{order_number}}", "{{order_total}}"],
};

function TemplatePicker({ onPick, disabled }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || list) return;
    api("/api/admin/marketing/templates", { query: { kind: "all", category: "automation" } })
      .then((res) => setList(res.templates || []))
      .catch((err) => setError(err.message));
  }, [open, list]);
  return (
    <>
      <Button size="sm" icon={LayoutTemplate} onClick={() => setOpen(true)} disabled={disabled}>
        Start from a template
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Choose a template" size="md">
        {error && <div className="mkf-issue">{error}</div>}
        {!list && !error && <Skeleton height={160} />}
        {list && (
          <div className="mkf-choices">
            {list.map((t) => (
              <button
                key={t._id}
                type="button"
                className="mkf-choice"
                onClick={() => {
                  setOpen(false);
                  onPick(t);
                }}
              >
                <div className="mkf-tile" data-tone="email" aria-hidden="true">
                  <LayoutTemplate />
                </div>
                <div>
                  <strong>{t.name}</strong>
                  <small>{t.description || t.subject || (t.isStarter ? "Starter template" : "Your template")}</small>
                </div>
              </button>
            ))}
            {!list.length && <div className="mkf-help">No templates yet. Create one under Templates.</div>}
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * Large modal with subject, preview text and the drag-and-drop EmailBuilder for one email step.
 * Changes stay local until "Apply"; the flow itself is saved with the editor's Save button.
 */
export default function EmailStepModal({ open, node, onClose, onApply, canEdit, triggerType }) {
  const initial = useMemo(
    () => ({
      name: node?.name || "",
      subject: node?.config?.subject || "",
      preheader: node?.config?.preheader || "",
      blocks: Array.isArray(node?.config?.blocks) ? node.config.blocks : [],
      design: node?.config?.design || {},
    }),
    [node]
  );
  const [draft, setDraft] = useState(initial);
  const [seen, setSeen] = useState(node?.id);
  const [confirmClose, setConfirmClose] = useState(false);
  const [replaceWith, setReplaceWith] = useState(null);
  const [touched, setTouched] = useState(false);
  const subjectRef = useRef(null);
  if (node?.id !== seen) {
    setSeen(node?.id);
    setDraft(initial);
    setTouched(false);
  }
  const changed = JSON.stringify(draft) !== JSON.stringify(initial);
  const errors = [];
  if (touched && !draft.subject.trim()) errors.push("Add a subject line.");
  if (draft.subject.length > SUBJECT_MAX) errors.push(`Keep the subject under ${SUBJECT_MAX} characters.`);
  if (touched && !emailHasContent({ blocks: draft.blocks })) errors.push("The email has no content yet: add blocks from the library.");

  const insertTag = (tag) => {
    const el = subjectRef.current;
    const v = draft.subject;
    const at = el && typeof el.selectionStart === "number" ? el.selectionStart : v.length;
    setDraft((d) => ({ ...d, subject: `${v.slice(0, at)}${tag}${v.slice(at)}` }));
    requestAnimationFrame(() => el?.focus());
  };

  const apply = () => {
    setTouched(true);
    if (draft.subject.length > SUBJECT_MAX) return;
    onApply({
      name: draft.name.trim(),
      config: { ...(node?.config || {}), subject: draft.subject.trim(), preheader: draft.preheader.trim(), blocks: draft.blocks, design: draft.design },
    });
    if (!draft.subject.trim() || !emailHasContent({ blocks: draft.blocks })) {
      toast("Saved as unfinished: the step is marked until it has a subject and content.", { icon: "✏️" });
    }
  };

  const requestClose = () => {
    if (canEdit && changed) setConfirmClose(true);
    else onClose();
  };

  const useTemplate = (t) => {
    const next = { ...draft, blocks: t.blocks || [], design: t.design || {}, subject: draft.subject || t.subject || "", preheader: draft.preheader || t.preheader || "" };
    if (emailHasContent({ blocks: draft.blocks })) setReplaceWith(next);
    else setDraft(next);
  };

  const flowTags = FLOW_TAGS[triggerType] || [];

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        closeOnBackdrop={false}
        size="xl"
        title={canEdit ? "Edit email" : "View email"}
        footer={
          canEdit ? (
            <>
              <Button onClick={requestClose}>Cancel</Button>
              <Button variant="primary" onClick={apply}>
                Apply to flow
              </Button>
            </>
          ) : (
            <Button onClick={onClose}>Close</Button>
          )
        }
      >
        <div className="mkf-email-modal">
          <div className="mkf-email-fields">
            <Field label="Subject" required hint={<span className="mkf-count" data-over={draft.subject.length > SUBJECT_MAX}>{draft.subject.length}/{SUBJECT_MAX}</span>}>
              <input
                ref={subjectRef}
                className="mk-input"
                value={draft.subject}
                disabled={!canEdit}
                maxLength={300}
                placeholder="e.g. Welcome to PAIRO Lifestyle"
                data-autofocus
                onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
                onBlur={() => setTouched(true)}
              />
            </Field>
            <Field label="Preview text" hint="Shown after the subject in most inboxes.">
              <input
                className="mk-input"
                value={draft.preheader}
                disabled={!canEdit}
                maxLength={300}
                placeholder="A short line that adds to the subject"
                onChange={(e) => setDraft((d) => ({ ...d, preheader: e.target.value }))}
              />
            </Field>
            <Field label="Step label" hint="Optional, for the canvas and reports.">
              <input className="mk-input" value={draft.name} disabled={!canEdit} maxLength={120} placeholder="e.g. Welcome" onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
            </Field>
          </div>
          <div className="mk-row" style={{ justifyContent: "space-between" }}>
            <div className="mkf-tags" aria-label="Insert a merge tag in the subject">
              {["{{first_name|there}}", ...flowTags.filter((t) => t !== "{{cart_url}}")].map((t) => (
                <button key={t} type="button" className="mkf-tagbtn" disabled={!canEdit} onClick={() => insertTag(t)} title="Insert into the subject">
                  {t}
                </button>
              ))}
            </div>
            {canEdit && <TemplatePicker onPick={useTemplate} />}
          </div>
          {flowTags.includes("{{cart_url}}") && (
            <div className="mkf-help">
              In this flow, use <code>{"{{cart_url}}"}</code> as a button link: it takes the shopper back to their checkout.
            </div>
          )}
          <IssueList errors={errors} />
          <div className="mkf-builder-host">
            {open && (
              <EmailBuilder
                value={{ blocks: draft.blocks, design: draft.design }}
                onChange={(v) => canEdit && setDraft((d) => ({ ...d, blocks: v?.blocks ?? d.blocks, design: v?.design ?? d.design }))}
                subject={draft.subject}
                preheader={draft.preheader}
                height="min(72vh, 760px)"
              />
            )}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmClose}
        tone="danger"
        title="Discard changes to this email?"
        body="Your edits to this email have not been applied to the flow."
        confirmLabel="Discard"
        onConfirm={() => {
          setConfirmClose(false);
          setDraft(initial);
          onClose();
        }}
        onCancel={() => setConfirmClose(false)}
      />
      <ConfirmDialog
        open={Boolean(replaceWith)}
        tone="primary"
        title="Replace the email content?"
        body="The template's blocks replace what is in this email now. Your subject and preview text are kept."
        confirmLabel="Use template"
        onConfirm={() => {
          setDraft(replaceWith);
          setReplaceWith(null);
        }}
        onCancel={() => setReplaceWith(null)}
      />
    </>
  );
}
