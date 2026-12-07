"use client";

// The 4-step campaign wizard (/admin/marketing/campaigns/new and /[id]/edit): sticky step bar,
// autosave of the draft, and the send / schedule actions with their confirmations.
//
// /new creates the draft immediately (with the defaults from Marketing settings) and continues on
// /[id]/edit without remounting. A scheduled campaign opens locked: it has to be unscheduled before
// it can be edited (it must then be reviewed and scheduled again).
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarClock, CalendarX2, Check, CircleAlert, CloudUpload, FlaskConical, LoaderCircle, Send,
} from "lucide-react";
import {
  Button, ConfirmDialog, Notice, PageHeader, Skeleton, formatNumber, readableSubject, toast, useApi,
} from "@/components/admin/marketing/ui";
import StepDetails from "./StepDetails";
import StepAudience from "./StepAudience";
import StepContent from "./StepContent";
import StepReview from "./StepReview";
import ScheduleDialog from "./ScheduleDialog";
import { EDITABLE_FIELDS, EMAIL_RE, STEPS, formatWhen, hasContent, timeZoneInfo, toDraft } from "./utils";
import "./campaigns.css";

const editUrl = (id, step) => `/admin/marketing/campaigns/${id}/edit${step && step !== "details" ? `?step=${step}` : ""}`;

