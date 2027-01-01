"use client";

// Marketing › Refer a Friend: a customer whose order was delivered gets one email (after N days) with
// their own code; a friend who orders with it gets X% off, and the customer then gets Y% off their next
// order. Settings, the email texts (with test sends to yourself), the numbers and both lists.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { toast } from "react-hot-toast";
import { Mail, Send, Save, Palette } from "lucide-react";
import RequirePermission from "@/components/admin/RequirePermission";
import { Page, PageHeader, Postbox, Notice, Skeleton, formatMoney, formatDate } from "@/components/admin/ui";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { SearchBox, Pagination } from "@/components/admin/wp-list";
import { Switch } from "@/components/admin/cart-reminders/parts";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { can } from "@/lib/rbac";
import { isCustomDesign } from "@/lib/referrals/designs";

const API = "/api/admin/marketing/referrals";
const PAGE_SIZE = 20;

const NUMBER_KEYS = ["delayDays", "friendPercent", "referrerPercent", "rewardValidDays", "friendMinPurchase"];
const FORM_KEYS = ["enabled", "rewardWhen", ...NUMBER_KEYS, "emailSubject", "emailHeading", "emailBody", "rewardEmailSubject", "rewardEmailBody"];

const SAMPLE = { firstName: "Sarah", code: "REF-8K2PQ7", rewardCode: "RWD-4H7MZ2", store: "Pairo Lifestyle" };

const INVITE_STATUS = {
  sent: { label: "Sent", cls: "wp-st-paid" },
  failed: { label: "Failed", cls: "wp-st-failed" },
  skipped: { label: "Skipped", cls: "wp-st-draft" },
};
const CONVERSION_STATUS = {
  pending: { label: "Waiting", cls: "wp-st-pending", hint: "Reward is given when the friend's order is complete" },
  rewarded: { label: "Reward sent", cls: "wp-st-delivered" },
  cancelled: { label: "Cancelled", cls: "wp-st-cancelled", hint: "The friend's order was cancelled or refunded" },
};

const fmtDateTime = (v) => (v ? new Date(v).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");

function toForm(s) {
  const f = {};
  for (const k of FORM_KEYS) f[k] = s?.[k] ?? (k === "enabled" ? false : NUMBER_KEYS.includes(k) ? "" : k === "rewardWhen" ? "delivered" : "");
  for (const k of NUMBER_KEYS) f[k] = f[k] === "" || f[k] === null ? "" : String(f[k]);
  return f;
}

function toPayload(f) {
  const out = {};
  for (const k of FORM_KEYS) out[k] = NUMBER_KEYS.includes(k) ? Number(f[k]) : f[k];
  return out;
}

/** Fills the placeholders with sample values, as plain text (rendered as text, never as HTML). */
function fillSample(text, percent, code, rewardPercent) {
  return String(text || "")
    .replaceAll("{firstName}", SAMPLE.firstName)
    .replaceAll("{code}", code)
    .replaceAll("{percent}", String(percent || ""))
    .replaceAll("{rewardPercent}", String(rewardPercent || ""))
    .replaceAll("{store}", SAMPLE.store);
}

async function callApi(url, init) {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || "Something went wrong. Please try again.");
  return body;
}

export default function ReferralsPage() {
  return (
    <RequirePermission permission="promotions.view">
      <ReferralsScreen />
    </RequirePermission>
  );
}

function Field({ label, htmlFor, help, children }) {
  return (
    <div className="wp-field" style={{ marginBottom: 14 }}>
      <label className="wp-label" htmlFor={htmlFor} style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>{label}</label>
      {children}
      {help && <p className="wp-desc" style={{ margin: "4px 0 0" }}>{help}</p>}
    </div>
  );
}

function NumberInput({ id, value, onChange, min, max, step = 1, suffix, disabled }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <input id={id} type="number" inputMode="numeric" className="wp-input" style={{ width: 90 }} min={min} max={max} step={step} required value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      {suffix && <span>{suffix}</span>}
    </span>
  );
}

