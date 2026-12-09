"use client";

// The shared drag-and-drop block builder behind the email builder and the sign-up form builder.
// What differs between them (block set, settings fields, canvas renderer, design panel) comes in
// through a kit (see emailKit.js) and render props; the rest is the same code path:
//
//   <BlockBuilder kit={…} value={{ blocks, design }} onChange={…} normalize={…} validate={…}
//     Canvas={CanvasComponent} canvasProps={{ … }} renderDesign={({ design, onChange }) => …} />
//
// Canvas gets canvasProps plus { kit, device, blocks, selectedId, selectedChildId, issuesByBlock,
// onSelect, onAction, dragging, dropIndex, apiRef, onFrameKeyDown } (see CanvasShell).
//
// Three panes: block library / layers, the canvas (with a selection overlay) and the settings of
// the selected block or of the whole design. Undo/redo (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y), keyboard
// moves (Alt+↑/↓), duplicate (Ctrl+D), delete (Del), desktop/mobile preview. Below 900 px the panes
// become tabs. `height` (CSS length) overrides the automatic "fill the viewport" height.
// `blocksKey` names the block list being edited inside `value` (the form builder switches between
// its form and thank-you lists); undo/redo covers the whole value.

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
  Mail,
} from "lucide-react";
import { BlockLibraryPanel, LayersPanel } from "./BlockLibrary";
import BlockSettingsFrame from "./BlockSettingsFrame";
import useBuilderHistory from "./useBuilderHistory";

const EMPTY_DESIGN = {};
const NEVER = () => false;

function collision(args) {
  const id = String(args.active.id);
  if (id.startsWith("lay:")) {
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith("lay:")) });
  }
  return pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id === "canvas") });
}

// Where the drag started, plus dnd-kit's delta. Only a fallback: the delta includes the scrolling
// of the dragged element's own containers (the canvas, for a block dragged on it), so while a
// drag runs the real pointer position is tracked instead.
function pointerOf(event) {
  const a = event.activatorEvent;
  const x = (a?.clientX ?? a?.touches?.[0]?.clientX ?? 0) + (event.delta?.x || 0);
  const y = (a?.clientY ?? a?.touches?.[0]?.clientY ?? 0) + (event.delta?.y || 0);
  return { x, y };
}

const isTyping = (t) => Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "")));
const capital = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);

