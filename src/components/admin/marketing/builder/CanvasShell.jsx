"use client";

// The canvas of a block builder (shared by the email and the sign-up form builders): a scaled
// "device" with the rendered content (a surface: the email HTML in an iframe, or the storefront's
// React form) and a selection overlay drawn on top. Blocks are found through the data-eb-id
// markers the renderer adds in preview mode (data-eb-parent on blocks inside columns). While
// something is dragged the content ignores the pointer and the overlay shows where it will land.
//
// A surface is rendered by `renderSurface(s)` where s = { frameWidth, frameHeight, scale, report,
// onHover, onPick, onKey, measureRef }. It calls report(rects, height) with each block's box in
// unscaled frame coordinates, onHover(id) / onPick(id, childId) / onKey(e) for pointer and keys,
// and sets measureRef.current to a function that re-measures.
//
// Over the content lies one transparent hit area per block: hovering shows the block, a click
// selects it (or the block inside a column under the pointer) and pressing and dragging moves it,
// like the grip in the selected block's toolbar. Draggables stay mounted while a drag runs: dnd-kit
// forgets the data of a draggable that unmounts mid-drag, which would lose the drop.

import { useCallback, useEffect, useRef, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ArrowDown, ArrowUp, Copy, GripVertical, Lock, Trash2, TriangleAlert } from "lucide-react";

function DragHandle({ id, label }) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: `blk:${id}`, data: { kind: "blk", id } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="eb-iconbtn eb-handle"
      title="Drag to move"
      aria-label={`Drag ${label} to a new position`}
      {...listeners}
      {...attributes}
      tabIndex={-1}
    >
      <GripVertical aria-hidden="true" />
    </button>
  );
}

/** Mouse target over one block: hover, click to select, press and drag to move. */
function BlockHit({ id, rect, locked, label, onHover, onPickAt }) {
  const { listeners, setNodeRef } = useDraggable({ id: `hit:${id}`, data: { kind: "blk", id }, disabled: locked });
  return (
    <div
      ref={setNodeRef}
      className={`eb-hit${locked ? " eb-hit--locked" : ""}`}
      style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
      title={locked ? `${label} (locked): click to see its settings` : `${label}: click to edit, drag to move`}
      aria-hidden="true"
      {...(locked ? {} : listeners)}
      onMouseMove={() => onHover(id)}
      onMouseLeave={() => onHover(null)}
      onClick={(e) => onPickAt(id, e.clientX, e.clientY)}
    />
  );
}

// Rect maps are re-measured often (after renders, image loads, resizes): only a real change
// re-renders the canvas.
const near = (a, b) => Math.abs((a || 0) - (b || 0)) < 0.5;
function sameRects(a, b) {
  const ka = Object.keys(a || {});
  if (!b || ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = a[k];
    const y = b[k];
    if (!y || !near(x.top, y.top) || !near(x.left, y.left) || !near(x.width, y.width) || !near(x.height, y.height) || (x.parent || null) !== (y.parent || null)) return false;
  }
  return true;
}

/** Which block (and child block inside columns) an element belongs to. */
export function blockIdOf(target) {
  const el = target && target.closest ? target.closest("[data-eb-id]") : null;
  if (!el) return { id: null, childId: null };
  const parent = el.getAttribute("data-eb-parent");
  return parent ? { id: parent, childId: el.getAttribute("data-eb-id") } : { id: el.getAttribute("data-eb-id"), childId: null };
}