function Placeholders({ codeMeaning, withReward = false }) {
  return (
    <div className="wp-desc" style={{ margin: "2px 0 12px", lineHeight: 1.6 }}>
      You can use these in the subject and text; they are filled in for each customer:
      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
        <li><code>{"{firstName}"}</code> the customer&rsquo;s first name</li>
        <li><code>{"{code}"}</code> {codeMeaning}</li>
        <li><code>{"{percent}"}</code> {withReward ? "the friend\u2019s discount, e.g. 30" : "the discount, e.g. 30"}</li>
        {withReward && <li><code>{"{rewardPercent}"}</code> what your customer gets when a friend orders, e.g. 30</li>}
        <li><code>{"{store}"}</code> the store name</li>
      </ul>
    </div>
  );
}

function EmailPreview({ subject, heading, body }) {
  return (
    <div style={{ border: "1px solid #c3c4c7", borderRadius: 4, background: "#f6f7f7", padding: 12, marginTop: 4 }} aria-label="Email preview">
      <div className="wp-small wp-muted" style={{ marginBottom: 6 }}>Preview (with sample details)</div>
      <div style={{ fontWeight: 600, marginBottom: 8, wordBreak: "break-word" }}>Subject: {subject || <span className="wp-muted">(no subject)</span>}</div>
      <div style={{ background: "#fff", border: "1px solid #dcdcde", borderRadius: 4, padding: 12 }}>
        {heading && <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8, wordBreak: "break-word" }}>{heading}</div>}
        <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{body || <span className="wp-muted">(no text)</span>}</div>
      </div>
    </div>
  );
}

/** The email's current look, with the link to the design editor (Classic / Visual builder / HTML code). */
function DesignRow({ kind, design, dirty }) {
  const mode = design?.mode || "classic";
  const label = mode === "visual" ? "Visual builder" : mode === "html" ? "HTML code" : "Classic";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, margin: "0 0 14px", padding: "10px 12px", background: "#f6f7f7", border: "1px solid #dcdcde", borderRadius: 4 }}>
      <Palette className="w-4 h-4" aria-hidden="true" />
      <span>Design: <strong>{label}</strong>{mode === "classic" ? " (plain text email)" : ""}</span>
      <Link href={`/admin/marketing/referrals/emails/${kind}`} className="wp-btn wp-btn-sm" style={{ marginLeft: "auto" }} aria-disabled={dirty || undefined} onClick={(e) => dirty && e.preventDefault()}>
        {mode === "classic" ? "Choose a template" : "Edit email design"}
      </Link>
      {dirty && <span className="wp-desc" style={{ flexBasis: "100%", margin: 0 }}>Save your changes first, then edit the design.</span>}
    </div>
  );
}