export default function BlockBuilder({
  kit,
  value,
  onChange,
  blocksKey = "blocks",
  normalize,
  validate,
  height,
  Canvas,
  canvasProps,
  renderDesign,
  remote,
  topbarStart = null,
  topbarEnd = null,
  canvasNotice = null,
  canvasIcon: CanvasIcon = Mail,
  className = "",
}) {
  const rawBlocks = value?.[blocksKey];
  const blocks = useMemo(() => normalize(rawBlocks), [normalize, rawBlocks]);
  const design = value?.design || EMPTY_DESIGN;
  const { commit, undo, redo, canUndo, canRedo } = useBuilderHistory(value, onChange);
  const isPinned = useMemo(() => kit.isPinned || NEVER, [kit.isPinned]);
  const noun = kit.noun;

  const [selState, setSelState] = useState({ key: blocksKey, id: null, childId: null });
  // A selection belongs to one block list: switching lists starts with nothing selected.
  const sel = selState.key === blocksKey ? selState : { key: blocksKey, id: null, childId: null };
  const setSel = useCallback(
    (next) => setSelState((cur) => {
      const base = cur.key === blocksKey ? cur : { key: blocksKey, id: null, childId: null };
      const v = typeof next === "function" ? next(base) : next;
      return { ...v, key: blocksKey };
    }),
    [blocksKey]
  );
  const [device, setDevice] = useState("desktop");
  const [leftTab, setLeftTab] = useState("blocks");
  const [rightTab, setRightTab] = useState("design");
  const [pane, setPane] = useState("canvas");
  const [size, setSize] = useState("wide");
  const [drag, setDrag] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const canvasApi = useRef(null);
  const rootRef = useRef(null);
  const issuesRef = useRef(null);
  const dropRef = useRef(null);
  // What is being dragged, as it was when the drag started (dnd-kit clears active.data when the
  // dragged element unmounts), and the pointer's latest position.
  const dragRef = useRef(null);
  const pointerRef = useRef(null);
  const handledKeys = useRef(typeof WeakSet === "undefined" ? null : new WeakSet());

  const movable = useMemo(() => blocks.filter((b) => !isPinned(b)), [blocks, isPinned]);
  const pinned = useMemo(() => blocks.filter((b) => isPinned(b)), [blocks, isPinned]);
  const selected = blocks.find((b) => b.id === sel.id) || null;

  const issues = useMemo(() => validate(blocks), [validate, blocks]);
  const issuesByBlock = useMemo(() => {
    const m = {};
    for (const i of issues) (m[i.blockId] = m[i.blockId] || []).push(i);
    return m;
  }, [issues]);
  const errorCount = issues.filter((i) => i.level === "error").length;

  // ── mutations ──
  const setBlocks = useCallback((next, key) => commit({ ...value, [blocksKey]: next, design }, key), [commit, value, blocksKey, design]);
  const setDesign = useCallback((next, key) => commit({ ...value, [blocksKey]: blocks, design: next }, key), [commit, value, blocksKey, blocks]);

  const select = useCallback(
    (id, childId = null) => {
      setSel({ id: id || null, childId: childId || null });
      if (id) setRightTab("block");
    },
    [setSel]
  );

  const scrollToSoon = (id) => {
    setTimeout(() => canvasApi.current?.scrollToBlock(id), 260);
  };

  const blockedReason = (type) => (kit.cannotAdd ? kit.cannotAdd(type, blocks) : "");

  const insertAt = (block, index) => {
    const list = [...movable];
    list.splice(Math.max(0, Math.min(index, list.length)), 0, block);
    setBlocks([...list, ...pinned]);
    select(block.id);
    scrollToSoon(block.id);
  };

  const addBlock = (type) => {
    if (blockedReason(type)) return;
    const at = selected && !isPinned(selected) ? movable.findIndex((b) => b.id === selected.id) + 1 : movable.length;
    insertAt(kit.createBlock(type), at);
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
    setBlocks([...list, ...pinned]);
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
    if (kit.cannotDuplicate && kit.cannotDuplicate(movable[i])) return;
    insertAt(kit.cloneBlock(movable[i]), i + 1);
  };

  const remove = (id) => {
    const i = movable.findIndex((b) => b.id === id);
    if (i < 0) return;
    const list = movable.filter((b) => b.id !== id);
    setBlocks([...list, ...pinned]);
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
  // Where a key event comes from: the canvas (including the email iframe) and the layers list
  // act on the selected block; the settings pane, top bar and library only get undo / redo; and
  // dialogs or pickers opened from the builder (React portals, outside it in the page) get
  // nothing, so Backspace in a picker or Escape closing it never deletes or deselects a block.
  const zoneOf = (target) => {
    const root = rootRef.current;
    if (!target || !root) return "none";
    if (target.ownerDocument && target.ownerDocument !== root.ownerDocument) return "canvas";
    if (!root.contains(target)) return target === root.ownerDocument.body || target === root.ownerDocument.documentElement ? "page" : "outside";
    if (target.closest(".eb-pane--center")) return "canvas";
    if (target.closest(".eb-layers")) return "layers";
    return "panel";
  };
  const handleKey = (e) => {
    // The same key press can arrive twice (a surface forwards it and it also bubbles here).
    const native = e.nativeEvent || e;
    if (handledKeys.current) {
      if (handledKeys.current.has(native)) return;
      handledKeys.current.add(native);
    }
    if (e.defaultPrevented) return;
    const zone = zoneOf(e.target);
    if (zone === "outside") return;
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
    if (typing || !selected || (zone !== "canvas" && zone !== "layers")) return;
    const locked = isPinned(selected);
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (!locked) moveBy(selected.id, e.key === "ArrowUp" ? -1 : 1);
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
    if ((e.key === "Delete" || e.key === "Backspace") && !locked && !mod) {
      e.preventDefault();
      remove(selected.id);
      return;
    }
    if (mod && key === "d" && !locked) {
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

  // The layout follows the builder's own width, not the window's (the admin menu and page padding
  // take room): narrower than 900 px the panes become tabs, below 1180 px the side panes slim down.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0].contentRect.width;
      const next = w < 900 ? "narrow" : w < 1180 ? "compact" : "wide";
      setSize((s) => (s === next ? s : next));
    });
    ro.observe(el);
    return () => ro.disconnect();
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
  const updateDrop = (p) => {
    const idx = p ? canvasApi.current?.dropIndexAt(p.x, p.y) : null;
    const next = idx == null ? null : idx;
    if (next !== dropRef.current) {
      dropRef.current = next;
      setDropIndex(next);
    }
  };
  const onDragStart = (e) => {
    const d = { ...(e.active.data.current || {}) };
    const type = d.kind === "lib" ? d.type : blocks.find((b) => b.id === d.id)?.type;
    dragRef.current = { ...d, type };
    const a = e.activatorEvent;
    pointerRef.current = a && typeof a.clientX === "number" ? { x: a.clientX, y: a.clientY } : null;
    setDrag({ ...d, type, label: kit.labels[type] || "Block" });
    dropRef.current = null;
    setDropIndex(null);
  };
  const onDragMove = (e) => {
    const d = dragRef.current || e.active.data.current || {};
    if (d.kind === "lay") return;
    updateDrop(pointerRef.current || pointerOf(e));
  };
  const endDrag = () => {
    dragRef.current = null;
    dropRef.current = null;
    pointerRef.current = null;
    setDrag(null);
    setDropIndex(null);
  };
  const onDragEnd = (e) => {
    const d = dragRef.current || e.active.data.current || {};
    if (d.kind === "lay") {
      const overId = e.over ? String(e.over.id) : "";
      if (overId.startsWith("lay:") && overId !== String(e.active.id)) {
        const to = movable.findIndex((b) => `lay:${b.id}` === overId);
        const from = movable.findIndex((b) => b.id === d.id);
        if (to >= 0 && from >= 0) moveTo(d.id, to > from ? to + 1 : to);
      }
    } else {
      // Where the pointer is now (the last move event may be a few pixels behind).
      if (pointerRef.current) updateDrop(pointerRef.current);
      if (dropRef.current != null) {
        if (d.kind === "lib" && !blockedReason(d.type)) insertAt(kit.createBlock(d.type), dropRef.current);
        else if (d.kind === "blk") {
          moveTo(d.id, dropRef.current);
          select(d.id);
        }
      }
    }
    endDrag();
  };
  const onDragCancel = endDrag;

  // While something is dragged towards the canvas: follow the real pointer, and keep scrolling
  // the canvas while the pointer rests near its top or bottom edge.
  const dragKind = drag ? drag.kind : null;
  const updateDropRef = useRef(updateDrop);
  useEffect(() => {
    updateDropRef.current = updateDrop;
  });
  useEffect(() => {
    if (!dragKind || dragKind === "lay") return undefined;
    const onMove = (e) => {
      pointerRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("pointermove", onMove, true);
    let raf = 0;
    const tick = () => {
      const p = pointerRef.current;
      if (p && canvasApi.current?.autoScroll(p.x, p.y)) updateDropRef.current(p);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      cancelAnimationFrame(raf);
    };
  }, [dragKind]);

  const BlockIcon = kit.Icon;

  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={onDragCancel} autoScroll={false}>
      <div
        ref={rootRef}
        className={`eb eb-root${className ? ` ${className}` : ""}`}
        data-pane={pane}
        data-size={size}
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
          {topbarStart}
          <span className="eb-topbar-spacer" />
          {topbarEnd}
          <div
            className="eb-rel"
            ref={issuesRef}
            onKeyDown={(e) => {
              // Escape closes the open menu, whether focus is on the pill or inside the menu.
              if (e.key !== "Escape" || !issuesOpen) return;
              e.preventDefault();
              e.stopPropagation();
              setIssuesOpen(false);
              issuesRef.current?.querySelector("button")?.focus();
            }}
          >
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
                        if (b) {
                          select(i.blockId, i.childId);
                          setPane("settings");
                          canvasApi.current?.scrollToBlock(i.blockId);
                        } else {
                          setRightTab("design");
                          setPane("settings");
                        }
                        setIssuesOpen(false);
                      }}
                    >
                      <span className={`eb-dot eb-dot--${i.level}`} />
                      <span>
                        <span className="eb-issue-block">{b ? kit.labels[b.type] : i.where || "Block"}</span>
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
              { id: "canvas", label: capital(noun), icon: CanvasIcon },
              { id: "settings", label: selected ? `Edit ${kit.labels[selected.type]}` : "Design", icon: selected ? SlidersHorizontal : Palette },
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
                <BlockLibraryPanel kit={kit} onAdd={addBlock} blocks={blocks} />
              ) : (
                <LayersPanel
                  kit={kit}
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

          <section className="eb-pane eb-pane--center" aria-label={`${capital(noun)} preview`}>
            {canvasNotice}
            <Canvas
              {...canvasProps}
              kit={kit}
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
                renderDesign({ design, onChange: setDesign })
              ) : selected ? (
                <BlockSettingsFrame
                  key={selected.id}
                  kit={kit}
                  block={selected}
                  issues={issuesByBlock[selected.id] || []}
                  patch={(props, field) => patchBlock(selected.id, props, field)}
                  remote={remote}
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
                  <p>Select a block in the {noun} to edit it, or add one from the library.</p>
                  <button type="button" className="eb-btn" onClick={() => setRightTab("design")}>
                    <Palette aria-hidden="true" /> Edit the {noun} design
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
