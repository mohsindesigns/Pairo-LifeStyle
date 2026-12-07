"use client";

// Settings > Notices & Consent: the wording of the cookie consent banner customers see on a first
// visit. Empty fields use the default wording (src/lib/cookieConsentText.js).

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Page, PageHeader, Postbox, Notice } from "@/components/admin/ui";
import RequirePermission from "@/components/admin/RequirePermission";
import { can } from "@/lib/rbac";
import { COOKIE_CONSENT_DEFAULTS, cookieConsentText } from "@/lib/cookieConsentText";

const FIELDS = [
  { key: "title", label: "Title" },
  { key: "subtitle", label: "Subtitle", hint: "The small line under the title (computer only)." },
  { key: "body", label: "Text", multiline: true, hint: "Shown on computers." },
  { key: "shortBody", label: "Short text", hint: "The one-line bar shown on phones and on the checkout page." },
  { key: "acceptLabel", label: "Accept button" },
  { key: "declineLabel", label: "Decline button" },
];

export default function NoticesSettingsPage() {
  return (
    <RequirePermission permission="settings.view">
      <NoticesInner />
    </RequirePermission>
  );
}

function NoticesInner() {
  const { data: session } = useSession();
  const canEdit = can(session?.user, "settings.edit");
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/settings/notices", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (!cancelled) d.success ? setForm({ ...d.cookieConsent }) : setNotice({ type: "error", text: d.error || "The notices could not be loaded." }); })
      .catch(() => { if (!cancelled) setNotice({ type: "error", text: "The notices could not be loaded." }); });
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/settings/notices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookieConsent: form }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "The notices could not be saved.");
      setForm({ ...data.cookieConsent });
      setNotice({ type: "success", text: "Saved. Visitors see the new wording on their next page load." });
    } catch (e) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const text = cookieConsentText(form || {});

  return (
    <Page>
      <PageHeader title="Notices & Consent" />
      <p className="wp-muted" style={{ margin: "0 0 12px", maxWidth: 760 }}>
        The cookie consent banner new visitors see. It asks them to accept or decline cookies; analytics and ad tracking wait for their answer.
      </p>
      {notice && <Notice type={notice.type} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      {!form && !notice && <p className="wp-muted">Loading…</p>}
      {form && (
        <div className="grid gap-x-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" style={{ maxWidth: 1240 }}>
          <Postbox title="Cookie consent banner" footer={canEdit ? (
            <>
              <span className="wp-spacer" />
              <button type="button" className="wp-btn wp-btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
            </>
          ) : null}>
            {FIELDS.map((f) => (
              <div className="wp-frow" key={f.key}>
                <label className="wp-flabel" htmlFor={`cc-${f.key}`}>{f.label}</label>
                <div style={{ flex: "1 1 420px", maxWidth: 640, minWidth: 0 }}>
                  {f.multiline ? (
                    <textarea id={`cc-${f.key}`} rows={4} className="wp-input wp-full" value={form[f.key] || ""} placeholder={COOKIE_CONSENT_DEFAULTS[f.key]} onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))} disabled={!canEdit} />
                  ) : (
                    <input id={`cc-${f.key}`} className="wp-input wp-full" value={form[f.key] || ""} placeholder={COOKIE_CONSENT_DEFAULTS[f.key]} onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))} disabled={!canEdit} />
                  )}
                  <p className="wp-hint" style={{ margin: "4px 0 0" }}>{f.hint ? `${f.hint} ` : ""}Leave empty for the default (shown greyed out).</p>
                </div>
              </div>
            ))}
          </Postbox>
          <Postbox title="Preview">
            <div style={{ border: "1px solid rgba(0,0,0,.1)", borderRadius: 4, padding: 18, background: "#fff", boxShadow: "0 12px 30px rgba(0,0,0,.08)" }}>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: "#000" }}>{text.title}</p>
              <p style={{ margin: "2px 0 10px", fontSize: 10, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: "#a3a3a3" }}>{text.subtitle}</p>
              <p style={{ margin: "0 0 12px", fontSize: 12, lineHeight: 1.6, color: "#525252", whiteSpace: "pre-line" }}>{text.body}</p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <span style={{ border: "1px solid #d4d4d4", borderRadius: 4, padding: "7px 12px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#737373" }}>{text.declineLabel}</span>
                <span style={{ background: "#000", borderRadius: 4, padding: "7px 14px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#fff" }}>{text.acceptLabel}</span>
              </div>
            </div>
            <p className="wp-muted" style={{ margin: "12px 0 4px" }}>On phones:</p>
            <div style={{ border: "1px solid rgba(0,0,0,.1)", background: "#fff", padding: "8px 10px", display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: 1, fontSize: 12, color: "#525252" }}>{text.shortBody}</span>
              <span style={{ border: "1px solid #d4d4d4", borderRadius: 4, padding: "6px 10px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#737373" }}>{text.declineLabel}</span>
              <span style={{ background: "#000", borderRadius: 4, padding: "6px 10px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#fff" }}>{text.acceptLabel}</span>
            </div>
          </Postbox>
        </div>
      )}
    </Page>
  );
}
