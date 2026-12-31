"use client";

// Drag-and-drop email builder.
//
//   <EmailBuilder value={{ blocks, design }} onChange={({ blocks, design }) => …} subject={…} preheader={…} />
//
// The shared BlockBuilder (library / layers, canvas, settings, undo, keyboard, drag and drop) with
// the email kit: the canvas is the real email HTML from the same renderer the server sends with,
// in an iframe, with a selection overlay; the design panel holds the email's accent, backgrounds,
// font and corners. Optional prop `height` (CSS length) overrides the automatic "fill the viewport"
// height.

import { useEffect, useMemo, useState } from "react";
import { Braces, Eye, TriangleAlert } from "lucide-react";
import { api } from "@/components/admin/marketing/ui";
import { dataSignature, normalizeBlocks, validateBlocks } from "./blocks";
import { buildEmail } from "./email-html";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import BlockBuilder from "./BlockBuilder";
import BuilderCanvas from "./BuilderCanvas";
import DesignPanel from "./DesignPanel";
import { EMAIL_KIT } from "./emailKit";

const EMPTY_DESIGN = {};

export default function EmailBuilder({ value, onChange, subject = "", preheader = "", height, sampleMerge }) {
  const storeCurrency = useStoreCurrency();
  const blocks = useMemo(() => normalizeBlocks(value?.blocks), [value?.blocks]);
  const design = value?.design || EMPTY_DESIGN;
  // Only the two parts the builder edits (parents may pass a fresh wrapper on every render).
  const builderValue = useMemo(() => ({ blocks: value?.blocks, design }), [value?.blocks, design]);

  const [mergeMode, setMergeMode] = useState("sample");
  const [remote, setRemote] = useState({ key: null, data: null, settings: null, baseUrl: "", error: null });

  // ── resolved data (products, journal posts, settings) for the live preview ──
  const dataKey = blocks
    .filter((b) => b.type === "products" || b.type === "blog")
    .map((b) => `${b.id}=${dataSignature(b)}`)
    .join("|");
  useEffect(() => {
    if (remote.data && remote.key === dataKey) return undefined;
    let cancelled = false;
    const wanted = blocks.filter((b) => b.type === "products" || b.type === "blog");
    const t = setTimeout(
      async () => {
        try {
          const res = await api("/api/admin/marketing/render", { method: "POST", body: { blocks: wanted, include: ["data"] } });
          if (!cancelled) setRemote({ key: dataKey, data: res.data || {}, settings: res.settings || {}, baseUrl: res.baseUrl || window.location.origin, error: null });
        } catch (e) {
          if (!cancelled) {
            setRemote((r) => ({ key: dataKey, data: r.data || {}, settings: r.settings || {}, baseUrl: r.baseUrl || window.location.origin, error: e.message || "Could not load products and posts." }));
          }
        }
      },
      remote.data ? 250 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [dataKey, blocks, remote.data, remote.key]);

  const html = useMemo(() => {
    if (!remote.data) return "";
    return buildEmail({
      blocks,
      design,
      subject,
      preheader,
      settings: remote.settings,
      data: remote.data,
      preview: true,
      baseUrl: remote.baseUrl,
      mergePreview: mergeMode,
      sampleMerge,
      currency: storeCurrency,
    }).html;
  }, [blocks, design, subject, preheader, remote, mergeMode, sampleMerge, storeCurrency]);

  const ready = Boolean(remote.data);
  const remoteForPanels = { ...remote, design };

  return (
    <BlockBuilder
      kit={EMAIL_KIT}
      value={builderValue}
      onChange={onChange}
      normalize={normalizeBlocks}
      validate={validateBlocks}
      height={height}
      remote={remoteForPanels}
      topbarEnd={
        <div className="eb-seg" role="group" aria-label="Merge tags in the preview">
          <button type="button" className="eb-seg-btn" aria-pressed={mergeMode === "sample"} onClick={() => setMergeMode("sample")} title="Show merge tags with sample values (Alex Morgan)">
            <Eye aria-hidden="true" />
            <span className="eb-hide-narrow">Sample</span>
          </button>
          <button type="button" className="eb-seg-btn" aria-pressed={mergeMode === "raw"} onClick={() => setMergeMode("raw")} title="Show the merge tags themselves">
            <Braces aria-hidden="true" />
            <span className="eb-hide-narrow">Tags</span>
          </button>
        </div>
      }
      canvasNotice={
        remote.error && (
          <div className="eb-callout eb-callout--warn" style={{ margin: 8 }}>
            <TriangleAlert aria-hidden="true" />
            <div>{remote.error}</div>
          </div>
        )
      }
      Canvas={BuilderCanvas}
      canvasProps={{ html, subject, preheader, storeName: remote.settings?.fromName, baseUrl: remote.baseUrl, ready }}
      renderDesign={({ design: d, onChange: setDesign }) => <DesignPanel design={d} brand={remote.settings?.brand} onChange={setDesign} />}
    />
  );
}