export default function CanvasShell({
  kit,
  frameWidth,
  device,
  blocks,
  selectedId,
  selectedChildId,
  issuesByBlock,
  onSelect,
  onAction,
  dragging,
  dropIndex,
  apiRef,
  onFrameKeyDown,
  ariaLabel,
  header = null,
  footer = null,
  renderSurface,
  minHeight = 200,
  // "row": blocks may sit side by side (a top bar): drops also look at the pointer's x.
  flow = "column",
}) {
  const scrollRef = useRef(null);
  const wrapRef = useRef(null);
  const rectsRef = useRef({});
  const hoverRef = useRef(null);
  const measureRef = useRef(null);
  const handlersRef = useRef({ onSelect, onFrameKeyDown });
  const scaleRef = useRef(1);
  const [frameHeight, setFrameHeight] = useState(900);
  const [rects, setRects] = useState({});
  const [hoverId, setHoverId] = useState(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const { setNodeRef: setDropRef } = useDroppable({ id: "canvas" });

  const labels = kit.labels;
  const BlockIcon = kit.Icon;
  const isPinned = kit.isPinned || (() => false);
  const gutter = device === "mobile" ? 56 : 32;
  const scale = paneWidth ? Math.min(1, Math.max(0.3, (paneWidth - gutter) / frameWidth)) : 1;

  useEffect(() => {
    handlersRef.current = { onSelect, onFrameKeyDown };
    scaleRef.current = scale;
  });

  const report = useCallback(
    (map, height) => {
      const h = Math.max(minHeight, Math.ceil(height));
      if (!sameRects(map, rectsRef.current)) {
        rectsRef.current = map;
        setRects(map);
      }
      setFrameHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev));
    },
    [minHeight]
  );
  const onHover = useCallback((id) => {
    if (hoverRef.current !== id) {
      hoverRef.current = id;
      setHoverId(id);
    }
  }, []);
  const onPick = useCallback((id, childId) => handlersRef.current.onSelect?.(id, childId), []);
  const onKey = useCallback((e) => handlersRef.current.onFrameKeyDown?.(e), []);

  // Re-measure after a device switch (the content reflows).
  useEffect(() => {
    const run = () => measureRef.current?.();
    const raf = requestAnimationFrame(run);
    const t = setTimeout(run, 300);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [device, frameWidth]);

  // Track the pane width to scale the preview down when it does not fit.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      setPaneWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const order = blocks.filter((b) => !isPinned(b)).map((b) => b.id);

  // Imperative helpers for the builder's drag-and-drop handlers.
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      dropIndexAt(clientX, clientY) {
        const pane = scrollRef.current?.getBoundingClientRect();
        const wrap = wrapRef.current?.getBoundingClientRect();
        if (!pane || !wrap) return null;
        if (clientX < pane.left || clientX > pane.right || clientY < pane.top || clientY > pane.bottom) return null;
        const y = (clientY - wrap.top) / scale;
        if (flow === "row") {
          const x = (clientX - wrap.left) / scale;
          for (let i = 0; i < order.length; i += 1) {
            const r = rectsRef.current[order[i]];
            if (!r) continue;
            if (y < r.top) return i;
            if (y <= r.top + r.height && x < r.left + r.width / 2) return i;
          }
          return order.length;
        }
        for (let i = 0; i < order.length; i += 1) {
          const r = rectsRef.current[order[i]];
          if (r && y < r.top + r.height / 2) return i;
        }
        return order.length;
      },
      // Scrolls the canvas while the pointer is near its top or bottom edge (faster closer to
      // the edge). Returns true when it scrolled.
      autoScroll(clientX, clientY) {
        const el = scrollRef.current;
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (clientX < r.left || clientX > r.right || clientY < r.top - 48 || clientY > r.bottom + 48) return false;
        const edge = Math.min(72, r.height / 4);
        let dy = 0;
        if (clientY < r.top + edge) dy = -Math.ceil(Math.min(1, (r.top + edge - clientY) / edge) * 22);
        else if (clientY > r.bottom - edge) dy = Math.ceil(Math.min(1, (clientY - (r.bottom - edge)) / edge) * 22);
        if (!dy) return false;
        const before = el.scrollTop;
        el.scrollTop = before + dy;
        return el.scrollTop !== before;
      },
      scrollToBlock(id) {
        const el = scrollRef.current;
        const r = rectsRef.current[id];
        const wrap = wrapRef.current;
        if (!el || !r || !wrap) return;
        const top = wrap.offsetTop + r.top * scale;
        const bottom = top + r.height * scale;
        if (top < el.scrollTop + 20 || bottom > el.scrollTop + el.clientHeight - 20) {
          el.scrollTo({ top: Math.max(0, top - 80), behavior: "smooth" });
        }
      },
    };
  });

  let dropY = null;
  if (dragging && dropIndex != null) {
    const firstPinned = blocks.find((b) => isPinned(b) && rects[b.id]);
    if (dropIndex < order.length && rects[order[dropIndex]]) dropY = rects[order[dropIndex]].top;
    else if (order.length && rects[order[order.length - 1]]) {
      const last = rects[order[order.length - 1]];
      dropY = last.top + last.height;
    } else if (firstPinned) dropY = rects[firstPinned.id].top;
    else dropY = 24;
  }
  const dropBox = dropY != null && rects.__content ? rects.__content : null;
  // Side by side: a vertical line before the block (or after the last one).
  let dropV = null;
  if (flow === "row" && dragging && dropIndex != null && order.length) {
    const r = dropIndex < order.length ? rects[order[dropIndex]] : rects[order[order.length - 1]];
    if (r) dropV = { top: r.top, height: r.height, left: dropIndex < order.length ? r.left - 4 : r.left + r.width + 4 };
  }

  // A click on a block selects it, or the block inside one of its columns under the pointer.
  const pickAt = useCallback((id, clientX, clientY) => {
    const wrap = wrapRef.current?.getBoundingClientRect();
    let childId = null;
    if (wrap && scaleRef.current) {
      const x = (clientX - wrap.left) / scaleRef.current;
      const y = (clientY - wrap.top) / scaleRef.current;
      for (const [key, r] of Object.entries(rectsRef.current)) {
        if (r.parent === id && x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height) {
          childId = key;
          break;
        }
      }
    }
    handlersRef.current.onSelect?.(id, childId);
  }, []);

  const sel = selectedId ? rects[selectedId] : null;
  const hov = hoverId && hoverId !== selectedId && !dragging ? rects[hoverId] : null;
  const child = selectedChildId ? rects[selectedChildId] : null;
  const selBlock = blocks.find((b) => b.id === selectedId);
  const hovBlock = blocks.find((b) => b.id === hoverId);
  const selIssues = (issuesByBlock && selectedId && issuesByBlock[selectedId]) || [];
  const idx = order.indexOf(selectedId);
  const inv = 1 / scale;
  const selPinned = selBlock ? isPinned(selBlock) : false;

  return (
    <div
      ref={(node) => {
        scrollRef.current = node;
        setDropRef(node);
      }}
      className={`eb-canvas-scroll${dragging ? " eb-dragging" : ""}`}
      tabIndex={0}
      role="region"
      aria-label={ariaLabel}
    >
      <div className="eb-canvas-inner">
        {typeof header === "function" ? header(scale) : header}
        <div className={`eb-device eb-device--${device}`} style={{ width: frameWidth * scale }}>
          <div className="eb-frame-wrap" style={{ width: frameWidth * scale, height: frameHeight * scale }}>
            <div ref={wrapRef} className="eb-frame-scale" style={{ width: frameWidth, height: frameHeight, transform: scale !== 1 ? `scale(${scale})` : undefined }}>
              {renderSurface({ frameWidth, frameHeight, scale, report, onHover, onPick, onKey, measureRef })}
              <div className="eb-overlay">
                <div className="eb-hits">
                  {blocks.map((b) =>
                    rects[b.id] ? (
                      <BlockHit key={b.id} id={b.id} rect={rects[b.id]} locked={isPinned(b)} label={labels[b.type] || "Block"} onHover={onHover} onPickAt={pickAt} />
                    ) : null
                  )}
                </div>
                {hov && hovBlock && (
                  <div className="eb-box eb-box--hover" style={{ top: hov.top, height: hov.height, left: hov.left, width: hov.width }}>
                    <span className={`eb-chip${hov.top < 24 ? " eb-chip--inside" : ""}`} style={{ transform: `${hov.top < 24 ? "" : "translateY(-100%) "}scale(${inv})`, transformOrigin: "bottom left" }}>
                      <BlockIcon type={hovBlock.type} />
                      {labels[hovBlock.type]}
                    </span>
                  </div>
                )}
                {/* Stays mounted (only hidden) while dragging: its grip may be what is being dragged. */}
                {sel && selBlock && (
                  <div
                    className={`eb-box eb-box--selected${selIssues.some((i) => i.level === "error") ? " eb-box--error" : ""}${dragging ? " eb-box--away" : ""}`}
                    style={{ top: sel.top, height: sel.height, left: sel.left, width: sel.width }}
                  >
                    <span className={`eb-chip${sel.top < 24 ? " eb-chip--inside" : ""}`} style={{ transform: `${sel.top < 24 ? "" : "translateY(-100%) "}scale(${inv})`, transformOrigin: "bottom left", background: selIssues.some((i) => i.level === "error") ? "#d63638" : undefined }}>
                      {selPinned ? <Lock /> : <BlockIcon type={selBlock.type} />}
                      {labels[selBlock.type]}
                      {selPinned ? " · locked" : ""}
                      {selIssues.length > 0 && <TriangleAlert />}
                    </span>
                    {!selPinned && (
                      <div className="eb-toolbar" style={{ transform: `scale(${inv})`, transformOrigin: "top right" }} role="toolbar" aria-label="Block actions">
                        <DragHandle id={selBlock.id} label={labels[selBlock.type]} />
                        <button type="button" className="eb-iconbtn" title="Move up (Alt+↑)" aria-label="Move block up" disabled={idx <= 0} onClick={() => onAction("up", selBlock.id)}>
                          <ArrowUp aria-hidden="true" />
                        </button>
                        <button type="button" className="eb-iconbtn" title="Move down (Alt+↓)" aria-label="Move block down" disabled={idx < 0 || idx >= order.length - 1} onClick={() => onAction("down", selBlock.id)}>
                          <ArrowDown aria-hidden="true" />
                        </button>
                        {!(kit.cannotDuplicate && kit.cannotDuplicate(selBlock)) && (
                          <button type="button" className="eb-iconbtn" title="Duplicate (Ctrl+D)" aria-label="Duplicate block" onClick={() => onAction("duplicate", selBlock.id)}>
                            <Copy aria-hidden="true" />
                          </button>
                        )}
                        <button type="button" className="eb-iconbtn eb-iconbtn--danger" title="Delete (Del)" aria-label="Delete block" onClick={() => onAction("delete", selBlock.id)}>
                          <Trash2 aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {child && !dragging && <div className="eb-box eb-box--child" style={{ top: child.top, height: child.height, left: child.left, width: child.width }} />}
                {dropV ? (
                  <div className="eb-drop-line eb-drop-line--v" style={dropV} />
                ) : (
                  dropY != null && <div className="eb-drop-line" style={dropBox ? { top: dropY, left: dropBox.left, width: dropBox.width, right: "auto" } : { top: dropY }} />
                )}
              </div>
            </div>
          </div>
        </div>
        {footer}
      </div>
    </div>
  );
}

/** Surface: an HTML document (the email) written into a sandboxed iframe. */
export function IframeSurface({ html, frameHeight, report, onHover, onPick, onKey, measureRef, title = "Email preview" }) {
  const frameRef = useRef(null);

  const measure = useCallback(() => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!doc || !doc.body) return;
    const scrollY = doc.defaultView?.scrollY || 0;
    const map = {};
    doc.querySelectorAll("[data-eb-id]").forEach((el) => {
      const r = el.getBoundingClientRect();
      map[el.getAttribute("data-eb-id")] = { top: r.top + scrollY, height: r.height, left: r.left, width: r.width, parent: el.getAttribute("data-eb-parent") || null };
    });
    report(map, Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight));
  }, [report]);

  useEffect(() => {
    measureRef.current = measure;
  });

  // Write the document into the iframe whenever it changes, then wire up hover / click / keys.
  useEffect(() => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!doc || !html) return undefined;
    doc.open();
    doc.write(html);
    doc.close();

    const onMove = (e) => onHover(blockIdOf(e.target).id);
    const onLeave = () => onHover(null);
    const onClick = (e) => {
      e.preventDefault();
      const { id, childId } = blockIdOf(e.target);
      onPick(id, childId);
    };
    const stopDrag = (e) => e.preventDefault();
    const onLoad = () => measure();
    // The email's web font can arrive after the timed measures below; it re-wraps text (taller
    // blocks, taller email) without any load event, so measure again when fonts finish loading.
    const fonts = doc.fonts;
    doc.addEventListener("mousemove", onMove);
    doc.documentElement.addEventListener("mouseleave", onLeave);
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("keydown", onKey);
    doc.addEventListener("dragstart", stopDrag);
    doc.addEventListener("load", onLoad, true);
    fonts?.addEventListener?.("loadingdone", onLoad);
    const raf = requestAnimationFrame(measure);
    const t1 = setTimeout(measure, 150);
    const t2 = setTimeout(measure, 800);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
      doc.removeEventListener("mousemove", onMove);
      doc.documentElement?.removeEventListener("mouseleave", onLeave);
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("keydown", onKey);
      doc.removeEventListener("dragstart", stopDrag);
      doc.removeEventListener("load", onLoad, true);
      fonts?.removeEventListener?.("loadingdone", onLoad);
    };
  }, [html, measure, onHover, onPick, onKey]);

  return <iframe ref={frameRef} className="eb-frame" title={title} sandbox="allow-same-origin" style={{ height: frameHeight }} />;
}

