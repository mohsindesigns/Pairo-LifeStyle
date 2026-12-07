"use client";

// Wizard step 4: checklist, summary, test send and a desktop / mobile preview. The Send now /
// Schedule buttons live in the wizard's sticky footer.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, FlaskConical, Mail, RefreshCw, Send, TriangleAlert, X } from "lucide-react";
import { Button, Card, Notice, RelativeTime, formatNumber, useApi } from "@/components/admin/marketing/ui";
import EmailPreview, { DeviceToggle } from "./EmailPreview";
import { describeAudience } from "./utils";

function CheckItem({ item, onGoto }) {
  const tone = item.ok ? "ok" : item.required ? "bad" : "warn";
  const Icon = item.ok ? Check : item.required ? X : TriangleAlert;
  return (
    <li className="mkc-check-item">
      <span className="mkc-check-icon" data-tone={tone} aria-hidden="true"><Icon /></span>
      <div style={{ minWidth: 0 }}>
        <div className="mkc-check-label">
          {item.label}
          <span className="mk-sr-only">{item.ok ? " (done)" : item.required ? " (required, not done)" : " (recommended)"}</span>
        </div>
        {item.detail && <div className="mkc-check-detail">{item.detail}</div>}
      </div>
      {!item.ok && item.step && item.step !== "review" && (
        item.step === "settings"
          ? <Link className="mk-btn mk-btn--sm" href="/admin/marketing/settings">Open settings</Link>
          : <Button size="sm" onClick={() => onGoto(item.step)}>Fix</Button>
      )}
    </li>
  );
}

