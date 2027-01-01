"use client";

// Marketing › Refer a Friend › Edit email design: the look of the invite email (/emails/invite) or the reward email
// (/emails/reward). Classic (the built-in email from a heading and text), the visual builder, or HTML code, with
// starter templates, merge tags, a preview and a test send to yourself, like the abandoned-cart reminder emails.
// The HTML is never run in this page: Preview shows it in a sandboxed iframe without scripts.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { toast } from "react-hot-toast";
import { ArrowLeft, Eye, Mail, Save } from "lucide-react";
import RequirePermission from "@/components/admin/RequirePermission";
import { Page, PageHeader, Postbox, Notice, Skeleton } from "@/components/admin/ui";
import CodeEditor from "@/components/admin/cart-reminders/CodeEditor";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { can } from "@/lib/rbac";
import { useMoney } from "@/lib/useStoreCurrency";
import { formatPriceFixed } from "@/lib/money";
import { DEFAULT_DESIGN, mergeTagsFor, referralTags } from "@/lib/referrals/designs";
import { startersFor } from "@/lib/referrals/starters";

const EmailBuilder = dynamic(() => import("@/components/admin/marketing/builder/EmailBuilder"), {
  ssr: false,
  loading: () => <p style={{ margin: 0, padding: 12 }} className="wp-muted">Loading the visual builder…</p>,
});

const API = "/api/admin/marketing/referrals";

const KINDS = {
  invite: {
    title: "Invite email design",
    what: "The email your customer gets with their own code to share.",
    subjectKey: "emailSubject",
    headingKey: "emailHeading",
    bodyKey: "emailBody",
    designKey: "inviteDesign",
  },
  reward: {
    title: "Reward email design",
    what: "The email your customer gets when a friend orders with their code.",
    subjectKey: "rewardEmailSubject",
    headingKey: null,
    bodyKey: "rewardEmailBody",
    designKey: "rewardDesign",
  },
};

const MODES = [
  ["classic", "Classic"],
  ["visual", "Visual builder"],
  ["html", "HTML code"],
];

async function callApi(url, init) {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || "Something went wrong. Please try again.");
  return body;
}

const copyBlocks = (blocks) => JSON.parse(JSON.stringify(blocks || []));

