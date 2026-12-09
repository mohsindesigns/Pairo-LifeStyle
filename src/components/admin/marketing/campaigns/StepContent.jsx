"use client";

// Wizard step 3: pick a starting point (starter, saved template or blank), then design the email
// in the drag-and-drop EmailBuilder.
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { FilePlus2, LayoutTemplate, RefreshCcw } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, Notice, Skeleton, useApi } from "@/components/admin/marketing/ui";
import { buildEmail } from "@/components/admin/marketing/builder/email-html";
import { hasContent, previewDoc } from "./utils";

const EmailBuilder = dynamic(() => import("@/components/admin/marketing/builder/EmailBuilder"), {
  ssr: false,
  loading: () => (
    <div className="mk-card" style={{ padding: 16, display: "grid", gap: 12 }}>
      <Skeleton height={36} />
      <Skeleton height={420} />
    </div>
  ),
});

// A live miniature of the template (the builder's own renderer, sample merge values), scaled to fit.
function LiveThumb({ tpl }) {
  const ref = useRef(null);
  const [scale, setScale] = useState(0.34);
  const html = useMemo(() => {
    try {
      const base = typeof window !== "undefined" ? window.location.origin : undefined;
      return previewDoc(buildEmail({ blocks: tpl.blocks, design: tpl.design, subject: tpl.subject, preheader: tpl.preheader, settings: {}, data: {}, preview: true, baseUrl: base }).html);
    } catch {
      return "";
    }
  }, [tpl]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setScale(Math.max(0.2, entry.contentRect.width / 600)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!html) return <LayoutTemplate />;
  return (
    <span ref={ref} style={{ position: "absolute", inset: 0 }}>
      <iframe title="" tabIndex={-1} aria-hidden="true" className="mkc-tpl-frame" srcDoc={html} sandbox="" loading="lazy" style={{ transform: `translateX(-50%) scale(${scale})` }} />
    </span>
  );
}

function TemplateCard({ tpl, onPick, selected }) {
  return (
    <button type="button" className="mkc-tpl" onClick={() => onPick(tpl)} aria-pressed={selected || undefined}>
      <span className="mkc-tpl-thumb" aria-hidden="true">
        {tpl.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element -- a saved thumbnail URL; image optimisation is off site-wide
          <img src={tpl.thumbnail} alt="" loading="lazy" />
        ) : tpl.blank ? (
          <FilePlus2 />
        ) : (
          <LiveThumb tpl={tpl} />
        )}
      </span>
      <span className="mkc-tpl-meta">
        <span className="mkc-tpl-name">{tpl.name}</span>
        <span className="mkc-tpl-sub">{tpl.description || tpl.subject || "Start from an empty email"}</span>
      </span>
    </button>
  );
}

export default function StepContent({ draft, update, disabled }) {
  const api = useApi();
  const [picking, setPicking] = useState(() => !hasContent(draft.blocks));
  const [points, setPoints] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null); // template awaiting "replace content?" confirmation

  useEffect(() => {
    if (!picking || points) return undefined;
    let live = true;
    api("/api/admin/marketing/campaigns/starting-points")
      .then((res) => { if (live) setPoints(res); })
      .catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [api, picking, points]);

  const apply = (tpl) => {
    update({
      blocks: JSON.parse(JSON.stringify(tpl.blocks || [])),
      design: { ...(tpl.design || {}) },
      templateId: tpl.templateId || null,
      ...(!draft.subject.trim() && tpl.subject ? { subject: tpl.subject } : {}),
      ...(!draft.preheader.trim() && tpl.preheader ? { preheader: tpl.preheader } : {}),
    });
    setPicking(false);
    setPending(null);
  };
  const pick = (tpl) => (hasContent(draft.blocks) ? setPending(tpl) : apply(tpl));
  const blank = { id: "blank", blank: true, name: "Blank email", description: "Start from scratch with the block library", blocks: [], design: draft.design || {} };

  if (disabled) {
    return (
      <Notice tone="info" title="Content is locked while the campaign is scheduled">
        Unschedule it (button above) to edit the email. The Review step shows a full preview.
      </Notice>
    );
  }

  if (picking) {
    return (
      <div className="mk-stack">
        <Card
          title="Start from"
          actions={hasContent(draft.blocks) ? <Button size="sm" onClick={() => setPicking(false)}>Back to my email</Button> : null}
        >
          {error && <Notice tone="danger" title="Templates could not be loaded">{error}</Notice>}
          <div className="mk-stack" style={{ gap: 20 }}>
            <div>
              <div className="mkc-section-title"><div>Starter designs</div><div className="mkc-small mkc-muted">Ready-made layouts in the PAIRO style</div></div>
              <div className="mkc-gallery">
                <TemplateCard tpl={blank} onPick={pick} />
                {!points && !error && Array.from({ length: 5 }, (_, i) => <Skeleton key={i} height={208} radius={10} />)}
                {(points?.starters || []).map((t) => <TemplateCard key={t.id} tpl={t} onPick={pick} />)}
              </div>
            </div>
            <div>
              <div className="mkc-section-title"><div>Your saved templates</div><div className="mkc-small mkc-muted">Made in Marketing → Templates</div></div>
              {points && points.templates.length === 0 ? (
                <EmptyState compact icon={LayoutTemplate} title="No saved templates yet" body="Save a design as a template in the Templates section to reuse it here." />
              ) : (
                <div className="mkc-gallery">
                  {(points?.templates || []).map((t) => <TemplateCard key={t.id} tpl={t} onPick={pick} selected={draft.templateId === t.templateId} />)}
                </div>
              )}
            </div>
          </div>
        </Card>
        <ConfirmDialog
          open={Boolean(pending)}
          title="Replace the current content?"
          body={`Your email will be replaced by “${pending?.name}”. The subject and preview text stay as they are.`}
          confirmLabel="Replace content"
          tone="danger"
          onConfirm={() => apply(pending)}
          onCancel={() => setPending(null)}
        />
      </div>
    );
  }

  return (
    <div className="mk-stack">
      <div className="mkc-content-bar">
        <div className="mkc-small mkc-muted">Drag blocks from the library, click one to edit it. Changes save automatically.</div>
        <Button size="sm" icon={RefreshCcw} onClick={() => setPicking(true)}>Change template</Button>
      </div>
      <EmailBuilder
        value={{ blocks: draft.blocks, design: draft.design }}
        onChange={(v) => update({ blocks: v?.blocks || [], design: v?.design || {} })}
        subject={draft.subject}
        preheader={draft.preheader}
      />
    </div>
  );
}