function ReferralsScreen() {
  const { data: session } = useSession();
  const storeCurrency = useStoreCurrency();
  const canManage = can(session?.user, "promotions.manage");
  const myEmail = session?.user?.email || "";

  const [data, setData] = useState(null);
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [sendTo, setSendTo] = useState("");

  const load = useCallback(async ({ keepForm = true } = {}) => {
    try {
      const qs = new URLSearchParams({ search: query, page: String(page), limit: String(PAGE_SIZE) });
      const body = await callApi(`${API}?${qs}`);
      setData(body);
      setSaved(body.settings);
      setForm((f) => (keepForm && f ? f : toForm(body.settings)));
      setLoadError("");
    } catch (e) {
      setLoadError(e.message);
    }
  }, [query, page]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const dirty = useMemo(() => !!form && !!saved && JSON.stringify(toPayload(form)) !== JSON.stringify(toPayload(toForm(saved))), [form, saved]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = async (e) => {
    e.preventDefault();
    if (!form) return;
    if (form.enabled && !saved?.enabled) {
      const ok = await confirmDialog({
        title: "Switch on Refer a Friend?",
        message: `From now on, each customer whose order is delivered gets one email ${form.delayDays || 14} days later with their own code. Orders delivered before today are not counted, so past customers are not emailed.`,
        confirmLabel: "Switch on",
      });
      if (!ok) return;
    }
    if (!form.enabled && saved?.enabled) {
      const ok = await confirmDialog({
        title: "Switch off Refer a Friend?",
        message: "No new emails will be sent. Codes customers already have keep working until you turn them off below.",
        confirmLabel: "Switch off",
        danger: true,
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const body = await callApi(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(toPayload(form)) });
      setSaved(body.settings);
      setForm(toForm(body.settings));
      toast.success("Saved.");
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const act = async (key, payload, success) => {
    setBusy(key);
    try {
      const body = await callApi(`${API}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      toast.success(typeof success === "function" ? success(body) : success);
      load();
      return body;
    } catch (err) {
      toast.error(err.message);
      return null;
    } finally {
      setBusy("");
    }
  };

  const resend = async (row) => {
    const ok = await confirmDialog({ title: "Send the email again?", message: `${row.referrerEmail} gets their Refer a Friend email (with the same code) again now.`, confirmLabel: "Send again" });
    if (ok) act(`resend:${row._id}`, { action: "resend", email: row.referrerEmail }, "Email sent again.");
  };

  const toggleCode = async (row) => {
    const turningOff = row.active !== false;
    if (turningOff) {
      const ok = await confirmDialog({ title: `Turn off code ${row.code}?`, message: "Friends can no longer use this code. Rewards already given are not affected. You can turn it back on later.", confirmLabel: "Turn off", danger: true });
      if (!ok) return;
    }
    act(`code:${row._id}`, { action: turningOff ? "disable-code" : "enable-code", discountId: String(row.discountId || "") }, turningOff ? "Code turned off." : "Code turned back on.");
  };

  const sendNow = async (e) => {
    e.preventDefault();
    const email = sendTo.trim();
    if (!email) return;
    const ok = await confirmDialog({ title: "Send the email now?", message: `${email} gets their Refer a Friend email straight away, instead of waiting. If they already had it, nothing is sent (use "Send again" in the list for that).`, confirmLabel: "Send now" });
    if (!ok) return;
    const body = await act("send-now", { action: "send-now", email }, (b) => (b.status === "skipped" || b.skipped ? `Not sent: ${b.reason || "this customer can't get the email"}.` : "Email sent."));
    if (body) setSendTo("");
  };

  const s = saved;
  const st = data?.overview?.stats;
  const invites = data?.overview?.invites || [];
  const conversions = data?.overview?.conversions || [];
  const total = data?.overview?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const startFrom = s?.startFrom ? formatDate(s.startFrom) : "";
  const friendPct = form?.friendPercent || s?.friendPercent || 30;
  const rewardPct = form?.referrerPercent || s?.referrerPercent || 30;
  const testBlocked = !canManage || dirty || !myEmail;
  const customInvite = isCustomDesign(s?.inviteDesign);
  const customReward = isCustomDesign(s?.rewardDesign);

  return (
    <Page>
      <PageHeader title="Refer a Friend" />
      <p className="wp-desc" style={{ margin: "0 0 12px", maxWidth: 760 }}>
        After a customer&rsquo;s order is delivered, they get one email with their own code to share. A friend who orders with that code gets {friendPct}% off their first order. When the friend&rsquo;s order is complete, your customer gets {rewardPct}% off their next order. Only one code can be used per order.
      </p>

      {loadError && <Notice type="error" onDismiss={() => setLoadError("")}>{loadError}</Notice>}
      {data && !data.smtpConfigured && <Notice type="error">Email is not set up on the server, so no Refer a Friend emails can be sent.</Notice>}
      {s && !s.enabled && (
        <Notice type="warning">
          <strong>Refer a Friend is OFF.</strong> No emails are sent and no codes are made until you switch it on below.{" "}
          {startFrom
            ? `It was first switched on ${startFrom}: if you switch it back on, orders delivered since then are counted.`
            : "When you switch it on, only orders delivered from that moment are counted, so past customers are never emailed."}
        </Notice>
      )}
      {s?.enabled && (
        <Notice type="success">
          <strong>Refer a Friend is ON</strong>{startFrom ? ` since ${startFrom}` : ""}. Only orders delivered after that are counted. Each customer gets the email once, {s.delayDays} days after delivery.
        </Notice>
      )}

      <div className="wp-stats">
        <div className="wp-stat"><div className="wp-stat-label">Emails sent</div><div className="wp-stat-value">{st ? st.invitesSent : "-"}</div></div>
        <div className="wp-stat"><div className="wp-stat-label">Friends who used a code</div><div className="wp-stat-value">{st ? st.codesUsed : "-"}</div></div>
        <div className="wp-stat"><div className="wp-stat-label">Waiting for reward</div><div className="wp-stat-value">{st ? st.conversionsPending : "-"}</div></div>
        <div className="wp-stat"><div className="wp-stat-label">Rewards given</div><div className="wp-stat-value">{st ? st.rewardsIssued : "-"}</div></div>
        <div className="wp-stat"><div className="wp-stat-label">Sales from friends</div><div className="wp-stat-value">{st ? formatMoney(st.revenueFromReferrals, storeCurrency) : "-"}</div></div>
      </div>

      {!form ? (
        <Postbox title="Settings"><Skeleton height={16} width="60%" /></Postbox>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={!canManage || saving} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            <div className="wp-cols">
              <div className="wp-col-main">
                <Postbox id="ref-settings" title="Settings">
                  <Field label="Refer a Friend" help="Off = nothing is sent. Only orders delivered after you switch this on are counted.">
                    <Switch checked={!!form.enabled} onChange={(v) => set({ enabled: v })} label={form.enabled ? "On" : "Off"} srLabel="Refer a Friend on or off" disabled={!canManage} />
                  </Field>
                  <Field label="Send the email" htmlFor="ref-delay" help="How long after the order is delivered the customer gets their code (14 = two weeks).">
                    <NumberInput id="ref-delay" value={form.delayDays} onChange={(v) => set({ delayDays: v })} min={1} max={365} suffix="days after delivery" />
                  </Field>
                  <Field label="Friend's discount" htmlFor="ref-friend" help="What the friend gets off their first order with the code. A friend can use a code once, and customers can't use their own code.">
                    <NumberInput id="ref-friend" value={form.friendPercent} onChange={(v) => set({ friendPercent: v })} min={1} max={90} suffix="% off" />
                  </Field>
                  <Field label="Friend's minimum order" htmlFor="ref-min" help="0 = no minimum.">
                    <NumberInput id="ref-min" value={form.friendMinPurchase} onChange={(v) => set({ friendMinPurchase: v })} min={0} max={1000000} step="0.01" suffix="minimum spend" />
                  </Field>
                  <Field label="Your customer's reward" htmlFor="ref-reward" help="A one-time code your customer gets for each friend who orders.">
                    <NumberInput id="ref-reward" value={form.referrerPercent} onChange={(v) => set({ referrerPercent: v })} min={1} max={90} suffix="% off their next order" />
                  </Field>
                  <Field label="Give the reward when the friend's order is" htmlFor="ref-when" help="Delivered is safer: a cancelled or refunded order never earns a reward.">
                    <ThemedSelect id="ref-when" value={form.rewardWhen} onChange={(e) => set({ rewardWhen: e.target.value })} disabled={!canManage}>
                      <option value="delivered">Delivered</option>
                      <option value="paid">Paid</option>
                    </ThemedSelect>
                  </Field>
                  <Field label="Reward code works for" htmlFor="ref-valid" help="0 = it never runs out.">
                    <NumberInput id="ref-valid" value={form.rewardValidDays} onChange={(v) => set({ rewardValidDays: v })} min={0} max={3650} suffix="days" />
                  </Field>
                </Postbox>

                <Postbox id="ref-invite-email" title="Email to your customer">
                  <DesignRow kind="invite" design={s?.inviteDesign} dirty={dirty} />
                  <Placeholders codeMeaning="their own code to share with friends" withReward />
                  <Field label="Subject" htmlFor="ref-subj">
                    <input id="ref-subj" type="text" className="wp-input wp-full" maxLength={200} value={form.emailSubject} onChange={(e) => set({ emailSubject: e.target.value })} />
                  </Field>
                  {customInvite ? (
                    <p className="wp-desc" style={{ margin: "0 0 10px" }}>The rest of this email comes from its design. Use &ldquo;Edit email design&rdquo; above to change it, preview it or send a test.</p>
                  ) : (<>
                  <Field label="Heading" htmlFor="ref-head">
                    <input id="ref-head" type="text" className="wp-input wp-full" maxLength={200} value={form.emailHeading} onChange={(e) => set({ emailHeading: e.target.value })} />
                  </Field>
                  <Field label="Text" htmlFor="ref-body" help="Plain text. Line breaks are kept. The code is also shown in a box under the text.">
                    <textarea id="ref-body" className="wp-textarea wp-full" rows={7} maxLength={5000} value={form.emailBody} onChange={(e) => set({ emailBody: e.target.value })} />
                  </Field>
                  <EmailPreview
                    subject={fillSample(form.emailSubject, form.friendPercent, SAMPLE.code, form.referrerPercent)}
                    heading={fillSample(form.emailHeading, form.friendPercent, SAMPLE.code, form.referrerPercent)}
                    body={fillSample(form.emailBody, form.friendPercent, SAMPLE.code, form.referrerPercent)}
                  />
                  </>)}
                  <TestButton label="Send test email" busy={busy === "test-invite"} disabled={testBlocked} dirty={dirty} myEmail={myEmail}
                    onClick={() => act("test-invite", { action: "test-invite" }, `Test email sent to ${myEmail}.`)} />
                </Postbox>

                <Postbox id="ref-reward-email" title="Email when a friend orders (the reward)">
                  <DesignRow kind="reward" design={s?.rewardDesign} dirty={dirty} />
                  <Placeholders codeMeaning="their one-time reward code" />
                  <Field label="Subject" htmlFor="ref-rsubj">
                    <input id="ref-rsubj" type="text" className="wp-input wp-full" maxLength={200} value={form.rewardEmailSubject} onChange={(e) => set({ rewardEmailSubject: e.target.value })} />
                  </Field>
                  {customReward ? (
                    <p className="wp-desc" style={{ margin: "0 0 10px" }}>The rest of this email comes from its design. Use &ldquo;Edit email design&rdquo; above to change it, preview it or send a test.</p>
                  ) : (<>
                  <Field label="Text" htmlFor="ref-rbody">
                    <textarea id="ref-rbody" className="wp-textarea wp-full" rows={6} maxLength={5000} value={form.rewardEmailBody} onChange={(e) => set({ rewardEmailBody: e.target.value })} />
                  </Field>
                  <EmailPreview
                    subject={fillSample(form.rewardEmailSubject, form.referrerPercent, SAMPLE.rewardCode)}
                    body={fillSample(form.rewardEmailBody, form.referrerPercent, SAMPLE.rewardCode)}
                  />
                  </>)}
                  <TestButton label="Send test email" busy={busy === "test-reward"} disabled={testBlocked} dirty={dirty} myEmail={myEmail}
                    onClick={() => act("test-reward", { action: "test-reward" }, `Test email sent to ${myEmail}.`)} />
                </Postbox>
              </div>

              <div className="wp-col-side">
                <Postbox id="ref-save" title="Save">
                  <p className="wp-desc" style={{ margin: "0 0 10px" }}>{dirty ? "You have changes that are not saved yet." : "Everything is saved."}</p>
                  {s?.updatedAt && <p className="wp-small wp-muted" style={{ margin: "0 0 10px" }}>Last saved {fmtDateTime(s.updatedAt)}</p>}
                  <button type="submit" className="wp-btn wp-btn-primary" disabled={!canManage || saving || !dirty}>
                    <Save className="w-4 h-4" aria-hidden="true" /> {saving ? "Saving..." : "Save changes"}
                  </button>
                  {!canManage && <p className="wp-desc" style={{ margin: "8px 0 0" }}>You can look at this page but not change it.</p>}
                </Postbox>
              </div>
            </div>
          </fieldset>
        </form>
      )}

      {canManage && (
        <Postbox id="ref-send-now" title="Send the email to a customer now">
          <form onSubmit={sendNow} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label className="sr-only" htmlFor="ref-send-to">Customer email</label>
            <input id="ref-send-to" type="email" className="wp-input" style={{ flex: "1 1 240px", maxWidth: 360 }} placeholder="customer@example.com" value={sendTo} onChange={(e) => setSendTo(e.target.value)} maxLength={254} />
            <button type="submit" className="wp-btn" disabled={!sendTo.trim() || busy === "send-now"}><Send className="w-4 h-4" aria-hidden="true" /> {busy === "send-now" ? "Sending..." : "Send now"}</button>
          </form>
          <p className="wp-desc" style={{ margin: "6px 0 0" }}>Skips the waiting time for one customer who has a delivered order. Each customer gets this email only once.</p>
        </Postbox>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, margin: "16px 0 8px" }}>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: "var(--wp-text)" }}>Customers emailed</h2>
        <span style={{ flex: 1 }} />
        <SearchBox value={search} onChange={setSearch} onSubmit={() => { setPage(1); setQuery(search.trim()); }} label="Search" placeholder="Email, name or code" />
      </div>
      <div className="wp-table-box" style={{ overflowX: "auto" }}>
        <table className="wp-list-table">
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Code</th>
              <th scope="col">Email</th>
              <th scope="col">Friends who used it</th>
              <th scope="col">Rewards</th>
              {canManage && <th scope="col"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={6}><Skeleton height={14} width="60%" /></td></tr>
            ) : invites.length === 0 ? (
              <tr><td colSpan={6} className="wp-muted">{query ? "No customers match your search." : "No emails sent yet."}</td></tr>
            ) : invites.map((row) => {
              const stt = INVITE_STATUS[row.status] || { label: row.status || "-", cls: "" };
              const off = row.active === false;
              return (
                <tr key={row._id}>
                  <td style={{ wordBreak: "break-all" }}>{row.firstName && <div className="wp-strong">{row.firstName}</div>}<div className="wp-small">{row.referrerEmail}</div></td>
                  <td style={{ whiteSpace: "nowrap" }}><code>{row.code || "-"}</code>{off && <div><span className="wp-pill wp-pill-sm wp-st-cancelled">Turned off</span></div>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <span className={`wp-pill wp-pill-sm ${stt.cls}`}>{stt.label}</span>
                    {row.sentAt && <div className="wp-small wp-muted">{fmtDateTime(row.sentAt)}</div>}
                    {row.error && <div className="wp-small wp-muted" style={{ whiteSpace: "normal", wordBreak: "break-word" }}>{row.error}</div>}
                  </td>
                  <td>{row.uses ?? 0}</td>
                  <td>{row.rewards ?? 0}</td>
                  {canManage && (
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="wp-btn wp-btn-sm" disabled={!!busy} onClick={() => resend(row)}><Mail className="w-4 h-4" aria-hidden="true" /> Send again</button>{" "}
                      {row.discountId && (
                        <button type="button" className="wp-btn wp-btn-sm" disabled={!!busy} onClick={() => toggleCode(row)}>{off ? "Turn code on" : "Turn code off"}</button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination total={total} page={page} pages={pages} onPage={setPage} noun="customers" />

      <h2 style={{ fontSize: 16, fontWeight: 600, margin: "16px 0 8px", color: "var(--wp-text)" }}>Friends&rsquo; orders</h2>
      <div className="wp-table-box" style={{ overflowX: "auto" }}>
        <table className="wp-list-table">
          <thead>
            <tr>
              <th scope="col">Friend&rsquo;s order</th>
              <th scope="col">Friend</th>
              <th scope="col">Referred by</th>
              <th scope="col">Order total</th>
              <th scope="col">Status</th>
              <th scope="col">Reward code</th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><td colSpan={6}><Skeleton height={14} width="60%" /></td></tr>
            ) : conversions.length === 0 ? (
              <tr><td colSpan={6} className="wp-muted">{query ? "No friends' orders match your search." : "No friend has ordered with a code yet."}</td></tr>
            ) : conversions.map((row) => {
              const stt = CONVERSION_STATUS[row.status] || { label: row.status || "-", cls: "" };
              return (
                <tr key={row._id}>
                  <td style={{ whiteSpace: "nowrap" }}>{row.friendOrderNumber ? `#${row.friendOrderNumber}` : "-"}{row.createdAt && <div className="wp-small wp-muted">{fmtDateTime(row.createdAt)}</div>}</td>
                  <td style={{ wordBreak: "break-all" }}>{row.friendEmail || "-"}<div className="wp-small wp-muted"><code>{row.code}</code></div></td>
                  <td style={{ wordBreak: "break-all" }}>{row.referrerEmail || "-"}</td>
                  <td>{row.orderTotal != null ? formatMoney(row.orderTotal, storeCurrency) : "-"}</td>
                  <td><span className={`wp-pill wp-pill-sm ${stt.cls}`}>{stt.label}</span>{stt.hint && <div className="wp-small wp-muted">{stt.hint}</div>}{row.note && <div className="wp-small wp-muted">{row.note}</div>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{row.rewardCode ? <code>{row.rewardCode}</code> : "-"}{row.rewardedAt && <div className="wp-small wp-muted">{fmtDateTime(row.rewardedAt)}</div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Page>
  );
}

function TestButton({ label, busy, disabled, dirty, myEmail, onClick }) {
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" className="wp-btn" disabled={disabled || busy} onClick={onClick}>
        <Mail className="w-4 h-4" aria-hidden="true" /> {busy ? "Sending..." : label}
      </button>
      <p className="wp-desc" style={{ margin: "4px 0 0" }}>
        {dirty ? "Save your changes first, then send a test." : myEmail ? `Goes only to you (${myEmail}) with a sample code. Nothing is recorded.` : "Your account has no email address."}
      </p>
    </div>
  );
}
