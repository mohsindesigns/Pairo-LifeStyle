"use client";

// Drag-and-drop email builder.
//
//   <EmailBuilder value={{ blocks, design }} onChange={({ blocks, design }) => …} subject={…} preheader={…} />
//
// Three panes: block library / layers, the live canvas (the real email HTML from the same renderer
// the server sends with, in an iframe, with a selection overlay) and the settings of the selected
// block or of the whole design. Undo/redo (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y), keyboard moves
// (Alt+↑/↓), duplicate (Ctrl+D), delete (Del), desktop/mobile preview. Below 900 px the panes
// become tabs. Optional prop `height` (CSS length) overrides the automatic "fill the viewport" height.

import "./builder.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors } from "@dnd-kit/core";
import {
  CircleAlert,
  CircleCheck,
  LayoutGrid,
  Layers,
  Monitor,
  Palette,
  Redo2,
  SlidersHorizontal,
  Smartphone,
  TriangleAlert,
  Undo2,
  Braces,
  Eye,
  Mail,
} from "lucide-react";
import { api } from "@/components/admin/marketing/ui";
import { BLOCK_LABELS, cloneBlock, createBlock, dataSignature, normalizeBlocks, validateBlocks } from "./blocks";
import { buildEmail } from "./email-html";
import BuilderCanvas from "./BuilderCanvas";
import { BlockLibraryPanel, LayersPanel } from "./BlockLibrary";
import BlockSettings from "./BlockSettings";
import DesignPanel from "./DesignPanel";
import useEmailHistory from "./useEmailHistory";
import { BlockIcon } from "./icons";

const EMPTY_DESIGN = {};

function collision(args) {
  const id = String(args.active.id);
  if (id.startsWith("lay:")) {
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith("lay:")) });
  }
  return pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id === "canvas") });
}

function pointerOf(event) {
  const a = event.activatorEvent;
  const x = (a?.clientX ?? a?.touches?.[0]?.clientX ?? 0) + (event.delta?.x || 0);
  const y = (a?.clientY ?? a?.touches?.[0]?.clientY ?? 0) + (event.delta?.y || 0);
  return { x, y };
}

const isTyping = (t) => Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "")));