export default function StepReview({ id, draft, campaign, meta, audienceCount, audienceOptions, onGoto, onTest, testing, refreshKey }) {
  const api = useApi();
  const [device, setDevice] = useState("desktop");
  const [preview, setPreview] = useState({ loading: true, html: "", error: null });
  const [options, setOptions] = useState(audienceOptions || null);
  const settings = meta?.settings || {};
  const readiness = meta?.readiness;
  const defaultTest = (settings.testRecipients || []).join(", ") || meta?.me?.email || "";
  const [testTo, setTestTo] = useState(defaultTest);

  // First state update happens after the request (never synchronously inside the effect).
  const fetchPreview = useCallback(() => api(`/api/admin/marketing/campaigns/${id}/preview`)
    .then((res) => setPreview({ loading: false, html: res.html, error: null, subject: res.subject, from: res.from }))
    .catch((err) => setPreview({ loading: false, html: "", error: err.message })), [api, id]);

  useEffect(() => { fetchPreview(); }, [fetchPreview, refreshKey]);
  const loadPreview = () => {
    setPreview((p) => ({ ...p, loading: true, error: null }));
    fetchPreview();
  };
  useEffect(() => {
    if (options) return undefined;
    let live = true;
    api("/api/admin/marketing/campaigns/audience", { query: { consentMode: draft.audience.consentMode } })
      .then((res) => { if (live) setOptions(res); })
      .catch(() => {});
    return () => { live = false; };
  }, [api, options, draft.audience.consentMode]);

  const aud = describeAudience(draft.audience, options);
  const sender = readiness?.sender || {};
  const sandbox = settings.deliveryMode !== "live";
  const count = readiness?.audienceCount ?? audienceCount;
  const blocking = (readiness?.items || []).filter((i) => i.required && !i.ok);

  return (
    <div className="mkc-review">
      <div className="mk-stack">
        {readiness && (blocking.length ? (
          <Notice tone="warning" title={`${blocking.length} ${blocking.length === 1 ? "thing" : "things"} to fix before sending`}>
            Fix the items marked with a cross below. Everything else is ready.
          </Notice>
        ) : (
          <Notice tone="success" title="Ready to send">
            {formatNumber(count || 0)} {count === 1 ? "person" : "people"} will receive this campaign.{sandbox ? " Sandbox mode is on, so delivery is simulated." : ""}
          </Notice>
        ))}

        <Card title="Checklist">
          {readiness ? (
            <ul className="mkc-check-list">
              {readiness.items.map((item) => <CheckItem key={item.id} item={item} onGoto={onGoto} />)}
            </ul>
          ) : <div className="mkc-small mkc-muted">Checking…</div>}
        </Card>

        <Card title="Summary" className="mkc-summary">
          <dl className="mk-dl">
            <dt>Campaign</dt><dd><span>{draft.name || "–"}</span><button type="button" className="mk-link mkc-summary-edit" onClick={() => onGoto("details")}>Edit</button></dd>
            <dt>Subject</dt><dd><span>{draft.subject || <em className="mkc-muted">Not set</em>}</span><button type="button" className="mk-link mkc-summary-edit" onClick={() => onGoto("details")}>Edit</button></dd>
            <dt>Preview text</dt><dd><span>{draft.preheader || <em className="mkc-muted">None</em>}</span></dd>
            <dt>From</dt><dd><span>{sender.fromName || "–"} &lt;{sender.fromEmail || "–"}&gt;{sender.usingDefaultFrom ? " (store default)" : ""}</span></dd>
            <dt>Reply-to</dt><dd><span>{sender.replyTo || sender.fromEmail || "–"}</span></dd>
            <dt>Audience</dt>
            <dd>
              <span>
                {aud.include}
                {aud.exclude && <><br /><span className="mkc-small mkc-muted">{aud.exclude}</span></>}
                <br /><span className="mkc-small mkc-muted">{aud.consent}</span>
              </span>
              <button type="button" className="mk-link mkc-summary-edit" onClick={() => onGoto("audience")}>Edit</button>
            </dd>
            <dt>Recipients</dt><dd><span className="mkc-num"><b>{count === null || count === undefined ? "–" : formatNumber(count)}</b></span></dd>
            <dt>Link tracking</dt><dd><span>{draft.utm.enabled ? `UTM on (${draft.utm.source || settings.defaultUtm?.source || "email"} / ${draft.utm.medium || settings.defaultUtm?.medium || "email"})` : "UTM off"} · opens and clicks tracked</span></dd>
            <dt>Delivery</dt>
            <dd>
              <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                {sandbox ? <><FlaskConical aria-hidden="true" style={{ width: 14, height: 14 }} />Sandbox: simulated, nothing leaves the server</> : <><Send aria-hidden="true" style={{ width: 14, height: 14 }} />Live: real email through SMTP</>}
              </span>
            </dd>
          </dl>
        </Card>

        <Card title={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><Mail aria-hidden="true" style={{ width: 16, height: 16 }} />Send a test</span>}>
          <form className="mkc-send-panel" onSubmit={(e) => { e.preventDefault(); onTest(testTo); }}>
            <div className="mkc-small mkc-muted">
              Check the email in a real inbox before it goes out. The subject gets a “[Test]” prefix; up to 5 addresses, separated by commas.
            </div>
            <div className="mkc-send-row">
              <label htmlFor="mkc-test-to" className="mk-sr-only">Test recipients</label>
              <input id="mkc-test-to" className="mk-input" type="text" inputMode="email" autoComplete="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourdomain.com" />
              <Button type="submit" icon={Send} loading={testing} disabled={!testTo.trim()}>Send test</Button>
            </div>
            {campaign?.lastTest?.at && (
              <div className="mkc-small mkc-muted">Last test sent to {campaign.lastTest.to} · <RelativeTime date={campaign.lastTest.at} /></div>
            )}
            {(sandbox || !meta?.settings?.smtpConfigured) && <div className="mkc-small mkc-muted">No SMTP connected here, so the test is simulated and appears in the Email log.</div>}
          </form>
        </Card>
      </div>

      <div className="mkc-review-side">
        <Card
          title="Preview"
          actions={<><DeviceToggle value={device} onChange={setDevice} /><button type="button" className="mk-iconbtn" onClick={loadPreview} aria-label="Refresh preview"><RefreshCw aria-hidden="true" /></button></>}
        >
          {preview.subject && (
            <div className="mkc-envelope">
              <div><b>{preview.from?.name || sender.fromName}</b> &lt;{preview.from?.email || sender.fromEmail}&gt;</div>
              <div>Subject: <b>{preview.subject}</b></div>
              {draft.preheader && <div>Preview: {draft.preheader}</div>}
            </div>
          )}
          <EmailPreview html={preview.html} loading={preview.loading} error={preview.error} device={device} title="Campaign preview" />
          <div className="mkc-small mkc-muted" style={{ marginTop: 8 }}>Shown for a sample contact; links open in a new tab and are not tracked here.</div>
        </Card>
      </div>
    </div>
  );
}
