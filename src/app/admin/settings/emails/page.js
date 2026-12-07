"use client";

// Settings > Emails: the customer emails the store sends, and the wording of each (subject,
// heading, intro line). Empty fields use the email's own default wording (src/lib/emailText.js).

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Page, PageHeader, Postbox, Notice } from "@/components/admin/ui";
import RequirePermission from "@/components/admin/RequirePermission";
import { useSession } from "next-auth/react";
import { can } from "@/lib/rbac";
import { EMAIL_TEXTS, EMAIL_TEXT_BY_KEY, EMAIL_VAR_HELP, resolveEmailText } from "@/lib/emailText";

const SAMPLE = { name: "Sarah", orderNumber: "PAI-1042", carrier: "DHL", withCarrier: " with DHL", product: "Classic Black Biker Jacket", date: "12/7/2026", value: "15% off", percent: 10, store: "PAIRO Lifestyle" };

export default function EmailsSettingsPage() {
  return (
    <RequirePermission permission="settings.view">
      <EmailsInner />
    </RequirePermission>
  );
}

function EmailsInner() {
  const params = useSearchParams();
  const current = EMAIL_TEXT_BY_KEY[params.get("email") || ""] || null;
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/settings/emails", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (!cancelled) d.success ? setSaved(d.emailText || {}) : setError(d.error || "The email settings could not be loaded."); })
      .catch(() => { if (!cancelled) setError("The email settings could not be loaded."); });
    return () => { cancelled = true; };
  }, []);

  return (
    <Page>
      <PageHeader title={current ? current.title : "Emails"} actions={current ? <Link href="/admin/settings/emails" className="wp-btn">All emails</Link> : null} />
      {error && <Notice type="error">{error}</Notice>}
      {!saved && !error && <p className="wp-muted">Loading…</p>}
      {saved && !current && (
        <>
          <p className="wp-muted" style={{ margin: "0 0 12px", maxWidth: 760 }}>
            The emails the store sends to customers. Click an email to change its subject, heading and first line. The rest of each email (order details, buttons, tracking) is filled in automatically.
          </p>
          <div className="wp-table-box">
            <table className="wp-list-table">
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col" className="wp-hide-sm">When it is sent</th>
                  <th scope="col">Wording</th>
                </tr>
              </thead>
              <tbody>
                {EMAIL_TEXTS.map((e) => (
                  <tr key={e.key}>
                    <td>
                      <Link href={`/admin/settings/emails?email=${e.key}`} className="wp-row-title">{e.title}</Link>
                      <div className="wp-row-actions"><span><Link href={`/admin/settings/emails?email=${e.key}`}>Edit wording</Link></span></div>
                    </td>
                    <td className="wp-hide-sm wp-muted">{e.when}</td>
                    <td>{saved[e.key] ? <span className="wp-pill">Changed</span> : <span className="wp-muted">Default</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {saved && current && (
        <EmailEditor
          key={current.key}
          def={current}
          initial={saved[current.key] || {}}
          onSaved={(next) => setSaved(next)}
        />
      )}
    </Page>
  );
}

function EmailEditor({ def, initial, onSaved }) {
  const { data: session } = useSession();
  const canEdit = can(session?.user, "settings.edit");
  const [text, setText] = useState({ subject: initial.subject || "", heading: initial.heading || "", intro: initial.intro || "" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const preview = resolveEmailText({ [def.key]: text }, def.key, SAMPLE);
  const set = (k) => (e) => setText((t) => ({ ...t, [k]: e.target.value }));

  const save = async (next = text) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/settings/emails", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: def.key, text: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "The wording could not be saved.");
      onSaved(data.emailText);
      setNotice({ type: "success", text: "Saved. The next email sent uses this wording." });
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    const empty = { subject: "", heading: "", intro: "" };
    setText(empty);
    save(empty);
  };

  const row = (field, label, multiline) => (
    <div className="wp-frow">
      <label className="wp-flabel" htmlFor={`email-${field}`}>{label}</label>
      <div style={{ flex: "1 1 420px", maxWidth: 640, minWidth: 0 }}>
        {multiline ? (
          <textarea id={`email-${field}`} className="wp-input wp-full" rows={4} value={text[field]} onChange={set(field)} placeholder={def.defaults[field] || "(none)"} disabled={!canEdit} />
        ) : (
          <input id={`email-${field}`} className="wp-input wp-full" value={text[field]} onChange={set(field)} placeholder={def.defaults[field] || "(none)"} disabled={!canEdit} />
        )}
        <p className="wp-hint" style={{ margin: "4px 0 0" }}>Leave empty for the default (shown greyed out).</p>
      </div>
    </div>
  );

  return (
    <>
      <p className="wp-muted" style={{ margin: "0 0 12px" }}>{def.when}</p>
      {notice && <Notice type={notice.type} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      <div className="grid gap-x-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" style={{ maxWidth: 1240 }}>
        <Postbox title="Wording" footer={canEdit ? (
          <>
            <button type="button" className="wp-btn" onClick={reset} disabled={saving}>Use the default wording</button>
            <span className="wp-spacer" />
            <button type="button" className="wp-btn wp-btn-primary" onClick={() => save()} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
          </>
        ) : null}>
          {row("subject", "Subject")}
          {row("heading", "Heading")}
          {row("intro", "Intro line", true)}
          <div style={{ marginTop: 12 }}>
            <p className="wp-strong" style={{ margin: "0 0 4px" }}>Placeholders</p>
            <ul style={{ margin: 0, paddingLeft: 16, listStyle: "disc" }}>
              {def.vars.map((v) => <li key={v}><code>{`{${v}}`}</code> <span className="wp-muted">{EMAIL_VAR_HELP[v] || ""}</span></li>)}
              <li><code>**text**</code> <span className="wp-muted">shows the text in bold (intro line)</span></li>
            </ul>
          </div>
        </Postbox>
        <Postbox title="Preview (with sample details)">
          <p className="wp-muted" style={{ margin: "0 0 6px" }}>Subject</p>
          <p className="wp-strong" style={{ margin: "0 0 14px" }}>{preview.subject}</p>
          <div style={{ border: "1px solid #E3DACB", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
            <div style={{ background: "#4A2E1D", color: "#fff", textAlign: "center", padding: "16px 12px", fontSize: 14, fontWeight: 700, letterSpacing: 3 }}>PAIRO LIFESTYLE</div>
            <div style={{ padding: "18px 20px" }}>
              <h3 style={{ margin: "0 0 8px", color: "#4A2E1D", fontSize: 18 }} dangerouslySetInnerHTML={{ __html: preview.heading }} />
              {preview.intro && <p style={{ margin: 0, color: "#6F655B", fontSize: 13, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: preview.intro }} />}
              <p className="wp-muted" style={{ margin: "14px 0 0", fontSize: 12 }}>… the rest of the email (details and buttons) follows here.</p>
            </div>
          </div>
        </Postbox>
      </div>
    </>
  );
}
