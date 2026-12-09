"use client";

// Edit one sign-up form: Content | Display rules | After sign-up | Sign-ups (n), with a live
// preview beside the first three and "Preview on site" (the real storefront in a panel).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { PageHeader, Button, Notice, StatusBadge, api, toast, formatNumber, formatPercent } from "@/components/admin/marketing/ui";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { can } from "@/lib/rbac";
import { blankForm, FOOTER_STYLE, DEFAULT_STYLE } from "@/lib/signupForms/defaults";
import { checkFormHtml } from "@/lib/signupForms/html";
import { checkFormBlocks } from "@/lib/signupForms/blocks";
import ContentTab from "./ContentTab";
import RulesTab from "./RulesTab";
import AfterTab from "./AfterTab";
import SignupsTab from "./SignupsTab";
import LivePreview from "./LivePreview";
import SitePreviewPanel from "./SitePreviewPanel";
import "./forms.css";

const EDITABLE_KEYS = ["name", "status", "type", "kind", "contentMode", "visual", "announcement", "html", "htmlTemplate", "blocks", "rules", "afterSignup"];

function pickEditable(doc) {
  const base = blankForm(doc?.type);
  const out = {};
  for (const k of EDITABLE_KEYS) {
    const v = doc?.[k];
    if (k === "blocks") {
      // The saved drag & drop content as it is (never mixed with a starter); null when there is none.
      out.blocks = v && typeof v === "object" ? v : null;
      continue;
    }
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object") {
      out[k] = { ...base[k], ...v };
    } else out[k] = v === undefined ? base[k] : v;
  }
  out.visual = { ...out.visual, fields: { ...base.visual.fields, ...(doc?.visual?.fields || {}) }, style: { ...base.visual.style, ...(doc?.visual?.style || {}) } };
  out.rules = {
    ...out.rules,
    pages: { ...base.rules.pages, ...(doc?.rules?.pages || {}) },
    trigger: { ...base.rules.trigger, ...(doc?.rules?.trigger || {}) },
    audience: { ...base.rules.audience, ...(doc?.rules?.audience || {}) },
    frequency: { ...base.rules.frequency, ...(doc?.rules?.frequency || {}) },
  };
  out.afterSignup = {
    ...out.afterSignup,
    reward: { ...base.afterSignup.reward, ...(doc?.afterSignup?.reward || {}), personal: { ...base.afterSignup.reward.personal, ...(doc?.afterSignup?.reward?.personal || {}) } },
    success: { ...base.afterSignup.success, ...(doc?.afterSignup?.success || {}) },
  };
  return out;
}

/** Immutable set at a dotted path: setIn(obj, "visual.style.background", "#fff"). */
function setIn(obj, path, value) {
  const [head, ...rest] = path.split(".");
  if (!rest.length) return { ...obj, [head]: value };
  return { ...obj, [head]: setIn(obj?.[head] || {}, rest.join("."), value) };
}