function SaveStatus({ save, onRetry, locked }) {
  if (locked) return <div className="mkc-save">Locked while scheduled</div>;
  if (save.state === "saving") return <div className="mkc-save" data-state="saving" role="status"><LoaderCircle className="mk-spin" aria-hidden="true" />Saving…</div>;
  if (save.state === "error") {
    return (
      <div className="mkc-save" data-state="error" role="alert">
        <CircleAlert aria-hidden="true" />Not saved: {save.error}
        <button type="button" className="mk-btn mk-btn--link mk-btn--sm" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (save.state === "dirty") return <div className="mkc-save" data-state="dirty"><CloudUpload aria-hidden="true" />Unsaved changes</div>;
  if (save.state === "saved") return <div className="mkc-save" data-state="saved" role="status"><Check aria-hidden="true" />Saved</div>;
  return <div className="mkc-save" data-state="idle"><Check aria-hidden="true" />Draft saved automatically</div>;
}

function StepBar({ step, done, onGo }) {
  return (
    <nav className="mkc-stepbar" aria-label="Campaign steps">
      <ol className="mkc-steps">
        {STEPS.map((s, i) => {
          const current = s.id === step;
          const isDone = done[s.id] && !current;
          return (
            <li key={s.id}>
              <button type="button" className="mkc-step" aria-current={current ? "step" : undefined} data-done={isDone || undefined} onClick={() => onGo(s.id)}>
                <span className="mkc-step-num" aria-hidden="true">{i + 1}.</span>
                <span className="mkc-step-label">{s.label}</span>
                <span className="mk-sr-only">{`, step ${i + 1} of ${STEPS.length}${isDone ? ", complete" : ""}`}</span>
              </button>
              {i < STEPS.length - 1 && <span className="mkc-step-line" data-done={done[s.id] || undefined} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function WizardSkeleton() {
  return (
    <div className="mk-page" aria-busy="true">
      <Skeleton width={260} height={28} />
      <Skeleton height={46} radius={10} />
      <div className="mkc-split">
        <div className="mk-stack"><Skeleton height={260} radius={10} /><Skeleton height={180} radius={10} /></div>
        <Skeleton height={240} radius={10} />
      </div>
    </div>
  );
}

export default function CampaignWizard({ id: idProp }) {
  const api = useApi();
  const router = useRouter();
  const params = useSearchParams();
  const [id, setId] = useState(idProp || null);
  const [phase, setPhase] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [campaign, setCampaign] = useState(null);
  const [draft, setDraft] = useState(null);
  const [meta, setMeta] = useState(null);
  const [step, setStep] = useState(() => (STEPS.some((s) => s.id === params.get("step")) ? params.get("step") : "details"));
  const [save, setSave] = useState({ state: "idle" });
  const [audienceCount, setAudienceCount] = useState(null);
  const [audienceOptions, setAudienceOptions] = useState(null);
  const [showErrors, setShowErrors] = useState(false);
  const [dialog, setDialog] = useState(null); // "send" | "schedule"
  const [busy, setBusy] = useState("");
  const [previewKey, setPreviewKey] = useState(0);

  const draftRef = useRef(null);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const inflight = useRef(null);
  const createPromise = useRef(null);
  const lockedRef = useRef(false);
  const stepRef = useRef(step);
  useEffect(() => {
    draftRef.current = draft;
    stepRef.current = step;
    lockedRef.current = campaign?.status === "scheduled";
  });

  const applyMeta = useCallback((res) => {
    setCampaign(res.campaign);
    setMeta({ settings: res.settings, readiness: res.readiness, me: res.me, editable: res.editable });
    if (typeof res.readiness?.audienceCount === "number") setAudienceCount(res.readiness.audienceCount);
  }, []);

  // Load the campaign (or create the draft first, on /new).
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let cid = idProp;
        if (!cid) {
          createPromise.current = createPromise.current || api("/api/admin/marketing/campaigns", { method: "POST", body: {} });
          const created = await createPromise.current;
          cid = created.campaign._id;
          if (!live) return;
          setId(cid);
          window.history.replaceState(null, "", editUrl(cid, stepRef.current));
        }
        const res = await api(`/api/admin/marketing/campaigns/${cid}`);
        if (!live) return;
        if (!res.editable) {
          router.replace(`/admin/marketing/campaigns/${cid}`);
          return;
        }
        applyMeta(res);
        setDraft(toDraft(res.campaign));
        setPhase("ready");
      } catch (err) {
        if (live) {
          setLoadError(err.message);
          setPhase("error");
        }
      }
    })();
    return () => { live = false; };
  }, [api, idProp, router, applyMeta]);

  const refreshMeta = useCallback(async () => {
    if (!id) return null;
    try {
      const res = await api(`/api/admin/marketing/campaigns/${id}`);
      applyMeta(res);
      return res;
    } catch {
      return null;
    }
  }, [api, id, applyMeta]);

  // Save the draft now (waits for a save already in flight). → true when everything is saved.
  const flush = useCallback(async () => {
    if (!id || lockedRef.current) return true;
    while (inflight.current) {
      try { await inflight.current; } catch { /* reported by its own call */ }
    }
    if (version.current === savedVersion.current) return true;
    const v = version.current;
    const body = {};
    for (const k of EDITABLE_FIELDS) body[k] = draftRef.current[k];
    setSave({ state: "saving" });
    const p = api(`/api/admin/marketing/campaigns/${id}`, { method: "PATCH", body });
    inflight.current = p;
    try {
      const res = await p;
      savedVersion.current = Math.max(savedVersion.current, v);
      setCampaign((c) => ({ ...c, status: res.campaign.status, scheduledAt: res.campaign.scheduledAt, error: res.campaign.error, updatedAt: res.campaign.updatedAt }));
      setSave({ state: version.current === v ? "saved" : "dirty" });
      return version.current === v;
    } catch (err) {
      setSave({ state: "error", error: err.message });
      if (err.status === 409 && err.data?.code === "not_editable") {
        toast.error(err.message);
        router.replace(`/admin/marketing/campaigns/${id}`);
      }
      return false;
    } finally {
      if (inflight.current === p) inflight.current = null;
    }
  }, [api, id, router]);

  // Debounced autosave.
  useEffect(() => {
    if (phase !== "ready" || !id || version.current === savedVersion.current) return undefined;
    const t = setTimeout(() => { flush(); }, 900);
    return () => clearTimeout(t);
  }, [draft, phase, id, flush]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const onBefore = (e) => {
      if (version.current !== savedVersion.current || inflight.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, []);

  const update = useCallback((patch) => {
    if (lockedRef.current) return;
    version.current += 1;
    setDraft((d) => ({ ...d, ...patch }));
    setSave((s) => (s.state === "saving" ? s : { state: "dirty" }));
  }, []);

  const goTo = useCallback(async (next) => {
    if (!STEPS.some((s) => s.id === next)) return;
    setStep(next);
    if (id) window.history.replaceState(null, "", editUrl(id, next));
    window.scrollTo({ top: 0 });
    if (next === "review") {
      setShowErrors(true);
      await flush();
      await refreshMeta();
      setPreviewKey((k) => k + 1);
    }
  }, [id, flush, refreshMeta]);

  const settings = meta?.settings;
  const locked = campaign?.status === "scheduled";
  const senderEmail = draft ? draft.fromEmail || settings?.fromEmail || meta?.readiness?.sender?.fromEmail || "" : "";
  const done = draft ? {
    details: Boolean(draft.name.trim() && draft.subject.trim() && (draft.fromName || settings?.fromName) && EMAIL_RE.test(senderEmail)),
    audience: audienceCount > 0,
    content: hasContent(draft.blocks),
    review: false,
  } : {};
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const readiness = meta?.readiness;
  const ready = Boolean(readiness?.ready) && save.state !== "error";
  const sandbox = settings?.deliveryMode !== "live";
  const recipients = readiness?.audienceCount ?? audienceCount ?? 0;

  const sendTest = async (to) => {
    setBusy("test");
    try {
      await flush();
      const res = await api(`/api/admin/marketing/campaigns/${id}/test`, { method: "POST", body: { to } });
      const sent = (res.results || []).filter((r) => r.ok).map((r) => r.to);
      toast.success(`Test sent to ${sent.join(", ")}${res.simulated ? " (simulated)" : ""}`);
      await refreshMeta();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const sendNow = async () => {
    setBusy("send");
    try {
      const saved = await flush();
      if (!saved) throw new Error("Your latest changes could not be saved. Try again.");
      const res = await api(`/api/admin/marketing/campaigns/${id}/send`, { method: "POST" });
      version.current = savedVersion.current;
      toast.success(`Sending to ${formatNumber(res.recipients || recipients)} ${res.recipients === 1 ? "person" : "people"}${sandbox ? " (sandbox)" : ""}`);
      router.push(`/admin/marketing/campaigns/${id}`);
    } catch (err) {
      toast.error(err.message);
      setDialog(null);
      await refreshMeta();
    } finally {
      setBusy("");
    }
  };

  const schedule = async (iso) => {
    setBusy("schedule");
    try {
      const saved = await flush();
      if (!saved) throw new Error("Your latest changes could not be saved. Try again.");
      const res = await api(`/api/admin/marketing/campaigns/${id}/schedule`, { method: "POST", body: { scheduledAt: iso } });
      toast.success(`Scheduled for ${formatWhen(res.campaign?.scheduledAt || iso)}`);
      router.push("/admin/marketing/campaigns?status=scheduled");
    } catch (err) {
      toast.error(err.message);
      await refreshMeta();
    } finally {
      setBusy("");
      setDialog(null);
    }
  };

  const unschedule = async () => {
    setBusy("unschedule");
    try {
      await api(`/api/admin/marketing/campaigns/${id}/schedule`, { method: "DELETE" });
      toast.success("Schedule cancelled · you can edit the campaign now");
      await refreshMeta();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const exit = async () => {
    await flush();
    router.push("/admin/marketing/campaigns");
  };

  if (phase === "loading") return <WizardSkeleton />;
  if (phase === "error") {
    return (
      <div className="mk-page">
        <PageHeader breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: "Campaign" }]} title="Campaign" />
        <Notice tone="danger" title="The campaign could not be opened" action={<Button size="sm" href="/admin/marketing/campaigns">Back to campaigns</Button>}>{loadError}</Notice>
      </div>
    );
  }

  const tz = timeZoneInfo();
  const next = STEPS[stepIndex + 1];
  const prev = STEPS[stepIndex - 1];

  return (
    <div className="mk-page">
      <div className="mkc-wizard">
        <PageHeader
          breadcrumbs={[{ label: "Marketing", href: "/admin/marketing" }, { label: "Campaigns", href: "/admin/marketing/campaigns" }, { label: draft.name || "New campaign" }]}
          title={locked ? "Scheduled Campaign" : "Edit Campaign"}
          actions={<Button onClick={exit}>Save and exit</Button>}
        />

        <div className="mkc-tabsrow">
          <StepBar step={step} done={done} onGo={goTo} />
          <SaveStatus save={save} onRetry={() => flush()} locked={locked} />
        </div>

        {locked && (
          <Notice
            tone="info"
            title={`Scheduled for ${formatWhen(campaign.scheduledAt)} (${tz.tz})`}
            action={<Button size="sm" icon={CalendarX2} loading={busy === "unschedule"} onClick={unschedule}>Unschedule to edit</Button>}
          >
            To change anything, unschedule it first. It moves back to drafts and has to be scheduled again from the Review step.
          </Notice>
        )}
        {campaign?.status === "failed" && campaign.error && (
          <Notice tone="danger" title="This campaign could not start">
            {campaign.error} Fix the problem and send it again; editing moves it back to drafts.
          </Notice>
        )}

        <div className="mkc-wiz-body">
          {step === "details" && <StepDetails draft={draft} update={update} settings={settings} defaultFromEmail={meta?.readiness?.sender?.usingDefaultFrom ? meta.readiness.sender.fromEmail : ""} disabled={locked} showErrors={showErrors} />}
          {step === "audience" && <StepAudience audience={draft.audience} onChange={(audience) => update({ audience })} disabled={locked} onCount={setAudienceCount} onOptions={setAudienceOptions} />}
          {step === "content" && <StepContent draft={draft} update={update} disabled={locked} />}
          {step === "review" && (
            <StepReview
              id={id} draft={draft} campaign={campaign} meta={meta} audienceCount={audienceCount} audienceOptions={audienceOptions}
              onGoto={goTo} onTest={sendTest} testing={busy === "test"} refreshKey={previewKey}
            />
          )}
        </div>

        <div className="mkc-wiz-foot">
          <div>
            {prev && <Button onClick={() => goTo(prev.id)}>← {prev.label}</Button>}
          </div>
          <div className="mkc-wiz-foot-right">
            {next ? (
              <Button variant="primary" onClick={() => goTo(next.id)}>Continue to {next.label.toLowerCase()} →</Button>
            ) : (
              <>
                <Button icon={CalendarClock} onClick={() => setDialog("schedule")} disabled={!ready || Boolean(busy)}>{locked ? "Reschedule" : "Schedule"}</Button>
                <Button variant="primary" icon={Send} onClick={() => setDialog("send")} disabled={!ready || Boolean(busy)}>Send now</Button>
              </>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === "send"}
        title={`Send “${readableSubject(draft.subject) || draft.name}” now?`}
        body={
          <div className="mk-stack" style={{ gap: 8 }}>
            <div>
              It goes to exactly <b>{formatNumber(recipients)}</b> {recipients === 1 ? "person" : "people"}
              {draft.audience.consentMode === "all_eligible" ? ", including contacts who never opted in" : ""}. Each gets it once; this cannot be undone,
              but you can stop it while it is sending.
            </div>
            {sandbox ? (
              <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <FlaskConical aria-hidden="true" style={{ width: 15, height: 15, flex: "none", marginTop: 2 }} />
                <div><b>Sandbox mode:</b> sending is simulated. Every message is rendered, logged and tracked, but nothing leaves the server.</div>
              </div>
            ) : (
              <div><b>Live mode:</b> real emails are delivered through your SMTP server.</div>
            )}
          </div>
        }
        confirmLabel={sandbox ? `Send to ${formatNumber(recipients)} (simulated)` : `Send to ${formatNumber(recipients)}`}
        tone="primary"
        busy={busy === "send"}
        onConfirm={sendNow}
        onCancel={() => setDialog(null)}
      />
      {dialog === "schedule" && <ScheduleDialog
        open
        onClose={() => setDialog(null)}
        onConfirm={schedule}
        busy={busy === "schedule"}
        recipients={recipients}
        sandbox={sandbox}
        initial={campaign?.scheduledAt}
      />}
    </div>
  );
}