export default function ReferralEmailDesignPage() {
  return (
    <RequirePermission permission="promotions.view">
      <Editor />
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

function Editor() {
  const params = useParams();
  const kind = params?.kind === "reward" ? "reward" : params?.kind === "invite" ? "invite" : null;
  const cfg = kind ? KINDS[kind] : null;
  const { data: session } = useSession();
  const canManage = can(session?.user, "promotions.manage");
  const myEmail = session?.user?.email || "";
  const { currency } = useMoney();

  const [settings, setSettings] = useState(null);
  const [loadedAt, setLoadedAt] = useState(0); // when the settings were loaded: the sample reward's end date counts from it
  const [form, setForm] = useState(null); // { subject, heading, body, design }
  const [saved, setSaved] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState(null);
  const [copied, setCopied] = useState("");
  const codeRef = useRef(null);
  const starters = useMemo(() => (kind ? startersFor(kind) : []), [kind]);

  useEffect(() => {
    if (!cfg) return;
    callApi(`${API}?limit=1`)
      .then((b) => {
        const s = b.settings || {};
        const d = { ...DEFAULT_DESIGN, ...(s[cfg.designKey] || {}) };
        // A design that was never made starts from the first template, so both editors have something to edit.
        const first = startersFor(kind)[0];
        const emptyBlocks = !Array.isArray(d.blocks) || !d.blocks.some((x) => x && x.type !== "footer");
        const next = {
          subject: s[cfg.subjectKey] || "",
          heading: cfg.headingKey ? s[cfg.headingKey] || "" : "",
          body: s[cfg.bodyKey] || "",
          design: {
            mode: d.mode || "classic",
            preheader: d.preheader || (emptyBlocks && !d.html ? first.preheader : ""),
            blocks: emptyBlocks ? copyBlocks(first.blocks) : d.blocks,
            design: d.design || {},
            html: d.html || first.html,
          },
        };
        setSettings(s);
        setLoadedAt(Date.now());
        setForm(next);
        setSaved(JSON.stringify(next));
      })
      .catch((e) => setLoadError(e.message));
  }, [cfg, kind]);

  const dirty = form ? JSON.stringify(form) !== saved : false;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setDesign = (patch) => setForm((f) => ({ ...f, design: { ...f.design, ...patch } }));

  const builderValue = useMemo(() => ({ blocks: form?.design.blocks || [], design: form?.design.design || {} }), [form?.design.blocks, form?.design.design]);

  // Sample values for the builder's live preview (the server fills in the real ones for each customer).
  const sampleMerge = useMemo(() => {
    if (!settings || !kind) return undefined;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const days = Number(settings.rewardValidDays) || 0;
    const vars = kind === "reward"
      ? { firstName: "Alex", code: "RWD-SAMPLE", percent: settings.referrerPercent, expiresAt: days > 0 ? new Date(loadedAt + days * 864e5) : null }
      : { firstName: "Alex", code: "REF-SAMPLE", friendPercent: settings.friendPercent, rewardPercent: settings.referrerPercent, minPurchase: settings.friendMinPurchase };
    return referralTags(kind, vars, { shopUrl: `${origin}/shop`, money: (n) => formatPriceFixed(n, currency) });
  }, [settings, kind, currency, loadedAt]);

  if (!cfg) {
    return (
      <Page>
        <PageHeader title="Email design" />
        <Notice type="error">This email does not exist. <Link href="/admin/marketing/referrals">Back to Refer a Friend</Link></Notice>
      </Page>
    );
  }

  const draft = () => ({ kind, subject: form.subject, ...(cfg.headingKey ? { heading: form.heading } : {}), body: form.body, design: form.design });

  const save = async (e) => {
    e?.preventDefault();
    setBusy("save");
    try {
      const payload = { [cfg.subjectKey]: form.subject, [cfg.bodyKey]: form.body, [cfg.designKey]: form.design };
      if (cfg.headingKey) payload[cfg.headingKey] = form.heading;
      const b = await callApi(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      setSettings(b.settings || settings);
      setSaved(JSON.stringify(form));
      toast.success(form.design.mode === "classic" ? "Saved. This email uses the Classic design." : "Email design saved.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const post = (action) => callApi(`${API}/emails`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...draft() }) });

  const openPreview = async () => {
    setBusy("preview");
    try {
      setPreview(await post("preview"));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      const b = await post("test");
      toast.success(`Test email sent to ${b.to || myEmail}.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const applyStarter = async (s) => {
    const ok = await confirmDialog({ title: "Use this template?", message: `Replace the current design with “${s.name}”? You can still change everything afterwards.`, confirmLabel: "Use template" });
    if (!ok) return;
    setForm((f) => ({
      ...f,
      design: {
        ...f.design,
        mode: f.design.mode === "classic" ? "visual" : f.design.mode,
        preheader: s.preheader,
        blocks: copyBlocks(s.blocks),
        design: {},
        html: s.html,
      },
    }));
  };

  const insertTag = async (tag) => {
    if (form?.design.mode === "html" && codeRef.current) {
      codeRef.current.insert(tag);
      return;
    }
    try {
      await navigator.clipboard.writeText(tag);
      setCopied(tag);
      setTimeout(() => setCopied(""), 2500);
    } catch {
      setCopied("");
    }
  };

  const mode = form?.design.mode;

  return (
    <Page>
      <PageHeader
        title={cfg.title}
        actions={
          <Link href="/admin/marketing/referrals" className="wp-btn" style={{ marginLeft: 8 }}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Refer a Friend
          </Link>
        }
      />
      <p className="wp-desc" style={{ margin: "0 0 12px", maxWidth: 760 }}>{cfg.what} Pick a template, then change anything you like.</p>
      {loadError && <Notice type="error" onDismiss={() => setLoadError("")}>{loadError}</Notice>}

      {!form ? (
        <Postbox title="Email"><Skeleton height={16} width="60%" /></Postbox>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={!canManage || busy === "save"} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            <div className="wp-cols">
              <div className="wp-col-main" style={{ minWidth: 0 }}>
                <Postbox id="rd-content" title="Email content">
                  <Field label="Subject" htmlFor="rd-subj" help={kind === "reward" ? "{percent} and {code} work here too." : "{percent}, {rewardPercent} and {firstName} work here too."}>
                    <input id="rd-subj" type="text" className="wp-input wp-full" maxLength={200} required value={form.subject} onChange={(e) => set({ subject: e.target.value })} />
                  </Field>

                  <div role="tablist" aria-label="Email design" style={{ display: "flex", gap: 4, flexWrap: "wrap", borderBottom: "1px solid #c3c4c7", marginBottom: 12 }}>
                    {MODES.map(([k, label]) => {
                      const on = mode === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          role="tab"
                          aria-selected={on}
                          onClick={() => setDesign({ mode: k })}
                          style={{
                            padding: "6px 12px",
                            border: "1px solid",
                            borderColor: on ? "#c3c4c7" : "#dcdcde",
                            borderBottom: on ? "1px solid #fff" : "1px solid #dcdcde",
                            marginBottom: -1,
                            background: on ? "#fff" : "#f6f7f7",
                            fontWeight: on ? 600 : 400,
                            color: on ? "#1d2327" : "#646970",
                            cursor: "pointer",
                            fontSize: 13,
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {mode === "classic" && (
                    <>
                      <Notice type="info">The Classic design is the plain built-in email: your heading and text, then the code in a box. Pick a template on the right for a designed email.</Notice>
                      {cfg.headingKey && (
                        <Field label="Heading" htmlFor="rd-head">
                          <input id="rd-head" type="text" className="wp-input wp-full" maxLength={200} value={form.heading} onChange={(e) => set({ heading: e.target.value })} />
                        </Field>
                      )}
                      <Field label="Text" htmlFor="rd-body" help="Plain text. Use {firstName}, {code}, {percent}, {store}. Line breaks are kept.">
                        <textarea id="rd-body" className="wp-textarea wp-full" rows={8} maxLength={5000} value={form.body} onChange={(e) => set({ body: e.target.value })} />
                      </Field>
                    </>
                  )}

                  {mode !== "classic" && (
                    <Field label="Preheader" htmlFor="rd-pre" help="The short line most inboxes show next to the subject. Merge tags work here.">
                      <input id="rd-pre" type="text" className="wp-input wp-full" maxLength={300} value={form.design.preheader} onChange={(e) => setDesign({ preheader: e.target.value })} />
                    </Field>
                  )}

                  {mode === "visual" && (
                    <div style={{ border: "1px solid #c3c4c7", minWidth: 0 }}>
                      <EmailBuilder
                        value={builderValue}
                        onChange={({ blocks, design }) => setDesign({ blocks, design })}
                        subject={form.subject}
                        preheader={form.design.preheader}
                        sampleMerge={sampleMerge}
                        height="700px"
                      />
                    </div>
                  )}
                  {mode === "visual" && <p className="wp-desc" style={{ margin: "8px 0 0" }}>Put <code>{"{{code}}"}</code> in a Coupon block to show the customer&rsquo;s code. The footer adds your address and an unsubscribe link.</p>}

                  {mode === "html" && (
                    <>
                      <div style={{ borderTop: "1px solid #1e1e1e" }}>
                        <CodeEditor ref={codeRef} value={form.design.html} onChange={(v) => setDesign({ html: v })} />
                      </div>
                      <p className="wp-desc" style={{ margin: "8px 0 0" }}>Your HTML is sent as written, with the merge tags filled in. Keep <code>{"{{code}}"}</code> in it, or the customer won&rsquo;t see their code.</p>
                    </>
                  )}

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 14, paddingTop: 12, borderTop: "1px solid #f0f0f1" }}>
                    <button type="button" className="wp-btn" onClick={openPreview} disabled={!!busy}>
                      <Eye className="w-4 h-4" aria-hidden="true" /> {busy === "preview" ? "Loading..." : "Preview"}
                    </button>
                    <button type="button" className="wp-btn" onClick={sendTest} disabled={!!busy || !canManage || !myEmail}>
                      <Mail className="w-4 h-4" aria-hidden="true" /> {busy === "test" ? "Sending..." : "Send test email"}
                    </button>
                    <span className="wp-desc">{myEmail ? `Test goes only to you (${myEmail}) with a sample code, as it is on screen.` : "Your account has no email address."}</span>
                  </div>
                </Postbox>
              </div>

              <div className="wp-col-side">
                <Postbox id="rd-save" title="Save">
                  <p className="wp-desc" style={{ margin: "0 0 10px" }}>
                    Customers get: <strong>{MODES.find(([k]) => k === mode)?.[1]}</strong> design.{" "}
                    {dirty ? "You have changes that are not saved yet." : "Everything is saved."}
                  </p>
                  <button type="submit" className="wp-btn wp-btn-primary" disabled={!canManage || busy === "save" || !dirty}>
                    <Save className="w-4 h-4" aria-hidden="true" /> {busy === "save" ? "Saving..." : "Save design"}
                  </button>
                  {!canManage && <p className="wp-desc" style={{ margin: "8px 0 0" }}>You can look at this page but not change it.</p>}
                </Postbox>

                <Postbox id="rd-templates" title="Start from a template">
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                    {starters.map((s) => (
                      <li key={s.key} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <div>
                          <strong>{s.name}</strong>
                          <div className="wp-desc" style={{ margin: 0 }}>{s.description}</div>
                        </div>
                        <button type="button" className="wp-btn wp-btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => applyStarter(s)} disabled={!canManage}>Use</button>
                      </li>
                    ))}
                  </ul>
                  <p className="wp-desc" style={{ margin: "10px 0 0" }}>Replaces the current design (the subject stays).</p>
                </Postbox>

                {mode !== "classic" && (
                  <Postbox id="rd-tags" title="Merge tags">
                    <p className="wp-desc" style={{ margin: "0 0 6px" }}>
                      {mode === "html" ? "Click a tag to insert it at the cursor." : "Click a tag to copy it, then paste it into a block."} Each one is filled in for every customer.
                    </p>
                    {mergeTagsFor(kind).map((g) => (
                      <div key={g.tag} style={{ padding: "6px 0", borderBottom: "1px solid #f0f0f1" }}>
                        <button type="button" onClick={() => insertTag(g.tag)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontFamily: "monospace", fontSize: 12, color: "#2271b1", textAlign: "left", wordBreak: "break-all" }}>{g.tag}</button>
                        {copied === g.tag && <span style={{ marginLeft: 6, fontSize: 12, color: "#008a20" }}>Copied</span>}
                        <div className="wp-small wp-muted">{g.meaning}</div>
                      </div>
                    ))}
                  </Postbox>
                )}
              </div>
            </div>
          </fieldset>
        </form>
      )}

      {preview && <PreviewModal preview={preview} onClose={() => setPreview(null)} />}
    </Page>
  );
}

function PreviewModal({ preview, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Email preview" onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.7)", padding: 12 }}>
      <div style={{ background: "#fff", width: "100%", maxWidth: 680, height: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 5px 15px rgba(0,0,0,.7)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingLeft: 16, borderBottom: "1px solid #dcdcde" }}>
          <h2 style={{ margin: 0, padding: "12px 0", fontSize: 18, fontWeight: 600 }}>Preview</h2>
          <button type="button" onClick={onClose} aria-label="Close preview" style={{ width: 50, height: 50, background: "none", border: 0, borderLeft: "1px solid #dcdcde", fontSize: 22, cursor: "pointer", color: "#787c82" }}>×</button>
        </div>
        <div style={{ padding: "10px 16px", borderBottom: "1px solid #e3e4e8", fontSize: 13, color: "#626b77", display: "flex", flexDirection: "column", gap: 4 }}>
          <strong style={{ color: "#1d2327" }}>{preview.from}</strong>
          <div style={{ color: "#1d2327", fontSize: 15, fontWeight: 700, wordBreak: "break-word" }}>{preview.subject}</div>
          {preview.preheader && <div style={{ wordBreak: "break-word" }}>{preview.preheader}</div>}
          <div>To: alex@example.com · sample code</div>
        </div>
        {/* No allow-scripts and no allow-same-origin: whatever the HTML contains cannot run here. */}
        <iframe title="Email preview" sandbox="" srcDoc={preview.html} style={{ flex: 1, width: "100%", border: 0, background: "#f4f5f7" }} />
      </div>
    </div>
  );
}
