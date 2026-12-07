"use client";

// Wizard step 1: name, subject (+ counter, merge tags), preheader, sender, UTM tracking.
import { useRef, useState } from "react";
import { Braces, CircleAlert, Inbox, Link2, Star } from "lucide-react";
import { Card, Field, Toggle } from "@/components/admin/marketing/ui";
import RowMenu from "./RowMenu";
import { EMAIL_RE, SUBJECT_TAGS, slugify } from "./utils";

function subjectHint(n) {
  if (n === 0) return { tone: "", text: "Required" };
  if (n <= 60) return { tone: "good", text: "Good length: fully visible on most phones" };
  if (n <= 90) return { tone: "warn", text: "May be cut off on phones: aim for under 60 characters" };
  return { tone: "bad", text: "Too long: most inboxes cut this off" };
}

function preheaderHint(n) {
  if (n === 0) return { tone: "", text: "Optional. Without it, inboxes show the first line of the email." };
  if (n < 40) return { tone: "warn", text: "A little short: 40–130 characters works best" };
  if (n <= 130) return { tone: "good", text: "Good length" };
  return { tone: "warn", text: "Only the first ~130 characters usually show" };
}

// What the inbox shows: merge tags replaced with a sample person.
function sampleMerge(s, storeName) {
  return String(s || "").replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (_m, k, fb) => {
    const key = k.toLowerCase();
    if (key === "first_name") return "Alex";
    if (key === "last_name") return "Morgan";
    if (key === "full_name") return "Alex Morgan";
    if (key === "store_name") return storeName || "PAIRO Lifestyle";
    if (key === "year") return String(new Date().getFullYear());
    return fb || "";
  });
}

function Counter({ n, max, hint }) {
  return (
    <div className="mkc-counter" data-tone={hint.tone} aria-live="polite">
      <div className="mkc-counter-hint">{hint.text}</div>
      <div className="mkc-counter-n">{n} / {max}</div>
    </div>
  );
}