export default function FormEditor({ id }) {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  // View only once the session says so: while it is still loading nothing is locked (the API
  // checks the permission again on save), and a missing right is said, not just greyed out.
  const viewOnly = sessionStatus === "authenticated" && !can(session?.user, "marketing.edit");
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState("");
  const [meta, setMeta] = useState({ stats: null, signupCount: 0, legacyKey: null });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  // One save at a time (the button, Make live / Switch to draft and Ctrl+S share it).
  const savingRef = useRef(false);
  const shortcutRef = useRef(null);
  const [tab, setTab] = useState(() => {
    if (typeof window === "undefined") return "content";
    const t = new URLSearchParams(window.location.search).get("tab");
    return ["content", "rules", "after", "signups"].includes(t) ? t : "content";
  });
  const [device, setDevice] = useState("desktop");
  const [state, setState] = useState("form");
  const [options, setOptions] = useState(null);
  const [sitePreview, setSitePreview] = useState(false);

  useEffect(() => {
    let alive = true;
    api(`/api/admin/marketing/forms/${id}`)
      .then((res) => {
        if (!alive) return;
        const f = pickEditable(res.form);
        setForm(f);
        setSaved(JSON.stringify(f));
        setMeta({ stats: res.form.stats, signupCount: res.signupCount, legacyKey: res.form.legacyKey || null });
      })
      .catch((err) => alive && setError(err.message));
    api("/api/admin/marketing/forms/options")
      .then((res) => alive && setOptions(res))
      .catch(() => alive && setOptions({ coupons: [], lists: [], automations: [], forms: [] }));
    return () => {
      alive = false;
    };
  }, [id]);

  const dirty = form && JSON.stringify(form) !== saved;

  // Unsaved changes: closing the tab or reloading gets the browser's warning; in-app links (the
  // admin menu, breadcrumbs, "All sign-up forms") change pages without unloading, so they ask in
  // the app's own dialog first instead of silently dropping the changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      // Links inside the previews (live preview, builder canvas) do nothing there.
      if (a.closest(".mkfo-stage, .eb-canvas-scroll")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      confirmDialog({
        title: "Leave without saving?",
        message: "Your changes to this form are not saved yet. If you leave now, they are lost.",
        confirmLabel: "Leave without saving",
        cancelLabel: "Stay on this page",
        danger: true,
      }).then((leave) => {
        if (leave) router.push(url.pathname + url.search + url.hash);
      });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, router]);

  const set = useCallback((path, value) => setForm((f) => setIn(f, path, value)), []);

  const changeType = (type) => {
    setForm((f) => {
      let next = { ...f, type };
      if (!["popup", "slidein", "topbar"].includes(type)) next.kind = "signup";
      // Footer forms sit on the black footer: switch untouched default colours to the footer's.
      const st = f.visual?.style || {};
      const isDefault = (s, ref) => Object.keys(ref).every((k) => String(s[k] || "").toLowerCase() === String(ref[k]).toLowerCase());
      if (type === "footer" && isDefault(st, DEFAULT_STYLE)) next = setIn(next, "visual.style", { ...FOOTER_STYLE });
      if (type !== "footer" && f.type === "footer" && isDefault(st, FOOTER_STYLE)) next = setIn(next, "visual.style", { ...DEFAULT_STYLE });
      return next;
    });
  };

  const htmlProblem = form && form.kind !== "announcement" && form.contentMode === "html" && !checkFormHtml(form.html).ok;
  const blocksProblem = form && form.kind !== "announcement" && form.contentMode === "blocks" && !checkFormBlocks(form.blocks).ok;

  const save = async (patch = {}) => {
    if (!form || savingRef.current) return;
    const body = { ...form, ...patch };
    // A live form has to stay complete: a plain save is refused too (say so, and how to get out).
    const stayLive = body.status === "live" && patch.status !== "live";
    if (body.status === "live" && body.kind !== "announcement" && body.contentMode === "html" && !checkFormHtml(body.html).ok) {
      toast.error(
        stayLive
          ? "Not saved: this form is live, so its HTML has to keep {{ form_start }}, {{ email_input }}, {{ submit_button }} and {{ form_end }}. Put them back, or switch the form to draft first."
          : "The HTML needs {{ form_start }}, {{ email_input }}, {{ submit_button }} and {{ form_end }} before the form can go live.",
        { duration: 7000 }
      );
      setTab("content");
      return;
    }
    if (body.status === "live" && body.kind !== "announcement" && body.contentMode === "blocks" && !checkFormBlocks(body.blocks).ok) {
      toast.error(
        stayLive
          ? "Not saved: this form is live, so it has to keep one Email field and one Submit button. Add them back in the drag & drop builder, or switch the form to draft first."
          : "Add an Email field and a Submit button in the drag & drop builder before the form can go live.",
        { duration: 7000 }
      );
      setTab("content");
      return;
    }
    if (!String(body.name || "").trim()) {
      toast.error("Give the form a name.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    const sent = JSON.stringify(form);
    try {
      const res = await api(`/api/admin/marketing/forms/${id}`, { method: "PUT", body });
      const stored = pickEditable(res.form);
      const storedJson = JSON.stringify(stored);
      // Edits made while the request ran are not in the response: keep them on screen (and still
      // unsaved) instead of replacing them with the copy that was sent. Otherwise keep the same
      // objects when nothing changed on the server, so the builder keeps its undo history.
      setForm((cur) => (JSON.stringify(cur) !== sent ? { ...cur, ...patch } : JSON.stringify(body) === storedJson ? body : stored));
      setSaved(storedJson);
      setMeta((m) => ({ ...m, stats: res.form.stats }));
      toast.success(patch.status === "live" ? "The form is live on the site." : patch.status === "draft" ? "The form is now a draft and no longer shows." : "Changes saved.");
    } catch (err) {
      toast.error(err.message, { duration: 6000 });
      if (err.data?.field === "html" || err.data?.field === "blocks") setTab("content");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Ctrl/Cmd + S saves (instead of the browser's "Save page as").
  useEffect(() => {
    shortcutRef.current = () => {
      if (!viewOnly && dirty) save();
    };
  });
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || "").toLowerCase() === "s") {
        e.preventDefault();
        shortcutRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tabs = useMemo(
    () => [
      ["content", "Content"],
      ["rules", "Display rules"],
      ["after", "After sign-up"],
      ["signups", `Sign-ups (${formatNumber(meta.signupCount)})`],
    ],
    [meta.signupCount]
  );

  if (!form) {
    return (
      <div className="mk-page mkfo">
        <PageHeader breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Sign-up forms", href: "/admin/marketing/forms" }, { label: "Edit" }]} title="Edit sign-up form" />
        {error ? <Notice tone="danger" title="This form could not be loaded.">{error}</Notice> : <p className="mk-muted">Loading…</p>}
      </div>
    );
  }

  const live = form.status === "live";
  const wide = tab === "content" && form.contentMode === "blocks" && form.kind !== "announcement";
  return (
    <div className="mk-page mkfo">
      <PageHeader
        breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Sign-up forms", href: "/admin/marketing/forms" }, { label: form.name || "Edit" }]}
        title="Edit sign-up form"
      />
      <Link href="/admin/marketing/forms" className="mk-small-link">
        ← All sign-up forms
      </Link>
      <div className="mkfo-head">
        <label htmlFor="pf-name" className="mk-sr-only">Form name</label>
        <input id="pf-name" className="mk-input mkfo-head-name" value={form.name} maxLength={120} onChange={(e) => set("name", e.target.value)} disabled={viewOnly} />
        <StatusBadge status={live ? "active" : "draft"} label={live ? "Live" : "Draft"} />
        {dirty && <span className="mk-hint">Unsaved changes</span>}
        <div className="mkfo-head-actions">
          <Button onClick={() => setSitePreview(true)}>Preview on site</Button>
          {!viewOnly &&
            (live ? (
              <Button onClick={() => save({ status: "draft" })} disabled={saving}>Switch to draft</Button>
            ) : (
              <Button
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: "Make this form live?",
                    message: dirty ? "Your unsaved changes are saved too, and the form starts showing on the site under its display rules." : "It starts showing on the site under its display rules.",
                    confirmLabel: "Make live",
                  });
                  if (ok) save({ status: "live" });
                }}
                disabled={saving}
              >
                Make live
              </Button>
            ))}
          {!viewOnly && (
            <Button variant="primary" loading={saving} onClick={() => save()} disabled={!dirty && !saving} title="Save changes (Ctrl+S)">
              Save changes
            </Button>
          )}
        </div>
      </div>
      {viewOnly && <Notice tone="info">View only: you need Marketing edit rights to change this form.</Notice>}
      {meta.legacyKey && (
        <Notice tone="info">This form was created from the old Settings › General › Popup when sign-up forms arrived. It keeps showing exactly as before until you change it.</Notice>
      )}
      {meta.stats && (
        <p className="mk-hint" style={{ margin: "0 0 10px" }}>
          Last 30 days: {formatNumber(meta.stats.views)} views · {formatNumber(meta.stats.signups)} sign-ups{meta.stats.views ? ` · ${formatPercent(meta.stats.rate)} rate` : ""}
        </p>
      )}
      {htmlProblem && tab !== "content" && (
        <Notice tone="warning">
          The HTML code is missing a required tag (see the checks on the Content tab), so {live ? "changes to this live form cannot be saved until it is fixed (or switch it to draft)" : "this form cannot go live yet"}.
        </Notice>
      )}
      {blocksProblem && (
        <Notice tone="warning">
          {live ? "This form is live, so the drag & drop form has to keep an Email field and a Submit button" : "The drag & drop form needs an Email field and a Submit button"}
          {tab === "content" ? " (see “to check” in the builder)" : " (Content tab)"}
          {live ? ". Changes cannot be saved until both are back, or until you switch the form to draft." : " before it can go live."}
        </Notice>
      )}

      <div className="mkfo-tabs" role="tablist" aria-label="Form sections">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="mkfo-tab" onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "signups" ? (
        <SignupsTab formId={id} />
      ) : (
        <fieldset disabled={viewOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {/* The drag & drop builder needs the full width: its canvas is the live preview. */}
          <div className={`mkfo-cols${wide ? " mkfo-cols--wide" : ""}`}>
            <div style={{ minWidth: 0 }}>
              {tab === "content" && <ContentTab form={form} set={set} onTypeChange={changeType} />}
              {tab === "rules" && <RulesTab form={form} set={set} />}
              {tab === "after" && <AfterTab form={form} set={set} options={options} />}
            </div>
            {!wide && (
              <aside className="mkfo-sticky" aria-label="Live preview">
                <LivePreview form={form} device={device} onDevice={setDevice} state={state} onState={setState} />
              </aside>
            )}
          </div>
        </fieldset>
      )}

      {sitePreview && <SitePreviewPanel form={{ ...form, _id: id }} onClose={() => setSitePreview(false)} />}
    </div>
  );
}
