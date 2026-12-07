"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { Button, ConfirmDialog, Field, Modal, Notice, api, toast, useMarketingSettings } from "@/components/admin/marketing/ui";
import RichTextEditor from "./RichTextEditor";
import { displayName } from "./shared";

const MERGE_TAGS = [
  { tag: "{{first_name|there}}", label: "First name" },
  { tag: "{{last_name}}", label: "Last name" },
  { tag: "{{email}}", label: "Email" },
  { tag: "{{store_name}}", label: "Store name" },
  { tag: "{{shop_url}}", label: "Shop link" },
];

/**
 * One-off email to a contact (POST /api/admin/marketing/contacts/[id]/email).
 * delivery: { mode, smtpConfigured, physicalAddressSet } from the profile API (the shell's settings win when loaded).
 */
export default function EmailComposer({ open, onClose, contact, delivery, onSent }) {
  const { settings, smtp } = useMarketingSettings();
  const [subject, setSubject] = useState("");
  const [html, setHtml] = useState("");
  const [text, setText] = useState("");
  const [errors, setErrors] = useState({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const editorRef = useRef(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setSubject("");
      setHtml("");
      setText("");
      setErrors({});
      setConfirm(false);
      setEditorKey((k) => k + 1);
    }
  }

  const mode = settings?.deliveryMode || delivery?.mode || "sandbox";
  const smtpOk = smtp ? smtp.configured !== false : delivery?.smtpConfigured !== false;
  const addressOk = settings ? Boolean(String(settings.physicalAddress || "").trim()) : delivery?.physicalAddressSet !== false;
  const blocked = (mode === "live" && !smtpOk) || !addressOk;
  const name = displayName(contact);

  const validate = () => {
    const e = {};
    if (!subject.trim()) e.subject = "Add a subject.";
    else if (subject.length > 200) e.subject = "Keep the subject under 200 characters.";
    if (!text.trim()) e.html = "Write a message.";
    setErrors(e);
    return !Object.keys(e).length;
  };

  const send = async () => {
    setBusy(true);
    try {
      const r = await api(`/api/admin/marketing/contacts/${contact._id}/email`, { method: "POST", body: { subject: subject.trim(), html } });
      toast.success(r?.message?.sandbox ? "Email logged (sandbox mode: not delivered)." : "Email sent.");
      setConfirm(false);
      onSent?.(r?.message);
    } catch (err) {
      setConfirm(false);
      if (err.data?.field) setErrors({ [err.data.field]: err.message });
      else toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={busy || confirm ? undefined : onClose}
        title="Send email"
        size="lg"
        closeOnBackdrop={false}
        footer={
          <>
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" icon={Send} disabled={blocked} onClick={() => validate() && setConfirm(true)}>
              Send email
            </Button>
          </>
        }
      >
        <div className="mka-form">
          {mode !== "live" ? (
            <Notice tone="warning" title="Sandbox mode">
              The email goes through the full pipeline and is logged as sent, but nothing is delivered.
            </Notice>
          ) : !smtpOk ? (
            <Notice tone="danger" title="SMTP is not configured" action={<Link className="mk-link" href="/admin/marketing/settings#smtp">Settings</Link>}>
              Live sending is on but the server has no mail credentials, so this email cannot be sent.
            </Notice>
          ) : (
            <Notice tone="info">This email is delivered right away and tracked (opens and clicks).</Notice>
          )}
          {!addressOk && (
            <Notice tone="danger" title="Add your mailing address first" action={<Link className="mk-link" href="/admin/marketing/settings">Marketing settings</Link>}>
              Every email carries the sender&apos;s physical address in its footer (CAN-SPAM). Add it in the marketing settings.
            </Notice>
          )}
          {contact?.status === "not_subscribed" && (
            <Notice tone="info">
              {name || contact.email} hasn&apos;t subscribed to marketing email. A one-to-one email like a reply or a follow-up is fine; it
              still includes an unsubscribe link.
            </Notice>
          )}
          <Field label="To">
            <input className="mk-input" readOnly value={name ? `${name} <${contact?.email}>` : contact?.email || ""} />
          </Field>
          <Field label="Subject" required error={errors.subject} hint={`${subject.length}/200`}>
            <input className="mk-input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} data-autofocus />
          </Field>
          <div className="mk-field">
            <span className="mk-label" id="composer-label">
              Message<span className="mk-req" aria-hidden="true">*</span>
            </span>
            <RichTextEditor
              key={editorKey}
              ariaLabel="Message"
              onReady={(ed) => {
                editorRef.current = ed;
              }}
              onChange={(h, t) => {
                setHtml(h);
                setText(t);
              }}
              placeholder={`Hi ${contact?.firstName || "there"},`}
            />
            {errors.html && (
              <p className="mk-field-error" role="alert">
                {errors.html}
              </p>
            )}
            <div className="mka-merge" aria-label="Insert personalisation">
              <span className="mk-muted">Insert:</span>
              {MERGE_TAGS.map((m) => (
                <button key={m.tag} type="button" title={m.tag} onClick={() => editorRef.current?.chain().focus().insertContent(m.tag).run()}>
                  {m.label}
                </button>
              ))}
            </div>
            <p className="mk-field-hint">The store footer with your address and an unsubscribe link is added automatically.</p>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={open && confirm}
        title={`Send “${subject.trim().slice(0, 80)}”?`}
        body={`To ${contact?.email}.${mode !== "live" ? " Sandbox mode: it will be logged, not delivered." : ""}`}
        confirmLabel="Send now"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={send}
      />
    </>
  );
}