// A field whose control is not a single element (input + menu) plus a live character counter.
function CounterField({ id, label, required, error, counter, children }) {
  return (
    <div className="mk-field">
      <label className="mk-label" htmlFor={id}>
        {label}
        {required && <span className="mk-req" aria-hidden="true">*</span>}
      </label>
      {children}
      <div id={`${id}-counter`}>{counter}</div>
      {error && (
        <p id={`${id}-error`} className="mk-field-error" role="alert">
          <CircleAlert aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

export default function StepDetails({ draft, update, settings, defaultFromEmail, disabled, showErrors }) {
  const subjectRef = useRef(null);
  const [touched, setTouched] = useState({});
  const fromName = draft.fromName || settings?.fromName || "";
  const fromEmail = draft.fromEmail || settings?.fromEmail || defaultFromEmail || "";

  const insertTag = (tag) => {
    const el = subjectRef.current;
    const cur = draft.subject || "";
    const start = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? cur.length;
    const before = cur.slice(0, start);
    const pad = before && !/\s$/.test(before) ? " " : "";
    const next = (before + pad + tag + cur.slice(end)).slice(0, 150);
    update({ subject: next });
    const caret = Math.min(150, (before + pad + tag).length);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  };

  const err = (key, msg) => ((touched[key] || showErrors) ? msg : undefined);
  const fromEmailError = draft.fromEmail && !EMAIL_RE.test(draft.fromEmail) ? "Enter a valid email address." : !fromEmail ? "A from email is required (or set a default in Marketing settings)." : undefined;
  const replyError = draft.replyTo && !EMAIL_RE.test(draft.replyTo) ? "Enter a valid email address." : undefined;
  const sHint = subjectHint((draft.subject || "").length);
  const pHint = preheaderHint((draft.preheader || "").length);
  const utmCampaign = draft.utm.campaign || slugify(draft.name) || "campaign";
  const blur = (k) => () => setTouched((t) => ({ ...t, [k]: true }));

  return (
    <fieldset className="mkc-fieldset" disabled={disabled}>
      <legend className="mk-sr-only">Campaign details</legend>
      <div className="mkc-split">
        <div className="mk-stack">
          <Card title="Campaign">
            <div className="mkc-form-grid">
              <Field label="Campaign name" required hint="Only your team sees this." error={err("name", !draft.name.trim() ? "Give the campaign a name." : undefined)}>
                <input className="mk-input" value={draft.name} maxLength={200} onBlur={blur("name")} onChange={(e) => update({ name: e.target.value })} placeholder="e.g. November restock announcement" />
              </Field>
              <CounterField id="mkc-subject" label="Subject line" required error={err("subject", !draft.subject.trim() ? "Write a subject line." : undefined)}
                counter={<Counter n={(draft.subject || "").length} max={150} hint={sHint} />}>
                <div className="mkc-input-row">
                  <input
                    ref={subjectRef}
                    id="mkc-subject"
                    className="mk-input"
                    value={draft.subject}
                    maxLength={150}
                    onBlur={blur("subject")}
                    onChange={(e) => update({ subject: e.target.value })}
                    placeholder="e.g. {{first_name|Hi there}}, BPC-157 is back in stock"
                    aria-describedby="mkc-subject-counter"
                    aria-invalid={err("subject", !draft.subject.trim()) ? true : undefined}
                    aria-required="true"
                  />
                  <RowMenu
                    label="Insert personalisation"
                    disabled={disabled}
                    button={{ className: "mk-btn", content: (<><Braces aria-hidden="true" /><span className="mkc-hide-xs">Personalize</span></>) }}
                    items={SUBJECT_TAGS.map((t) => ({ key: t.tag, label: (<><span>{t.label}</span><span className="mkc-kbd mkc-menu-tag">{t.tag}</span></>), onSelect: () => insertTag(t.tag) }))}
                  />
                </div>
              </CounterField>
              <CounterField id="mkc-preheader" label="Preview text (preheader)" counter={<Counter n={(draft.preheader || "").length} max={250} hint={pHint} />}>
                <input id="mkc-preheader" className="mk-input" value={draft.preheader} maxLength={250} aria-describedby="mkc-preheader-counter" onChange={(e) => update({ preheader: e.target.value })} placeholder="The line shown next to the subject in the inbox" />
              </CounterField>
            </div>
          </Card>

          <Card title="Sender">
            <div className="mkc-form-grid mkc-form-grid--2">
              <Field label="From name" required hint={settings?.fromName ? `Default: ${settings.fromName}` : undefined} error={err("fromName", !fromName.trim() ? "Add a from name." : undefined)}>
                <input className="mk-input" value={draft.fromName} maxLength={120} onBlur={blur("fromName")} onChange={(e) => update({ fromName: e.target.value })} placeholder={settings?.fromName || "PAIRO Lifestyle"} />
              </Field>
              <Field label="From email" required hint={settings?.fromEmail || defaultFromEmail ? `Default: ${settings?.fromEmail || defaultFromEmail}. Use an address on your own domain so emails pass SPF/DKIM checks.` : "Use an address on your own domain so emails pass SPF/DKIM checks."} error={err("fromEmail", fromEmailError)}>
                <input className="mk-input" type="email" inputMode="email" autoComplete="off" value={draft.fromEmail} maxLength={200} onBlur={blur("fromEmail")} onChange={(e) => update({ fromEmail: e.target.value.trim() })} placeholder={settings?.fromEmail || defaultFromEmail || "news@yourdomain.com"} />
              </Field>
              <Field label="Reply-to" hint={settings?.replyTo ? `Default: ${settings.replyTo}` : "Optional: where replies go. Defaults to the from email."} error={err("replyTo", replyError)}>
                <input className="mk-input" type="email" inputMode="email" autoComplete="off" value={draft.replyTo} maxLength={200} onBlur={blur("replyTo")} onChange={(e) => update({ replyTo: e.target.value.trim() })} placeholder={settings?.replyTo || fromEmail || "support@yourdomain.com"} />
              </Field>
            </div>
          </Card>

          <Card
            title="Link tracking"
            actions={<Toggle checked={draft.utm.enabled} onChange={(v) => update({ utm: { ...draft.utm, enabled: v } })} label="Add UTM parameters to store links" disabled={disabled} />}
          >
            <div className="mk-stack" style={{ gap: 12 }}>
              <div className="mkc-muted mkc-small" style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <Link2 aria-hidden="true" style={{ width: 15, height: 15, flex: "none", marginTop: 1 }} />
                <div>
                  {draft.utm.enabled
                    ? "Links to your store get UTM parameters so Site analytics can attribute visits and orders to this campaign."
                    : "UTM parameters are off. Opens and clicks are still tracked in the campaign report."}
                </div>
              </div>
              {draft.utm.enabled && (
                <>
                  <div className="mkc-form-grid mkc-form-grid--2">
                    <Field label="utm_source">
                      <input className="mk-input" value={draft.utm.source} maxLength={100} onChange={(e) => update({ utm: { ...draft.utm, source: e.target.value } })} placeholder={settings?.defaultUtm?.source || "email"} />
                    </Field>
                    <Field label="utm_medium">
                      <input className="mk-input" value={draft.utm.medium} maxLength={100} onChange={(e) => update({ utm: { ...draft.utm, medium: e.target.value } })} placeholder={settings?.defaultUtm?.medium || "email"} />
                    </Field>
                    <Field label="utm_campaign" hint="Leave empty to use the campaign name.">
                      <input className="mk-input" value={draft.utm.campaign} maxLength={150} onChange={(e) => update({ utm: { ...draft.utm, campaign: e.target.value } })} placeholder={slugify(draft.name) || "campaign-name"} />
                    </Field>
                  </div>
                  <div className="mkc-small mkc-muted" style={{ overflowWrap: "anywhere" }}>
                    Example: <span className="mkc-kbd">/shop?utm_source={encodeURIComponent(draft.utm.source || "email")}&amp;utm_medium={encodeURIComponent(draft.utm.medium || "email")}&amp;utm_campaign={encodeURIComponent(utmCampaign)}</span>
                  </div>
                </>
              )}
            </div>
          </Card>
        </div>

        <div className="mkc-split-side">
          <Card title={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><Inbox aria-hidden="true" style={{ width: 16, height: 16 }} />Inbox preview</span>}>
            <div className="mkc-inbox" aria-label="How the email appears in an inbox">
              <div className="mkc-inbox-top"><Star aria-hidden="true" style={{ width: 13, height: 13 }} />Primary</div>
              <div className="mkc-inbox-row">
                <div className="mkc-avatar" aria-hidden="true">{(fromName || "I").trim().charAt(0).toUpperCase()}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="mkc-inbox-from mkc-ellipsis">{fromName || "From name"}</div>
                  <div className="mkc-inbox-subject mkc-ellipsis">{sampleMerge(draft.subject, fromName) || <span className="mkc-muted">Your subject line</span>}</div>
                  <div className="mkc-inbox-pre" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                    {sampleMerge(draft.preheader, fromName) || "Your preview text appears here."}
                  </div>
                </div>
                <div className="mkc-inbox-time">9:41</div>
              </div>
              <div className="mkc-inbox-row" aria-hidden="true">
                <div className="mkc-avatar" style={{ background: "#c3c4c7" }} />
                <div><div className="mkc-ghost-bar" style={{ width: "40%" }} /><div className="mkc-ghost-bar" style={{ width: "75%" }} /><div className="mkc-ghost-bar" style={{ width: "60%" }} /></div>
                <div />
              </div>
            </div>
            <div className="mkc-small mkc-muted" style={{ marginTop: 10 }}>Shown with a sample contact named Alex Morgan.</div>
          </Card>
        </div>
      </div>
    </fieldset>
  );
}
