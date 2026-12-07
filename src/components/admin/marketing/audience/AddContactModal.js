"use client";

import { useState } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { Button, Field, Modal, Notice, api, toast } from "@/components/admin/marketing/ui";
import { TagInput } from "./shared";
import { ATTEST_LABEL_ONE } from "./constants";
import { EMAIL_RE } from "./csv";

const EMPTY = { email: "", firstName: "", lastName: "", phone: "", tags: [], listIds: [], subscribe: false, attest: false, notes: "" };

/** "Add contact" dialog. onCreated(contact) after a successful save. */
export default function AddContactModal({ open, onClose, onCreated, lists = [], tagSuggestions = [] }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setForm(EMPTY);
      setErrors({});
      setExisting(null);
    }
  }
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const staticLists = lists.filter((l) => l.type !== "segment");

  const submit = async (e) => {
    e?.preventDefault();
    const errs = {};
    const email = form.email.trim().toLowerCase();
    if (!email) errs.email = "Enter an email address.";
    else if (!EMAIL_RE.test(email)) errs.email = "That doesn't look like a valid email address.";
    if (form.subscribe && !form.attest) errs.attest = "Confirm consent, or add them as not subscribed.";
    setErrors(errs);
    setExisting(null);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await api("/api/admin/marketing/contacts", { method: "POST", body: { ...form, email } });
      toast.success("Contact added.");
      onCreated?.(res.contact);
    } catch (err) {
      if (err.data?.code === "exists" && err.data?.contactId) setExisting(err.data.contactId);
      else if (err.data?.field) setErrors({ [err.data.field]: err.message });
      else toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title="Add contact"
      size="md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" icon={UserPlus} loading={busy} onClick={submit}>
            Add contact
          </Button>
        </>
      }
    >
      <form className="mka-form" onSubmit={submit} noValidate>
        {existing && (
          <Notice
            tone="warning"
            title="This email is already a contact"
            action={
              <Link className="mk-link" href={`/admin/marketing/contacts/${existing}`}>
                Open contact
              </Link>
            }
          >
            Edit the existing contact instead of adding a duplicate.
          </Notice>
        )}
        <Field label="Email" required error={errors.email}>
          <input className="mk-input" type="email" autoComplete="off" value={form.email} onChange={(e) => set("email", e.target.value)} data-autofocus />
        </Field>
        <div className="mka-form-grid">
          <Field label="First name">
            <input className="mk-input" value={form.firstName} onChange={(e) => set("firstName", e.target.value)} maxLength={100} />
          </Field>
          <Field label="Last name">
            <input className="mk-input" value={form.lastName} onChange={(e) => set("lastName", e.target.value)} maxLength={100} />
          </Field>
        </div>
        <Field label="Phone">
          <input className="mk-input" type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} maxLength={50} />
        </Field>

        <fieldset className="mka-form" style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="mk-label">Email marketing</legend>
          <div className="mka-choices mka-choices--2">
            <label className="mka-choice">
              <input type="radio" name="add-status" checked={!form.subscribe} onChange={() => setForm((f) => ({ ...f, subscribe: false, attest: false }))} />
              <span className="mka-choice-text">
                <span className="mka-choice-title">Not subscribed</span>
                <span className="mka-choice-desc">Keep them on file. They only get marketing email from campaigns that include non-subscribers.</span>
              </span>
            </label>
            <label className="mka-choice">
              <input type="radio" name="add-status" checked={form.subscribe} onChange={() => set("subscribe", true)} />
              <span className="mka-choice-text">
                <span className="mka-choice-title">Subscribed</span>
                <span className="mka-choice-desc">They asked to get your emails (for example in person or by email).</span>
              </span>
            </label>
          </div>
          {form.subscribe && (
            <div>
              <div className="mka-attest">
                <input id="add-attest" type="checkbox" className="mk-check" checked={form.attest} onChange={(e) => set("attest", e.target.checked)} aria-describedby={errors.attest ? "add-attest-err" : undefined} />
                <label htmlFor="add-attest" className="mka-attest-label">
                  {ATTEST_LABEL_ONE}
                </label>
              </div>
              {errors.attest && (
                <p id="add-attest-err" className="mk-field-error" role="alert">
                  {errors.attest}
                </p>
              )}
            </div>
          )}
        </fieldset>

        <Field label="Tags" hint="Press Enter or comma after each tag.">
          <TagInput id="add-tags" value={form.tags} onChange={(v) => set("tags", v)} suggestions={tagSuggestions} />
        </Field>

        {staticLists.length > 0 && (
          <div className="mk-field">
            <span className="mk-label">Lists</span>
            <div className="mka-checklist">
              {staticLists.map((l) => (
                <label key={l._id} className="mka-checkrow">
                  <input
                    type="checkbox"
                    className="mk-check"
                    checked={form.listIds.includes(l._id)}
                    onChange={(e) => set("listIds", e.target.checked ? [...form.listIds, l._id] : form.listIds.filter((x) => x !== l._id))}
                  />
                  <span className="mka-color" style={{ background: l.color }} aria-hidden="true" />
                  {l.name}
                </label>
              ))}
            </div>
          </div>
        )}

        <Field label="Notes" hint="Only visible to your team.">
          <textarea className="mk-textarea" rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={5000} />
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
