"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import {
  CircleCheck,
  CircleX,
  Copy,
  FlaskConical,
  Lock,
  Radio,
  RotateCcw,
  Save,
  Send,
  Server,
} from "lucide-react";
import { can } from "@/lib/rbac";
import ComboInput from "@/components/ui/ComboInput";
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Notice,
  PageHeader,
  RelativeTime,
  Skeleton,
  StatusBadge,
  toast,
  useApi,
  useMarketingSettings,
} from "@/components/admin/marketing/ui";
import ColorPicker from "@/components/ui/ColorPicker";

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/i;
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const UTM_RE = /^[\w.\-+ ]*$/;

function toForm(s) {
  const st = s || {};
  return {
    fromName: st.fromName ?? "",
    fromEmail: st.fromEmail ?? "",
    replyTo: st.replyTo ?? "",
    physicalAddress: st.physicalAddress ?? "",
    footerText: st.footerText ?? "",
    ratePerMinute: String(st.ratePerMinute ?? 60),
    testRecipients: (Array.isArray(st.testRecipients) ? st.testRecipients : []).join("\n"),
    utmSource: st.defaultUtm?.source ?? "email",
    utmMedium: st.defaultUtm?.medium ?? "email",
    logoUrl: st.brand?.logoUrl ?? "",
    accent: st.brand?.accent ?? "#4A2E1D",
    ink: st.brand?.ink ?? "#4A2E1D",
    background: st.brand?.background ?? "#f5f5f6",
  };
}

function splitEmails(text) {
  return [...new Set(String(text || "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
}

function validate(f) {
  const e = {};
  if (!f.fromName.trim()) e.fromName = "Enter the sender name people see in their inbox.";
  else if (f.fromName.trim().length > 120) e.fromName = "Keep the sender name under 120 characters.";
  if (f.fromEmail.trim() && !EMAIL_RE.test(f.fromEmail.trim())) e.fromEmail = "This is not a valid email address.";
  if (f.replyTo.trim() && !EMAIL_RE.test(f.replyTo.trim())) e.replyTo = "This is not a valid email address.";
  if (f.physicalAddress.length > 500) e.physicalAddress = "Keep the address under 500 characters.";
  if (f.footerText.length > 1000) e.footerText = "Keep the footer text under 1,000 characters.";
  const rate = Number(f.ratePerMinute);
  if (!/^\d+$/.test(String(f.ratePerMinute).trim()) || rate < 1 || rate > 1000) e.ratePerMinute = "Enter a whole number from 1 to 1,000.";
  const recips = splitEmails(f.testRecipients);
  const bad = recips.filter((x) => !EMAIL_RE.test(x));
  if (bad.length) e.testRecipients = `Not valid: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}`;
  else if (recips.length > 10) e.testRecipients = "Add at most 10 addresses.";
  if (!UTM_RE.test(f.utmSource)) e.utmSource = "Letters, numbers, spaces and . - _ + only.";
  if (!UTM_RE.test(f.utmMedium)) e.utmMedium = "Letters, numbers, spaces and . - _ + only.";
  const logo = f.logoUrl.trim();
  if (logo && !(logo.startsWith("/") && !logo.startsWith("//")) && !/^https?:\/\/\S+$/i.test(logo)) {
    e.logoUrl = "Use a site path such as /media/logo.png or a full https:// address.";
  }
  for (const k of ["accent", "ink", "background"]) {
    if (!HEX_RE.test(f[k].trim())) e[k] = "Use a hex colour such as #4A2E1D.";
  }
  return e;
}

function toPatch(f) {
  return {
    fromName: f.fromName.trim(),
    fromEmail: f.fromEmail.trim(),
    replyTo: f.replyTo.trim(),
    physicalAddress: f.physicalAddress.trim(),
    footerText: f.footerText.trim(),
    ratePerMinute: Number(f.ratePerMinute),
    testRecipients: splitEmails(f.testRecipients),
    defaultUtm: { source: f.utmSource.trim(), medium: f.utmMedium.trim() },
    brand: { logoUrl: f.logoUrl.trim(), accent: f.accent.trim(), ink: f.ink.trim(), background: f.background.trim() },
  };
}

// Server messages start with the field path ("fromEmail is not a valid email address").
const SERVER_FIELD_MAP = [
  ["defaultUtm.source", "utmSource"],
  ["defaultUtm.medium", "utmMedium"],
  ["brand.logoUrl", "logoUrl"],
  ["brand.accent", "accent"],
  ["brand.ink", "ink"],
  ["brand.background", "background"],
  ["testRecipients", "testRecipients"],
  ["ratePerMinute", "ratePerMinute"],
  ["physicalAddress", "physicalAddress"],
  ["footerText", "footerText"],
  ["fromEmail", "fromEmail"],
  ["fromName", "fromName"],
  ["replyTo", "replyTo"],
];

function mapServerErrors(err) {
  const details = Array.isArray(err?.data?.details) ? err.data.details : String(err?.message || "").split("; ");
  const out = {};
  const unmatched = [];
  for (const d of details) {
    const hit = SERVER_FIELD_MAP.find(([prefix]) => String(d).startsWith(prefix));
    if (hit && !out[hit[1]]) out[hit[1]] = String(d).charAt(0).toUpperCase() + String(d).slice(1);
    else if (!hit) unmatched.push(d);
  }
  return { fields: out, unmatched };
}

function ColorField({ label, value, onChange, error, disabled, hint }) {
  const id = useId();
  const safe = HEX_RE.test(value.trim()) ? (value.trim().length === 4 ? `#${value.trim().slice(1).replace(/./g, "$&$&")}` : value.trim()) : "#000000";
  return (
    <Field label={label} error={error} hint={hint} htmlFor={id}>
      <div className="mk-color">
        <ColorPicker
          className="mk-color-swatch"
          value={safe.toLowerCase()}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-label={`${label} picker`}
        />
        <input
          id={id}
          className="mk-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          spellCheck={false}
          maxLength={7}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        />
      </div>
    </Field>
  );
}

function CopyVar({ name }) {
  return (
    <button
      type="button"
      className="mk-envvar"
      onClick={() => {
        navigator.clipboard?.writeText(name).then(
          () => toast.success(`${name} copied`),
          () => toast.error("Could not copy")
        );
      }}
      aria-label={`Copy ${name}`}
    >
      <code>{name}</code>
      <Copy aria-hidden="true" />
    </button>
  );
}

function SettingsSkeleton() {
  return (
    <div className="mk-settings-grid">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="mk-card mk-card-body mk-stack" style={{ gap: 14 }}>
          <Skeleton width="30%" height={16} />
          <Skeleton height={36} />
          <Skeleton height={36} />
          <Skeleton height={84} />
        </div>
      ))}
    </div>
  );
}