export default function EmailBuilder({ value, onChange, subject = "", preheader = "", height, sampleMerge }) {
  const blocks = useMemo(() => normalizeBlocks(value?.blocks), [value?.blocks]);
  const design = value?.design || EMPTY_DESIGN;
  const { commit, undo, redo, canUndo, canRedo } = useEmailHistory(value, onChange);

  const [sel, setSel] = useState({ id: null, childId: null });
  const [device, setDevice] = useState("desktop");
  const [leftTab, setLeftTab] = useState("blocks");
  const [rightTab, setRightTab] = useState("design");
  const [pane, setPane] = useState("canvas");
  const [mergeMode, setMergeMode] = useState("sample");
  const [remote, setRemote] = useState({ key: null, data: null, settings: null, baseUrl: "", error: null });
  const [drag, setDrag] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const canvasApi = useRef(null);
  const rootRef = useRef(null);
  const issuesRef = useRef(null);
  const dropRef = useRef(null);

  const movable = useMemo(() => blocks.filter((b) => b.type !== "footer"), [blocks]);
  const footer = blocks[blocks.length - 1];
  const selected = blocks.find((b) => b.id === sel.id) || null;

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
    }).html;
  }, [blocks, design, subject, preheader, remote, mergeMode, sampleMerge]);

  const issues = useMemo(() => validateBlocks(blocks), [blocks]);
  const issuesByBlock = useMemo(() => {
    const m = {};
    for (const i of issues) (m[i.blockId] = m[i.blockId] || []).push(i);
    return m;
  }, [issues]);
  const errorCount = issues.filter((i) => i.level === "error").length;

  // ── mutations ──
  const setBlocks = useCallback((next, key) => commit({ blocks: next, design }, key), [commit, design]);
  const setDesign = useCallback((next, key) => commit({ blocks, design: next }, key), [commit, blocks]);

  const select = useCallback((id, childId = null) => {
    setSel({ id: id || null, childId: childId || null });
    if (id) setRightTab("block");
  }, []);

  const scrollToSoon = (id) => {
    setTimeout(() => canvasApi.current?.scrollToBlock(id), 260);
  };

  const insertAt = (block, index) => {
    const list = [...movable];
    list.splice(Math.max(0, Math.min(index, list.length)), 0, block);
    setBlocks([...list, footer]);
    select(block.id);
    scrollToSoon(block.id);
  };

  const addBlock = (type) => {
    const at = selected && selected.type !== "footer" ? movable.findIndex((b) => b.id === selected.id) + 1 : movable.length;
    insertAt(createBlock(type), at);
    setPane("canvas");
  };

  const moveTo = (id, insertion) => {
    const from = movable.findIndex((b) => b.id === id);
    if (from < 0) return;
    let to = insertion > from ? insertion - 1 : insertion;
    to = Math.max(0, Math.min(movable.length - 1, to));
    if (to === from) return;
    const list = [...movable];
    const [b] = list.splice(from, 1);
    list.splice(to, 0, b);
    setBlocks([...list, footer]);
    scrollToSoon(id);
  };

  const moveBy = (id, delta) => {
    const from = movable.findIndex((b) => b.id === id);
    if (from < 0) return;
    const to = from + delta;
    if (to < 0 || to >= movable.length) return;
    moveTo(id, delta > 0 ? to + 1 : to);
  };

  const duplicate = (id) => {
    const i = movable.findIndex((b) => b.id === id);
    if (i < 0) return;
    insertAt(cloneBlock(movable[i]), i + 1);
  };

  const remove = (id) => {
    const i = movable.findIndex((b) => b.id === id);
    if (i < 0) return;
    const list = movable.filter((b) => b.id !== id);
    setBlocks([...list, footer]);
    const next = list[i] || list[i - 1] || null;
    setSel({ id: next ? next.id : null, childId: null });
    if (!next) setRightTab("design");
  };

  const patchBlock = (id, props, field) => {
    setBlocks(
      blocks.map((b) => (b.id === id ? { ...b, props: { ...b.props, ...props } } : b)),
      field ? `${id}:${field}` : undefined
    );
  };

  const onAction = (action, id) => {
    if (action === "up") moveBy(id, -1);
    else if (action === "down") moveBy(id, 1);
    else if (action === "duplicate") duplicate(id);
    else if (action === "delete") remove(id);
  };

  // ── keyboard ──
  const handleKey = (e) => {
    const typing = isTyping(e.target);
    const mod = e.ctrlKey || e.metaKey;
    const key = String(e.key || "").toLowerCase();
    if (mod && !e.altKey && key === "z") {
      if (typing) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && !e.altKey && key === "y") {
      if (typing) return;
      e.preventDefault();
      redo();
      return;
    }
    if (typing || !selected) return;
    const isFooter = selected.type === "footer";
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (!isFooter) moveBy(selected.id, e.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (!mod && !e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const i = blocks.findIndex((b) => b.id === selected.id);
      const next = blocks[i + (e.key === "ArrowUp" ? -1 : 1)];
      if (next) {
        select(next.id);
        canvasApi.current?.scrollToBlock(next.id);
      }
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && !isFooter && !mod) {
      e.preventDefault();
      remove(selected.id);
      return;
    }
    if (mod && key === "d" && !isFooter) {
      e.preventDefault();
      duplicate(selected.id);
      return;
    }
    if (e.key === "Escape") {
      setSel({ id: null, childId: null });
      setRightTab("design");
    }
  };
  const keyRef = useRef(handleKey);
  useEffect(() => {
    keyRef.current = handleKey;
  });
  // Undo/redo also work when nothing in particular has focus (e.g. after a toolbar button was removed).
  useEffect(() => {
    const onDoc = (e) => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = String(e.key || "").toLowerCase();
      if (mod && (k === "z" || k === "y")) keyRef.current(e);
    };
    document.addEventListener("keydown", onDoc);
    return () => document.removeEventListener("keydown", onDoc);
  }, []);

  // Fill the viewport below the builder's top edge (unless a height is given).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || height) return undefined;
    const fit = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty("--eb-height", `calc(100dvh - ${Math.round(Math.min(top, 420) + 16)}px)`);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [height]);

  // Close the issues menu on outside click.
  useEffect(() => {
    if (!issuesOpen) return undefined;
    const onDoc = (e) => {
      if (issuesRef.current && !issuesRef.current.contains(e.target)) setIssuesOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [issuesOpen]);

  // ── drag and drop ──
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const onDragStart = (e) => {
    const d = e.active.data.current || {};
    const type = d.kind === "lib" ? d.type : blocks.find((b) => b.id === d.id)?.type;
    setDrag({ ...d, type, label: BLOCK_LABELS[type] || "Block" });
    dropRef.current = null;
    setDropIndex(null);
  };
  const onDragMove = (e) => {
    const d = e.active.data.current || {};
    if (d.kind === "lay") return;
    const p = pointerOf(e);
    canvasApi.current?.autoScroll(p.y);
    const idx = canvasApi.current?.dropIndexAt(p.x, p.y);
    dropRef.current = idx == null ? null : idx;
    setDropIndex(dropRef.current);
  };
  const onDragEnd = (e) => {
    const d = e.active.data.current || {};
    if (d.kind === "lay") {
      const overId = e.over ? String(e.over.id) : "";
      if (overId.startsWith("lay:") && overId !== String(e.active.id)) {
        const to = movable.findIndex((b) => `lay:${b.id}` === overId);
        const from = movable.findIndex((b) => b.id === d.id);
        if (to >= 0 && from >= 0) moveTo(d.id, to > from ? to + 1 : to);
      }
    } else if (dropRef.current != null) {
      if (d.kind === "lib") insertAt(createBlock(d.type), dropRef.current);
      else if (d.kind === "blk") moveTo(d.id, dropRef.current);
    }
    dropRef.current = null;
    setDrag(null);
    setDropIndex(null);
  };
  const onDragCancel = () => {
    setDrag(null);
    setDropIndex(null);
  };

  const ready = Boolean(remote.data);
  const remoteForPanels = { ...remote, design };

  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={onDragCancel} autoScroll={false}>
      <div
        ref={rootRef}
        className="eb eb-root"
        data-pane={pane}
        style={height ? { "--eb-height": height } : undefined}
        onKeyDown={handleKey}
      >
        <div className="eb-topbar">
          <div className="eb-topbar-group">
            <button type="button" className="eb-iconbtn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 aria-hidden="true" />
            </button>
            <button type="button" className="eb-iconbtn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Redo2 aria-hidden="true" />
            </button>
          </div>
          <span className="eb-divider-v" aria-hidden="true" />
          <div className="eb-seg" role="group" aria-label="Preview size">
            <button type="button" className="eb-seg-btn" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")} title="Desktop preview">
              <Monitor aria-hidden="true" />
              <span className="eb-hide-narrow">Desktop</span>
            </button>
            <button type="button" className="eb-seg-btn" aria-pressed={device === "mobile"} onClick={() => setDevice("mobile")} title="Mobile preview">
              <Smartphone aria-hidden="true" />
              <span className="eb-hide-narrow">Mobile</span>
            </button>
          </div>
          <span className="eb-topbar-spacer" />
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
          <div className="eb-rel" ref={issuesRef}>
            {issues.length === 0 ? (
              <span className="eb-pill eb-pill--ok" role="status" title="No problems found">
                <CircleCheck aria-hidden="true" />
                <span className="eb-hide-narrow">Ready</span>
              </span>
            ) : (
              <button
                type="button"
                className={`eb-pill ${errorCount ? "eb-pill--error" : "eb-pill--warn"}`}
                aria-expanded={issuesOpen}
                aria-haspopup="true"
                onClick={() => setIssuesOpen((v) => !v)}
              >
                {errorCount ? <CircleAlert aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
                {issues.length} to check
              </button>
            )}
            {issuesOpen && issues.length > 0 && (
              <div className="eb-issues-menu" role="dialog" aria-label="Things to check">
                {issues.map((i, n) => {
                  const b = blocks.find((x) => x.id === i.blockId);
                  return (
                    <button
                      key={n}
                      type="button"
                      className="eb-issue"
                      onClick={() => {
                        select(i.blockId, i.childId);
                        setPane("settings");
                        setIssuesOpen(false);
                        canvasApi.current?.scrollToBlock(i.blockId);
                      }}
                    >
                      <span className={`eb-dot eb-dot--${i.level}`} />
                      <span>
                        <span className="eb-issue-block">{b ? BLOCK_LABELS[b.type] : "Block"}</span>
                        <span className="eb-issue-text">{i.message}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="eb-mobile-tabs">
          <div className="eb-seg eb-seg--block" role="tablist" aria-label="Builder panels">
            {[
              { id: "blocks", label: "Blocks", icon: LayoutGrid },
              { id: "canvas", label: "Email", icon: Mail },
              { id: "settings", label: selected ? `Edit ${BLOCK_LABELS[selected.type]}` : "Design", icon: selected ? SlidersHorizontal : Palette },
            ].map((t) => (
              <button key={t.id} type="button" role="tab" className="eb-seg-btn" aria-selected={pane === t.id} onClick={() => setPane(t.id)}>
                <t.icon aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="eb-body">
          <aside className="eb-pane eb-pane--left" aria-label="Blocks">
            <div className="eb-pane-head">
              <div className="eb-seg eb-seg--block" role="tablist" aria-label="Left panel">
                <button type="button" role="tab" className="eb-seg-btn" aria-selected={leftTab === "blocks"} onClick={() => setLeftTab("blocks")}>
                  <LayoutGrid aria-hidden="true" /> Blocks
                </button>
                <button type="button" role="tab" className="eb-seg-btn" aria-selected={leftTab === "layers"} onClick={() => setLeftTab("layers")}>
                  <Layers aria-hidden="true" /> Layers
                </button>
              </div>
            </div>
            <div className="eb-pane-scroll">
              {leftTab === "blocks" ? (
                <BlockLibraryPanel onAdd={addBlock} />
              ) : (
                <LayersPanel
                  blocks={blocks}
                  selectedId={sel.id}
                  issuesByBlock={issuesByBlock}
                  onSelect={(id) => {
                    select(id);
                    canvasApi.current?.scrollToBlock(id);
                  }}
                  onMove={moveBy}
                />
              )}
            </div>
          </aside>

          <section className="eb-pane eb-pane--center" aria-label="Email preview">
            {remote.error && (
              <div className="eb-callout eb-callout--warn" style={{ margin: 8 }}>
                <TriangleAlert aria-hidden="true" />
                <div>{remote.error}</div>
              </div>
            )}
            <BuilderCanvas
              html={html}
              device={device}
              blocks={blocks}
              selectedId={sel.id}
              selectedChildId={sel.childId}
              issuesByBlock={issuesByBlock}
              onSelect={(id, childId) => select(id, childId)}
              onAction={onAction}
              dragging={Boolean(drag) && drag.kind !== "lay"}
              dropIndex={dropIndex}
              apiRef={canvasApi}
              onFrameKeyDown={(e) => keyRef.current(e)}
              subject={subject}
              preheader={preheader}
              storeName={remote.settings?.fromName}
              baseUrl={remote.baseUrl}
              ready={ready}
            />
          </section>

          <aside className="eb-pane eb-pane--right" aria-label="Settings">
            <div className="eb-pane-head">
              <div className="eb-seg eb-seg--block" role="tablist" aria-label="Right panel">
                <button type="button" role="tab" className="eb-seg-btn" aria-selected={rightTab === "block"} onClick={() => setRightTab("block")}>
                  <SlidersHorizontal aria-hidden="true" /> Block
                </button>
                <button type="button" role="tab" className="eb-seg-btn" aria-selected={rightTab === "design"} onClick={() => setRightTab("design")}>
                  <Palette aria-hidden="true" /> Design
                </button>
              </div>
            </div>
            <div className="eb-pane-scroll">
              {rightTab === "design" ? (
                <DesignPanel design={design} brand={remote.settings?.brand} onChange={setDesign} />
              ) : selected ? (
                <BlockSettings
                  key={selected.id}
                  block={selected}
                  issues={issuesByBlock[selected.id] || []}
                  patch={(props, field) => patchBlock(selected.id, props, field)}
                  remote={remoteForPanels}
                  onDuplicate={() => duplicate(selected.id)}
                  onDelete={() => remove(selected.id)}
                  onMove={(d) => moveBy(selected.id, d)}
                  canMoveUp={movable.findIndex((b) => b.id === selected.id) > 0}
                  canMoveDown={(() => {
                    const i = movable.findIndex((b) => b.id === selected.id);
                    return i >= 0 && i < movable.length - 1;
                  })()}
                  openChildId={sel.childId}
                  setOpenChildId={(childId) => setSel((s) => ({ ...s, childId }))}
                />
              ) : (
                <div className="eb-empty-props">
                  <SlidersHorizontal aria-hidden="true" />
                  <p>Select a block in the email to edit it, or add one from the library.</p>
                  <button type="button" className="eb-btn" onClick={() => setRightTab("design")}>
                    <Palette aria-hidden="true" /> Edit the email design
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {drag && drag.kind !== "lay" ? (
          <div className="eb eb-drag-ghost">
            <BlockIcon type={drag.type} />
            {drag.kind === "lib" ? `Add ${drag.label}` : `Move ${drag.label}`}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
