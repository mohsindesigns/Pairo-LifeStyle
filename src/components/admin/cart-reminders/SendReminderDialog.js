"use client";

// Orders › Abandoned Carts › "Send reminder": pick one of the active reminder emails and send it to this shopper now.
// The emails are written and switched on under Reminder emails; the server still refuses shoppers who ordered,
// unsubscribed or are on the Exclude list (src/lib/cartReminders/engine.js).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { toast } from "react-hot-toast";
import { Notice, Skeleton } from "@/components/admin/ui";

const EMAILS_HREF = "/admin/abandoned-carts/emails";
const fmt = (v) => (v ? new Date(v).toLocaleString() : "");
// "{{discount_label}}" in a subject is filled in when the email is sent: shown here as [discount label].
const readable = (text) => String(text || "").replace(/\{\{\s*([\w.]+)[^}]*\}\}/g, (_, tag) => `[${tag.replace(/[_.]+/g, " ")}]`);
const isPending = (e) => e.status === "sending" || e.status === "queued";
const canPick = (e) => e.fits && !isPending(e);

/** What this cart already got of one email, or why it can't be sent. */
function stateText(e) {
  if (isPending(e)) return "Being delivered now";
  if (!e.fits) return "Not for this cart: the cart doesn't meet this email's conditions";
  if (e.status === "sent") return e.sentAt ? `Already sent ${fmt(e.sentAt)}` : "Already sent";
  if (e.status === "failed") return "The last try failed";
  return "Not sent yet";
}

async function readJson(res, fallback) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
}

export default function SendReminderDialog({ cartId, name, onClose, onSent }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState("");
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState(null); // { id, html, subject, error }
  const closeRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/abandoned-carts/${cartId}/send`, { cache: "no-store" })
      .then((res) => readJson(res, "The reminder emails could not be loaded."))
      .then((d) => {
        if (cancelled) return;
        setData(d);
        // The next email this cart hasn't had; staff choose a repeat themselves.
        setChoice(d.emails.find((e) => canPick(e) && e.status !== "sent")?.id || "");
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [cartId]);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !sending) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const emails = data?.emails || [];
  const chosen = emails.find((e) => e.id === choice);
  const shown = preview && preview.id === choice ? preview : null;

  const showPreview = async () => {
    const id = choice;
    setPreview({ id });
    try {
      const { reminder } = await readJson(await fetch(`/api/admin/abandoned-carts/reminders/${id}`), "The preview could not be loaded.");
      const p = await readJson(
        await fetch("/api/admin/abandoned-carts/reminders/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(reminder) }),
        "The preview could not be loaded.",
      );
      setPreview((cur) => (cur?.id === id ? { id, html: p.html, subject: p.subject } : cur));
    } catch (e) {
      setPreview((cur) => (cur?.id === id ? { id, error: e.message } : cur));
    }
  };

  const send = async () => {
    if (!chosen || sending) return;
    setSending(true);
    setError("");
    try {
      const body = await readJson(
        await fetch(`/api/admin/abandoned-carts/${cartId}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reminderId: chosen.id }) }),
        "The email could not be sent.",
      );
      if (body.queued) toast(body.message);
      else if (body.result?.sandbox) toast(`“${chosen.name}” was recorded but not delivered: emails are in test mode.`);
      else toast.success(`“${chosen.name}” sent to ${data.to}.`);
      onSent();
    } catch (e) {
      setError(e.message || "The email could not be sent.");
      setSending(false);
    }
  };

  return (
    <div className="wp-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !sending) onClose(); }}>
      <div className="wp-modal" role="dialog" aria-modal="true" aria-labelledby="send-reminder-title">
        <div className="wp-modal-head">
          <div style={{ minWidth: 0 }}>
            <h2 id="send-reminder-title">Send a reminder email</h2>
            <div className="wp-muted wp-small" style={{ wordBreak: "break-word" }}>To {name}{data?.to ? ` · ${data.to}` : ""}</div>
          </div>
          <button ref={closeRef} type="button" className="wp-btn" aria-label="Close" onClick={onClose} disabled={sending} style={{ border: 0, background: "transparent" }}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="wp-modal-body">
          {data && data.deliveryMode !== "live" && (
            <Notice type="warning">
              Emails are in test mode, so this is recorded but not delivered. Switch to Live in <Link href="/admin/abandoned-carts/settings#sending" className="wp-link">Settings › Sending</Link>.
            </Notice>
          )}
          {data && data.deliveryMode === "live" && !data.smtpConfigured && (
            <Notice type="error">The mail server (SMTP) is not configured, so this email can&apos;t be delivered yet.</Notice>
          )}

          {!data && !error && <><Skeleton height={54} /><Skeleton height={54} style={{ marginTop: 8 }} /></>}

          {data && emails.length === 0 && (
            <p style={{ margin: 0 }}>
              No reminder email is active. Turn one on under <Link href={EMAILS_HREF} className="wp-link">Reminder emails</Link>, then come back here.
            </p>
          )}

          {emails.length > 0 && (
            <fieldset style={{ border: 0, margin: 0, padding: 0 }} disabled={sending}>
              <legend className="wp-strong" style={{ marginBottom: 8 }}>Choose an active email</legend>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {emails.map((e) => (
                  <label
                    key={e.id}
                    style={{ display: "flex", gap: 10, padding: "10px 12px", border: `1px solid ${choice === e.id ? "#2271b1" : "#dcdcde"}`, background: choice === e.id ? "#f0f6fc" : "#fff", cursor: canPick(e) ? "pointer" : "not-allowed", opacity: canPick(e) ? 1 : 0.65 }}
                  >
                    <input type="radio" name="send-reminder-email" value={e.id} checked={choice === e.id} disabled={!canPick(e)} onChange={() => setChoice(e.id)} style={{ marginTop: 3 }} />
                    <span style={{ minWidth: 0, wordBreak: "break-word" }}>
                      <span className="wp-strong" style={{ display: "block" }}>{e.name}</span>
                      {e.subject && <span style={{ display: "block" }}>Subject: {readable(e.subject)}</span>}
                      <span className="wp-muted wp-small" style={{ display: "block", marginTop: 2 }}>
                        {[e.discount && `Discount: ${e.discount}`, stateText(e)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {shown && (
            <div style={{ marginTop: 14 }}>
              <p className="wp-muted wp-small" style={{ margin: "0 0 6px" }}>Preview with sample details. The real email has this shopper&apos;s name and cart.</p>
              {shown.error ? <p style={{ margin: 0, color: "#b32d2e" }} role="alert">{shown.error}</p>
                : shown.html ? <iframe title={`Preview of ${chosen?.name || "the email"}`} sandbox="" srcDoc={shown.html} referrerPolicy="no-referrer" style={{ width: "100%", height: 380, border: "1px solid #dcdcde", background: "#fff" }} />
                : <Skeleton height={380} />}
            </div>
          )}

          {error && <p style={{ margin: "12px 0 0", color: "#b32d2e" }} role="alert">{error}</p>}
        </div>

        <div className="wp-modal-foot" style={{ flexWrap: "wrap" }}>
          {chosen && !shown && <button type="button" className="wp-btn" style={{ marginRight: "auto" }} disabled={sending} onClick={showPreview}>Preview</button>}
          <button type="button" className="wp-btn" onClick={onClose} disabled={sending}>Cancel</button>
          <button type="button" className="wp-btn wp-btn-primary" onClick={send} disabled={!chosen || sending}>
            {sending ? "Sending…" : chosen?.status === "sent" ? "Send again" : "Send email"}
          </button>
        </div>
      </div>
    </div>
  );
}