export default function MarketingSettingsPage() {
  const api = useApi();
  const ctx = useMarketingSettings();
  const { data: session } = useSession();
  const user = session?.user;
  const canEdit = can(user, "marketing.settings");
  const canTest = can(user, "marketing.edit"); // POST /api/admin/marketing/test-send needs marketing.edit

  const [seen, setSeen] = useState(null);
  const [form, setForm] = useState(() => toForm(ctx.settings));
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);

  const baseline = useMemo(() => toForm(seen), [seen]);
  const dirty = Boolean(seen) && JSON.stringify(form) !== JSON.stringify(baseline);

  // Adopt the loaded / freshly saved settings unless the admin has unsaved edits.
  if (ctx.settings && ctx.settings !== seen) {
    setSeen(ctx.settings);
    if (!dirty) setForm(toForm(ctx.settings));
  }

  const [modeDialog, setModeDialog] = useState(null); // "live" | "sandbox" | null
  const [switching, setSwitching] = useState(false);
  const [modeError, setModeError] = useState(null);

  const [testTo, setTestTo] = useState("");
  const [testSubject, setTestSubject] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [testFieldError, setTestFieldError] = useState(null);

  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const errors = validate(form);
  const showError = (k) => serverErrors[k] || ((touched[k] || submitted) && errors[k]) || null;
  const set = (k) => (v) => {
    const value = v && v.target ? v.target.value : v;
    setForm((f) => ({ ...f, [k]: value }));
    if (serverErrors[k]) setServerErrors((s) => ({ ...s, [k]: undefined }));
  };
  const blur = (k) => () => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
  const bind = (k) => ({ value: form[k], onChange: set(k), onBlur: blur(k), disabled: !canEdit || saving });

  const save = async (e) => {
    e?.preventDefault?.();
    setSubmitted(true);
    setSaveError(null);
    if (Object.keys(errors).length) {
      toast.error("Fix the highlighted fields first.");
      const first = document.querySelector(".mk-settings [aria-invalid='true']");
      first?.focus?.();
      return;
    }
    setSaving(true);
    try {
      const res = await api("/api/admin/marketing/settings", { method: "PUT", body: toPatch(form) });
      setServerErrors({});
      setSubmitted(false);
      setTouched({});
      const next = res?.settings || res;
      setForm(toForm(next));
      ctx.apply(res);
      toast.success("Settings saved");
    } catch (err) {
      if (err.status === 400) {
        const { fields, unmatched } = mapServerErrors(err);
        setServerErrors(fields);
        if (unmatched.length) setSaveError(unmatched.join(" "));
        toast.error("Some settings were not accepted. See the highlighted fields.");
      } else {
        setSaveError(err.message);
        toast.error(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setForm(baseline);
    setTouched({});
    setSubmitted(false);
    setServerErrors({});
    setSaveError(null);
  };

  const switchMode = async () => {
    const target = modeDialog;
    setSwitching(true);
    setModeError(null);
    try {
      const res = await api("/api/admin/marketing/settings", { method: "PUT", body: { deliveryMode: target } });
      ctx.apply(res);
      setModeDialog(null);
      toast.success(target === "live" ? "Live sending is on. Emails are now delivered." : "Sandbox mode is on. Emails are simulated.");
    } catch (err) {
      setModeDialog(null);
      const details = Array.isArray(err.data?.details) ? err.data.details : null;
      setModeError({ message: err.message, details, status: err.status });
      toast.error(err.status === 409 ? "Live sending cannot be switched on yet." : err.message);
    } finally {
      setSwitching(false);
    }
  };

  const sendTest = async (e) => {
    e.preventDefault();
    setTestError(null);
    setTestFieldError(null);
    setTestResult(null);
    const to = (testTo || ctx.settings?.testRecipients?.[0] || user?.email || "").trim();
    if (!EMAIL_RE.test(to)) {
      setTestFieldError("Enter a valid email address to send the test to.");
      return;
    }
    const subject = (testSubject || `Test email from ${form.fromName || "PAIRO Lifestyle"}`).trim();
    setTesting(true);
    try {
      const res = await api("/api/admin/marketing/test-send", {
        method: "POST",
        body: {
          to,
          subject,
          preheader: "Checking sender, logo and footer",
          blocks: [
            { id: "t-logo", type: "logo", props: {} },
            { id: "t-h", type: "heading", props: { text: "Your test email arrived", level: 1, align: "left" } },
            {
              id: "t-p",
              type: "text",
              props: {
                html: "This is a test from the email marketing settings. Check the sender name, the reply-to address, the logo and the footer with your mailing address and unsubscribe link.",
              },
            },
            { id: "t-f", type: "footer", props: {} },
          ],
          design: { accent: form.accent, background: form.background },
        },
      });
      setTestResult({ to, ...(res || {}) });
      toast.success(res?.sandbox ? "Test simulated (not delivered)" : `Test sent to ${to}`);
    } catch (err) {
      setTestError(err.message);
      toast.error(err.message);
    } finally {
      setTesting(false);
    }
  };

  const settings = ctx.settings;
  const smtp = ctx.smtp;
  const mode = settings?.deliveryMode === "live" ? "live" : "sandbox";
  const addressSaved = Boolean(String(settings?.physicalAddress || "").trim());
  const smtpOk = Boolean(smtp?.configured);
  const lastTick = settings?.lastTickAt || settings?.tick?.lastRunAt;

  const header = (
    <PageHeader
      breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Settings" }]}
      title="Marketing settings"
      description="Who your emails come from, the details every email must carry, how fast they go out, and whether they are delivered at all."
    />
  );

  if (ctx.loading && !settings) {
    return (
      <div className="mk-page">
        {header}
        <SettingsSkeleton />
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="mk-page">
        {header}
        <Notice tone="danger" title="Settings could not be loaded" action={<Button size="sm" onClick={() => ctx.reload()}>Try again</Button>}>
          {ctx.error || "Something went wrong."}
        </Notice>
      </div>
    );
  }

  return (
    <div className="mk-page mk-settings">
      {header}

      {!canEdit && (
        <Notice tone="info" title="Read only">
          You can see these settings. Changing them needs the Marketing <strong>settings</strong> permission on your role.
        </Notice>
      )}

      <div className="mk-settings-grid">
        <form className="mk-stack" onSubmit={save} noValidate>
          <Card title="Sender details" id="sender">
            <div className="mk-form-grid">
              <Field label="From name" required error={showError("fromName")} hint="Shown as the sender in the inbox.">
                <input className="mk-input" {...bind("fromName")} maxLength={120} autoComplete="organization" />
              </Field>
              <Field
                label="From email"
                error={showError("fromEmail")}
                hint="Use an address on a domain your SMTP provider is verified for. Empty: the store's default sender (STORE_EMAIL)."
              >
                <input className="mk-input" type="email" {...bind("fromEmail")} placeholder="news@pairolifestyle.com" autoComplete="off" />
              </Field>
              <Field label="Reply-to email" error={showError("replyTo")} hint="Where replies go. Empty: replies go to the from email.">
                <input className="mk-input" type="email" {...bind("replyTo")} placeholder="support@pairolifestyle.com" autoComplete="off" />
              </Field>
            </div>
            <div className="mk-form-grid mk-form-grid--wide" style={{ marginTop: 16 }}>
              <Field
                label="Physical mailing address"
                required
                error={showError("physicalAddress")}
                hint="Printed in the footer of every marketing email. US anti-spam law (CAN-SPAM) requires a valid postal address in every commercial email; a registered post-office box or commercial mailbox is fine."
              >
                <textarea className="mk-textarea" rows={3} {...bind("physicalAddress")} placeholder={"PAIRO Lifestyle\n123 Example Street\nCity, Country"} />
              </Field>
              {!form.physicalAddress.trim() && (
                <Notice tone="warning">
                  No campaign or automation email can be sent until an address is saved here.
                </Notice>
              )}
              <Field label="Footer text" error={showError("footerText")} hint="Optional line above the address, e.g. why the reader is getting this email.">
                <textarea className="mk-textarea" rows={2} {...bind("footerText")} placeholder="You are receiving this because you signed up at pairolifestyle.com." />
              </Field>
            </div>
          </Card>

          <Card title="Brand" id="brand">
            <div className="mk-form-grid">
              <Field label="Logo URL" error={showError("logoUrl")} hint="A site path (/media/…) or full https:// address. Shown at the top of emails.">
                <input className="mk-input" {...bind("logoUrl")} placeholder="/uploads/logo.png" spellCheck={false} />
              </Field>
              <div className="mk-logo-preview" aria-label="Logo preview">
                {form.logoUrl.trim() && !errors.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.logoUrl.trim()} alt="Logo preview" />
                ) : (
                  <span className="mk-hint">No logo</span>
                )}
              </div>
            </div>
            <div className="mk-form-grid mk-form-grid--3" style={{ marginTop: 16 }}>
              <ColorField label="Accent" value={form.accent} onChange={set("accent")} error={showError("accent")} disabled={!canEdit || saving} hint="Buttons and links." />
              <ColorField label="Text" value={form.ink} onChange={set("ink")} error={showError("ink")} disabled={!canEdit || saving} hint="Headings and body text." />
              <ColorField label="Background" value={form.background} onChange={set("background")} error={showError("background")} disabled={!canEdit || saving} hint="Behind the email card." />
            </div>
            <div className="mk-brand-sample" style={{ background: HEX_RE.test(form.background) ? form.background : undefined }} aria-hidden="true">
              <div className="mk-brand-card">
                <div className="mk-brand-title" style={{ color: HEX_RE.test(form.ink) ? form.ink : undefined }}>
                  Sample heading
                </div>
                <div className="mk-brand-text" style={{ color: HEX_RE.test(form.ink) ? form.ink : undefined }}>
                  This is how text and buttons will look.
                </div>
                <span className="mk-brand-btn" style={{ background: HEX_RE.test(form.accent) ? form.accent : undefined }}>
                  Shop now
                </span>
              </div>
            </div>
          </Card>

          <Card title="Sending" id="sending">
            <div className="mk-form-grid">
              <Field
                label="Emails per minute"
                required
                error={showError("ratePerMinute")}
                hint="Upper limit for campaign and automation sending. Match your provider's rate limit (Amazon SES starts at 14 per second; many SMTP plans allow far less)."
              >
                <input className="mk-input" inputMode="numeric" {...bind("ratePerMinute")} />
              </Field>
              <Field label="Test recipients" error={showError("testRecipients")} hint="Up to 10 addresses, one per line. Offered first when you send a test.">
                <textarea className="mk-textarea" rows={3} {...bind("testRecipients")} placeholder={"you@yourdomain.com\nteam@yourdomain.com"} spellCheck={false} />
              </Field>
              <Field label="Default UTM source" error={showError("utmSource")} hint="Added to links so store analytics can attribute visits.">
                <input className="mk-input" {...bind("utmSource")} spellCheck={false} />
              </Field>
              <Field label="Default UTM medium" error={showError("utmMedium")}>
                <input className="mk-input" {...bind("utmMedium")} spellCheck={false} />
              </Field>
            </div>
          </Card>

          {saveError && (
            <Notice tone="danger" title="Not saved">
              {saveError}
            </Notice>
          )}

          {canEdit && (
            <div className={dirty ? "mk-savebar is-dirty" : "mk-savebar"} role="region" aria-label="Save changes">
              <span className="mk-savebar-text">{dirty ? "You have unsaved changes." : "All changes saved."}</span>
              <div className="mk-row">
                <Button icon={RotateCcw} onClick={discard} disabled={!dirty || saving}>
                  Discard
                </Button>
                <Button type="submit" variant="primary" icon={Save} loading={saving} disabled={!dirty}>
                  Save changes
                </Button>
              </div>
            </div>
          )}
        </form>

        <div className="mk-stack">
          <Card title="Delivery mode" id="delivery" actions={<StatusBadge status={mode} />}>
            <div className={`mk-mode mk-mode--${mode}`}>
              {mode === "sandbox" ? <FlaskConical aria-hidden="true" /> : <Radio aria-hidden="true" />}
              <div>
                <div className="mk-strong">{mode === "sandbox" ? "Sandbox: emails are simulated" : "Live: emails are delivered"}</div>
                <p className="mk-hint">
                  {mode === "sandbox"
                    ? "Campaigns and automations run end to end and show up in the Email log, but nothing is handed to a mail server."
                    : "Campaigns, automations and one-off emails go to real inboxes through your SMTP provider."}
                </p>
              </div>
            </div>

            <ul className="mk-readiness" aria-label="Requirements for live sending">
              <li className={smtpOk ? "is-ok" : "is-missing"}>
                {smtpOk ? <CircleCheck aria-hidden="true" /> : <CircleX aria-hidden="true" />}
                <span>
                  SMTP configured on the server{" "}
                  {!smtpOk && (
                    <a className="mk-link" href="#smtp">
                      How?
                    </a>
                  )}
                </span>
              </li>
              <li className={addressSaved ? "is-ok" : "is-missing"}>
                {addressSaved ? <CircleCheck aria-hidden="true" /> : <CircleX aria-hidden="true" />}
                <span>
                  Physical mailing address saved{" "}
                  {!addressSaved && (
                    <a className="mk-link" href="#sender">
                      Add it
                    </a>
                  )}
                </span>
              </li>
            </ul>

            {modeError && (
              <Notice tone="danger" title={modeError.status === 409 ? "Live sending was not switched on" : "Could not change the delivery mode"}>
                {modeError.details?.length ? (
                  <ul className="mk-errlist">
                    {modeError.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                ) : (
                  modeError.message
                )}
              </Notice>
            )}

            {canEdit ? (
              <div className="mk-row" style={{ marginTop: 14 }}>
                {mode === "sandbox" ? (
                  <Button
                    variant="primary"
                    icon={Radio}
                    onClick={() => {
                      // Say what is missing straight away instead of asking for "LIVE" first and refusing after.
                      const missing = [
                        !smtpOk && "No mail server (SMTP) is connected yet. Add the SMTP settings on the server first: see “How to connect a mail provider” below.",
                        !addressSaved && "Add and save your physical mailing address first. Every marketing email must carry it.",
                      ].filter(Boolean);
                      if (missing.length) {
                        setModeError({ status: 409, details: missing });
                        return;
                      }
                      setModeError(null);
                      setModeDialog("live");
                    }}
                    disabled={dirty}
                  >
                    Switch to live sending
                  </Button>
                ) : (
                  <Button icon={FlaskConical} onClick={() => { setModeError(null); setModeDialog("sandbox"); }} disabled={dirty}>
                    Switch back to sandbox
                  </Button>
                )}
                {dirty && <span className="mk-hint">Save or discard your changes first.</span>}
              </div>
            ) : (
              <p className="mk-hint" style={{ marginTop: 12 }}>
                <Lock aria-hidden="true" className="mk-inline-icon" /> Only roles with the Marketing settings permission can change this.
              </p>
            )}
            {lastTick && (
              <p className="mk-hint" style={{ marginTop: 12 }}>
                Sending queue last processed <RelativeTime date={lastTick} />.
              </p>
            )}
          </Card>

          <Card title="SMTP connection" id="smtp" actions={<StatusBadge status={smtpOk ? "active" : "inactive"} label={smtpOk ? "Connected" : "Not configured"} />}>
            <div className={smtpOk ? "mk-mode mk-mode--live" : "mk-mode mk-mode--off"}>
              <Server aria-hidden="true" />
              <div className="mk-break">
                {smtpOk ? (
                  <>
                    <div className="mk-strong">Mail server credentials found</div>
                    <p className="mk-hint">
                      {smtp?.host ? (
                        <>
                          Host <code className="mk-code">{smtp.host}</code>
                          {smtp.port ? (
                            <>
                              {" "}
                              port <code className="mk-code">{smtp.port}</code>
                            </>
                          ) : null}
                          {smtp.provider ? <> · {smtp.provider}</> : null}
                        </>
                      ) : (
                        "The password is never shown here."
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mk-strong">No mail server configured</div>
                    <p className="mk-hint">Store emails and live marketing sends need SMTP credentials in the server environment.</p>
                  </>
                )}
              </div>
            </div>
            <details className="mk-details" open={!smtpOk}>
              <summary>How to connect a mail provider</summary>
              <ol className="mk-steps">
                <li>
                  On the server, open the site&apos;s environment file (<code className="mk-code">.env.local</code> or <code className="mk-code">.env</code> in the site folder).
                </li>
                <li>
                  Add <em>one</em> of these sets:
                  <div className="mk-envgroup">
                    <div className="mk-envgroup-title">Any SMTP provider (Brevo, Postmark, Mailgun, Google Workspace…)</div>
                    <ul className="mk-envlist">
                      <li>
                        <CopyVar name="EMAIL_SERVER" /> SMTP host, e.g. smtp-relay.brevo.com
                      </li>
                      <li>
                        <CopyVar name="EMAIL_PORT" /> 587 (STARTTLS) or 465 (SSL)
                      </li>
                      <li>
                        <CopyVar name="EMAIL_USER" /> SMTP username
                      </li>
                      <li>
                        <CopyVar name="EMAIL_PASS" /> SMTP password or API key
                      </li>
                    </ul>
                  </div>
                  <div className="mk-envgroup">
                    <div className="mk-envgroup-title">Amazon SES</div>
                    <ul className="mk-envlist">
                      <li>
                        <CopyVar name="AWS_ACCESS_KEY_ID" /> IAM access key with SES send permission
                      </li>
                      <li>
                        <CopyVar name="AWS_SECRET_ACCESS_KEY" /> its secret (converted to an SMTP password automatically)
                      </li>
                      <li>
                        <CopyVar name="AWS_SMTP_HOST" /> optional, default email-smtp.eu-north-1.amazonaws.com
                      </li>
                    </ul>
                  </div>
                  <div className="mk-envgroup">
                    <div className="mk-envgroup-title">Sender for store emails (optional)</div>
                    <ul className="mk-envlist">
                      <li>
                        <CopyVar name="STORE_EMAIL" /> default from address when the field above is empty
                      </li>
                    </ul>
                  </div>
                </li>
                <li>
                  <strong>Restart the site</strong> (<code className="mk-code">pm2 restart pairolifestyle.com</code>) so the new variables take effect, then come back here: this card turns green.
                </li>
                <li>Verify your sending domain with the provider (SPF and DKIM records) so emails do not land in spam.</li>
              </ol>
            </details>
          </Card>

          <Card title="Send a test email" id="test">
            {canTest ? (
              <form className="mk-stack" style={{ gap: 12 }} onSubmit={sendTest} noValidate>
                <Field label="Send to" error={testFieldError} hint={settings.testRecipients?.length ? "Empty: your first test recipient." : "Empty: your own email address."}>
                  <ComboInput
                    className="mk-input"
                    type="email"
                    value={testTo}
                    onChange={(e) => {
                      setTestTo(e.target.value);
                      setTestFieldError(null);
                    }}
                    placeholder={settings.testRecipients?.[0] || user?.email || "you@example.com"}
                    suggestions={settings.testRecipients || []}
                    autoComplete="email"
                  />
                </Field>
                <Field label="Subject">
                  <input
                    className="mk-input"
                    value={testSubject}
                    onChange={(e) => setTestSubject(e.target.value)}
                    placeholder={`Test email from ${form.fromName || "PAIRO Lifestyle"}`}
                    maxLength={200}
                  />
                </Field>
                <div className="mk-row">
                  <Button type="submit" variant="primary" icon={Send} loading={testing}>
                    Send test
                  </Button>
                  <span className="mk-hint">{smtpOk ? "Delivered through SMTP, even in sandbox mode." : "Simulated: no SMTP is configured."}</span>
                </div>
                {testError && (
                  <Notice tone="danger" title="The test was not sent">
                    {testError}
                  </Notice>
                )}
                {testResult && (
                  <Notice
                    tone={testResult.status === "failed" ? "danger" : testResult.sandbox ? "warning" : "success"}
                    title={
                      testResult.status === "failed"
                        ? "The test failed"
                        : testResult.sandbox
                          ? "Test simulated, not delivered"
                          : `Test sent to ${testResult.to}`
                    }
                    action={
                      <Link className="mk-link" href={`/admin/marketing/messages?kind=test${testResult.messageId ? `&id=${testResult.messageId}` : ""}`}>
                        View in Email log
                      </Link>
                    }
                  >
                    {testResult.error ||
                      (testResult.sandbox
                        ? "No mail server is configured, so the email was rendered and logged but not delivered."
                        : "Check the inbox (and the spam folder) in a minute.")}
                  </Notice>
                )}
              </form>
            ) : (
              <p className="mk-hint">Sending a test needs the Marketing <strong>edit</strong> permission on your role.</p>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={modeDialog === "live"}
        title="Switch to live sending?"
        tone="danger"
        requireText="LIVE"
        confirmLabel="Turn on live sending"
        busy={switching}
        onCancel={() => setModeDialog(null)}
        onConfirm={switchMode}
        body={
          <>
            <p style={{ margin: 0 }}>From the moment you confirm:</p>
            <ul className="mk-consequences">
              <li>campaigns, automations and one-off emails are delivered to real inboxes;</li>
              <li>scheduled campaigns and running automations send for real at their next step;</li>
              <li>emails still waiting in the queue go out at up to {form.ratePerMinute || 60} per minute.</li>
            </ul>
            <p style={{ margin: 0 }}>Addresses on test domains such as example.com are always skipped. You can switch back to sandbox at any time.</p>
          </>
        }
      />
      <ConfirmDialog
        open={modeDialog === "sandbox"}
        title="Switch back to sandbox?"
        tone="primary"
        confirmLabel="Switch to sandbox"
        busy={switching}
        onCancel={() => setModeDialog(null)}
        onConfirm={switchMode}
        body={
          <>
            <p style={{ margin: 0 }}>
              Marketing emails stop being delivered. Anything still queued, including a campaign that is sending right now, is simulated
              instead: those recipients will not receive it.
            </p>
            <p style={{ margin: "8px 0 0" }}>Store emails such as order confirmations are not affected.</p>
          </>
        }
      />
    </div>
  );
}