/**
 * Surface: React content rendered straight into the page (the sign-up form). Clicks are caught
 * before they reach the content (no typing, submitting or closing while editing). An element
 * marked data-eb-content gives the area the drop line spans.
 */
export function DomSurface({ children, scale, report, onHover, onPick, onKey, measureRef, label = "Preview", className = "" }) {
  const rootRef = useRef(null);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    const s = scale || 1;
    const map = {};
    const at = (el) => {
      const r = el.getBoundingClientRect();
      return { top: (r.top - box.top) / s, height: r.height / s, left: (r.left - box.left) / s, width: r.width / s };
    };
    root.querySelectorAll("[data-eb-id]").forEach((el) => {
      map[el.getAttribute("data-eb-id")] = { ...at(el), parent: el.getAttribute("data-eb-parent") || null };
    });
    const content = root.querySelector("[data-eb-content]");
    if (content) map.__content = at(content);
    report(map, root.scrollHeight);
  }, [report, scale]);

  useEffect(() => {
    measureRef.current = measure;
  });

  // Measure after every render, when anything inside resizes and when images load.
  useEffect(() => {
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => measure());
      ro.observe(root);
      if (root.firstElementChild) ro.observe(root.firstElementChild);
    }
    const onLoad = () => measure();
    root.addEventListener("load", onLoad, true);
    const t = setTimeout(measure, 400);
    return () => {
      ro?.disconnect();
      root.removeEventListener("load", onLoad, true);
      clearTimeout(t);
    };
  }, [measure]);

  return (
    // The wrapper only routes pointer events to the builder; the content itself is inert.
    <div
      ref={rootRef}
      className={`eb-dom-surface ${className}`}
      aria-label={label}
      onMouseMove={(e) => onHover(blockIdOf(e.target).id)}
      onMouseLeave={() => onHover(null)}
      onClickCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const { id, childId } = blockIdOf(e.target);
        onPick(id, childId);
      }}
      onSubmitCapture={(e) => e.preventDefault()}
      onKeyDown={onKey}
      onDragStart={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}
