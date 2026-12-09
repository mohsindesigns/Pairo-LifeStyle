"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { FlaskConical } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  Skeleton,
  toast,
  useApi,
  useMarketingSettings,
} from "@/components/admin/marketing/ui";
import { usePopup } from "@/context/PopupContext";
import EmailBuilder from "@/components/admin/marketing/builder/EmailBuilder";
import MergeTagInput from "@/components/admin/marketing/builder/MergeTagInput";
import EmailPreviewFrame from "@/components/admin/marketing/builder/EmailPreviewFrame";
import { validateBlocks } from "@/components/admin/marketing/builder/blocks";
import "@/components/admin/marketing/builder/builder.css";
import "../templates.css";

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const snapshot = (form, content) => JSON.stringify([form.name, form.subject, form.preheader, content.blocks, content.design]);

function StarterView({ t, onUse, busy }) {
  const api = useApi();
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api("/api/admin/marketing/render", { method: "POST", body: { blocks: t.blocks, design: t.design, subject: t.subject, preheader: t.preheader, preview: true } })
      .then((d) => {
        if (cancelled) return;
        setHtml(d.html || "");
        setError(d.html ? "" : "The preview came back empty.");
      })
      .catch((e) => !cancelled && setError(e.message || "The preview could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [api, t, attempt]);
  return (
    <div className="tpl-starter-note">
      <Notice tone="info" title="This is a starter template." action={<Button variant="primary" loading={busy} onClick={onUse}>Use template</Button>}>
        Starters are read-only so they stay available to everyone. “Use template” makes your own editable copy.
      </Notice>
      {error && !html ? (
        <Notice
          tone="danger"
          title="The preview could not be loaded."
          action={
            <Button
              size="sm"
              onClick={() => {
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </Button>
          }
        >
          {error}
        </Notice>
      ) : (
        <div className="tpl-preview-frame" style={{ maxWidth: 680 }}>
          {html ? <EmailPreviewFrame html={html} frameWidth={680} autoHeight title={`${t.name} preview`} /> : <Skeleton height={520} />}
        </div>
      )}
    </div>
  );
}

export default function TemplateEditorPage() {
  const { id } = useParams();
  const router = useRouter();
  const { showConfirm } = usePopup();
  const api = useApi();
  const { data: session } = useSession();
  const { settings } = useMarketingSettings();

  const [status, setStatus] = useState({ loading: true, error: "", notFound: false });
  const [meta, setMeta] = useState(null); // { isStarter, updatedAt, ... }
  const [form, setForm] = useState({ name: "", subject: "", preheader: "" });
  const [content, setContent] = useState({ blocks: [], design: {} });
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [nameError, setNameError] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testError, setTestError] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [copyBusy, setCopyBusy] = useState(false);

  const current = snapshot(form, content);
  const dirty = Boolean(meta) && !meta.isStarter && saved !== "" && current !== saved;
  const issues = useMemo(() => validateBlocks(content.blocks), [content.blocks]);
  const errors = issues.filter((i) => i.level === "error");

  // ── load ──
  useEffect(() => {
    let cancelled = false;
    api(`/api/admin/marketing/templates/${id}`)
      .then((d) => {
        if (cancelled) return;
        const t = d.template;
        const f = { name: t.name || "", subject: t.subject || "", preheader: t.preheader || "" };
        const c = { blocks: t.blocks || [], design: t.design || {} };
        setMeta(t);
        setForm(f);
        setContent(c);
        setSaved(snapshot(f, c));
        setStatus({ loading: false, error: "", notFound: false });
      })
      .catch((e) => {
        if (!cancelled) setStatus({ loading: false, error: e.message, notFound: e.status === 404 });
      });
    return () => {
      cancelled = true;
    };
  }, [api, id]);

  // ── save ──
  const save = useCallback(
    async (force = false) => {
      if (!meta || meta.isStarter || saving) return false;
      if (!form.name.trim()) {
        setNameError("Give the template a name.");
        toast.error("Give the template a name before saving.");
        return false;
      }
      setSaving(true);
      const sent = snapshot(form, content);
      try {
        const d = await api(`/api/admin/marketing/templates/${id}`, {
          method: "PUT",
          body: {
            name: form.name,
            subject: form.subject,
            preheader: form.preheader,
            blocks: content.blocks,
            design: content.design,
            ...(force ? {} : { expectedUpdatedAt: meta.updatedAt }),
          },
        });
        setMeta(d.template);
        setSaved(sent);
        setConflict(false);
        toast.success("Template saved", { id: "tpl-save" });
        return true;
      } catch (e) {
        if (e.status === 409 && e.data?.conflict) setConflict(true);
        else toast.error(e.message || "Could not save.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [api, content, form, id, meta, saving]
  );

  // Ctrl/Cmd+S saves.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── unsaved changes guard (tab close / reload, and in-app links) ──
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
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      // Ask in the app's own dialog, then navigate only if they choose to leave.
      e.preventDefault();
      e.stopPropagation();
      const target = url.pathname + url.search + url.hash;
      showConfirm("You have unsaved changes to this template. Leave without saving?", "Leave this page?").then((leave) => {
        if (leave) router.push(target);
      });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, router, showConfirm]);

  // ── test send ──
  const openTest = () => {
    setTestTo((v) => v || settings?.testRecipients?.[0] || session?.user?.email || "");
    setTestError("");
    setTestResult(null);
    setTestOpen(true);
  };
  const sendTest = async (e) => {
    e?.preventDefault();
    const to = testTo.trim();
    if (!EMAIL_RE.test(to)) {
      setTestError("Enter one valid email address.");
      return;
    }
    if (!form.subject.trim()) {
      setTestError("Add a subject line first (above the builder).");
      return;
    }
    setTestBusy(true);
    setTestError("");
    try {
      const r = await api("/api/admin/marketing/test-send", {
        method: "POST",
        body: { to, subject: form.subject, preheader: form.preheader, blocks: content.blocks, design: content.design },
      });
      setTestResult(r);
      if (r.ok) toast.success(r.sandbox ? `Test logged for ${to} (sandbox: not delivered)` : `Test sent to ${to}`);
      else toast.error(r.error || `The test was ${r.status}${r.skipReason ? ` (${r.skipReason})` : ""}.`);
    } catch (err) {
      setTestError(err.message);
    } finally {
      setTestBusy(false);
    }
  };

  const useAsCopy = async () => {
    setCopyBusy(true);
    try {
      const d = await api(`/api/admin/marketing/templates/${id}/duplicate`, { method: "POST", body: {} });
      toast.success("Copied to your templates");
      router.push(`/admin/marketing/templates/${d.template.id}`);
    } catch (e) {
      toast.error(e.message);
      setCopyBusy(false);
    }
  };

  const onBuilderChange = useCallback((v) => setContent({ blocks: v.blocks, design: v.design }), []);

  if (status.loading) {
    return (
      <div className="mk-page">
        <Skeleton width={280} height={28} />
        <Skeleton height={64} />
        <Skeleton height={520} />
      </div>
    );
  }
  if (status.error) {
    return (
      <div className="mk-page">
        <EmptyState
          title={status.notFound ? "Template not found" : "The template could not be loaded"}
          body={status.notFound ? "It may have been deleted." : status.error}
          action={<Button href="/admin/marketing/templates">Back to templates</Button>}
        />
      </div>
    );
  }

  if (meta?.isStarter) {
    return (
      <div className="mk-page">
        <PageHeader
          title={`${meta.name} (starter)`}
          breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Templates", href: "/admin/marketing/templates" }, { label: "Starter" }]}
        />
        <StarterView t={meta} onUse={useAsCopy} busy={copyBusy} />
      </div>
    );
  }

  return (
    <div className="mk-page tpl-editor">
      <PageHeader
        title="Edit Template"
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Templates", href: "/admin/marketing/templates" }, { label: form.name || "Template" }]}
        actions={<Button href="/admin/marketing/templates">All templates</Button>}
      />
      <div className="tpl-ed-head">
        <div className="tpl-ed-name">
          <input
            className="tpl-ed-name-input"
            value={form.name}
            maxLength={120}
            aria-label="Template name"
            aria-invalid={nameError ? true : undefined}
            placeholder="Template name"
            onChange={(e) => {
              setForm((f) => ({ ...f, name: e.target.value }));
              setNameError("");
            }}
          />
          {nameError && <span className="mk-field-error">{nameError}</span>}
        </div>
        <div className="tpl-ed-actions">
          <span className={`tpl-save-state ${saving ? "" : dirty ? "tpl-save-state--dirty" : "tpl-save-state--saved"}`} role="status" aria-live="polite">
            {saving ? (
              <>Saving…</>
            ) : dirty ? (
              <>Unsaved changes</>
            ) : (
              <>All changes saved</>
            )}
          </span>
          <Button onClick={openTest}>
            Send test
          </Button>
          <Button variant="primary" onClick={() => save()} loading={saving} disabled={!dirty} title="Save (Ctrl+S)">
            Save
          </Button>
        </div>
      </div>

      <div className="tpl-ed-fields">
        <Field label={<>Subject line <span className="tpl-count">{form.subject.length}/200</span></>} hint="What people see first in their inbox. Around 40–60 characters reads well on phones.">
          <MergeTagInput
            value={form.subject}
            onChange={(v) => setForm((f) => ({ ...f, subject: v }))}
            placeholder="e.g. Just added to the catalog"
            maxLength={200}
            excludeTags={["{{unsubscribe_url}}", "{{preferences_url}}", "{{shop_url}}"]}
          />
        </Field>
        <Field label={<>Preview text <span className="tpl-count">{form.preheader.length}/250</span></>} hint="Shown after the subject in most inboxes. Hidden in the email itself.">
          <MergeTagInput
            value={form.preheader}
            onChange={(v) => setForm((f) => ({ ...f, preheader: v }))}
            placeholder="A short line that adds to the subject"
            maxLength={250}
            excludeTags={["{{unsubscribe_url}}", "{{preferences_url}}", "{{shop_url}}"]}
          />
        </Field>
      </div>

      <EmailBuilder value={content} onChange={onBuilderChange} subject={form.subject} preheader={form.preheader} />

      <Modal
        open={testOpen}
        onClose={() => !testBusy && setTestOpen(false)}
        title="Send a test email"
        size="sm"
        footer={
          <>
            <Button onClick={() => setTestOpen(false)} disabled={testBusy}>
              Close
            </Button>
            <Button variant="primary" loading={testBusy} onClick={sendTest}>
              Send test
            </Button>
          </>
        }
      >
        <form onSubmit={sendTest} className="mk-stack" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {settings?.deliveryMode !== "live" && (
            <Notice tone="warning" title="Sandbox mode">
              Nothing is delivered: the test goes through the full pipeline and is logged in the Email log.
            </Notice>
          )}
          <Field label="Send to" error={testError} required hint="One address. Merge tags use that contact's details when the address is a contact.">
            <input
              className="mk-input"
              type="email"
              value={testTo}
              data-autofocus
              placeholder="you@example.com"
              onChange={(e) => {
                setTestTo(e.target.value);
                setTestError("");
              }}
            />
          </Field>
          {errors.length > 0 && (
            <Notice tone="warning" title={`${errors.length} problem${errors.length === 1 ? "" : "s"} in the email`}>
              {errors[0].message} You can still send a test to see it.
            </Notice>
          )}
          {dirty && <p className="mk-field-hint">The test uses what is on screen now, including unsaved changes.</p>}
          {testResult && (
            <Notice tone={testResult.ok ? "success" : "danger"} title={testResult.ok ? (testResult.sandbox ? "Logged (sandbox)" : "Sent") : `Not sent (${testResult.status})`}>
              {testResult.ok ? (
                <>
                  Subject “[Test] {form.subject}” to {testResult.to}. <Link href="/admin/marketing/messages?kind=test">Open the Email log</Link>
                </>
              ) : (
                testResult.error || testResult.skipReason || "The test could not be sent."
              )}
            </Notice>
          )}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <ConfirmDialog
        open={conflict}
        title="This template changed since you opened it"
        body="Someone else saved it in the meantime. Overwrite their changes with yours, or cancel and reload the page to see theirs."
        confirmLabel="Overwrite"
        tone="danger"
        busy={saving}
        onConfirm={() => save(true)}
        onCancel={() => setConflict(false)}
      />
      {settings?.deliveryMode === "live" ? null : (
        <span className="mk-sr-only">
          <FlaskConical aria-hidden="true" /> Sandbox
        </span>
      )}
    </div>
  );
}
