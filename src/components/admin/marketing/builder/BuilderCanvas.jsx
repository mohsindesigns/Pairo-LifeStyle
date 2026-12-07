"use client";

// The builder canvas: the real email HTML (same renderer as the send) in an iframe, with a selection
// overlay drawn on top. Blocks are found through the data-eb-id markers the renderer adds in preview
// mode. While something is dragged the iframe ignores the pointer and the overlay shows where the
// block will land.

import { useCallback, useEffect, useRef, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ArrowDown, ArrowUp, Copy, GripVertical, Lock, Trash2, TriangleAlert } from "lucide-react";
import { BLOCK_LABELS } from "./blocks";
import { BlockIcon } from "./icons";
import { applySampleMerge } from "./email-html";

export const FRAME_WIDTH = { desktop: 680, mobile: 375 };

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

export default function BuilderCanvas({
  html,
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
  subject,
  preheader,
  storeName,
  baseUrl,
  ready,
}) {
  const frameRef = useRef(null);
  const scrollRef = useRef(null);
  const wrapRef = useRef(null);
  const rectsRef = useRef({});
  const hoverRef = useRef(null);
  const handlersRef = useRef({ onSelect, onFrameKeyDown });
  const [frameHeight, setFrameHeight] = useState(900);
  const [rects, setRects] = useState({});
  const [hoverId, setHoverId] = useState(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const { setNodeRef: setDropRef } = useDroppable({ id: "canvas" });

  useEffect(() => {
    handlersRef.current = { onSelect, onFrameKeyDown };
  });

  const frameWidth = FRAME_WIDTH[device] || FRAME_WIDTH.desktop;
  const gutter = device === "mobile" ? 56 : 32;
  const scale = paneWidth ? Math.min(1, Math.max(0.3, (paneWidth - gutter) / frameWidth)) : 1;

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
    const h = Math.max(200, Math.ceil(Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight)));
    rectsRef.current = map;
    setRects(map);
    setFrameHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev));
  }, []);

  // Write the email into the iframe whenever it changes, then wire up hover / click / keys.
  useEffect(() => {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    if (!doc || !html) return undefined;
    doc.open();
    doc.write(html);
    doc.close();

    const topIdOf = (target) => {
      const el = target && target.closest ? target.closest("[data-eb-id]") : null;
      if (!el) return { id: null, childId: null };
      const parent = el.getAttribute("data-eb-parent");
      return parent ? { id: parent, childId: el.getAttribute("data-eb-id") } : { id: el.getAttribute("data-eb-id"), childId: null };
    };
    const onMove = (e) => {
      const { id } = topIdOf(e.target);
      if (hoverRef.current !== id) {
        hoverRef.current = id;
        setHoverId(id);
      }
    };
    const onLeave = () => {
      hoverRef.current = null;
      setHoverId(null);
    };
    const onClick = (e) => {
      e.preventDefault();
      const { id, childId } = topIdOf(e.target);
      handlersRef.current.onSelect?.(id, childId);
    };
    const onKey = (e) => handlersRef.current.onFrameKeyDown?.(e);
    const stopDrag = (e) => e.preventDefault();
    const onLoad = () => measure();
    doc.addEventListener("mousemove", onMove);
    doc.documentElement.addEventListener("mouseleave", onLeave);
    doc.addEventListener("click", onClick, true);
    doc.addEventListener("keydown", onKey);
    doc.addEventListener("dragstart", stopDrag);
    doc.addEventListener("load", onLoad, true);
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
    };
  }, [html, measure]);

  // Re-measure after a device switch (the email reflows).
  useEffect(() => {
    const raf = requestAnimationFrame(measure);
    const t = setTimeout(measure, 300);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [device, measure]);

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

  const order = blocks.filter((b) => b.type !== "footer").map((b) => b.id);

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
        for (let i = 0; i < order.length; i += 1) {
          const r = rectsRef.current[order[i]];
          if (r && y < r.top + r.height / 2) return i;
        }
        return order.length;
      },
      autoScroll(clientY) {
        const el = scrollRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (clientY < r.top + 56) el.scrollTop -= 14;
        else if (clientY > r.bottom - 56) el.scrollTop += 14;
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
    if (dropIndex < order.length && rects[order[dropIndex]]) dropY = rects[order[dropIndex]].top;
    else if (order.length && rects[order[order.length - 1]]) {
      const last = rects[order[order.length - 1]];
      dropY = last.top + last.height;
    } else dropY = 60;
  }

  const sel = selectedId ? rects[selectedId] : null;
  const hov = hoverId && hoverId !== selectedId && !dragging ? rects[hoverId] : null;
  const child = selectedChildId ? rects[selectedChildId] : null;
  const selBlock = blocks.find((b) => b.id === selectedId);
  const hovBlock = blocks.find((b) => b.id === hoverId);
  const selIssues = (issuesByBlock && selectedId && issuesByBlock[selectedId]) || [];
  const idx = order.indexOf(selectedId);
  const inv = 1 / scale;

  const subjectShown = applySampleMerge(subject || "", { base: baseUrl, storeName, attr: false });
  const preShown = applySampleMerge(preheader || "", { base: baseUrl, storeName, attr: false });

  return (
    <div
      ref={(node) => {
        scrollRef.current = node;
        setDropRef(node);
      }}
      className={`eb-canvas-scroll${dragging ? " eb-dragging" : ""}`}
      tabIndex={0}
      role="region"
      aria-label="Email preview. Click a block to edit it; Alt+Arrow keys move the selected block."
    >
      <div className="eb-canvas-inner">
        <div className="eb-inbox" style={{ maxWidth: frameWidth * scale }}>
          <span className="eb-inbox-avatar" aria-hidden="true">
            {String(storeName || "PAIRO Lifestyle").trim().charAt(0).toUpperCase()}
          </span>
          <div className="eb-inbox-line1">
            <span className="eb-inbox-from">{storeName || "PAIRO Lifestyle"}</span>
            {subjectShown ? <span className="eb-inbox-subject">{subjectShown}</span> : <span className="eb-inbox-empty">No subject yet</span>}
          </div>
          <div className="eb-inbox-pre">{preShown || "Add preview text: it shows after the subject in most inboxes."}</div>
        </div>
        <div className={`eb-device eb-device--${device}`} style={{ width: frameWidth * scale }}>
          <div className="eb-frame-wrap" style={{ width: frameWidth * scale, height: frameHeight * scale }}>
            <div ref={wrapRef} className="eb-frame-scale" style={{ width: frameWidth, height: frameHeight, transform: scale !== 1 ? `scale(${scale})` : undefined }}>
              <iframe ref={frameRef} className="eb-frame" title="Email preview" sandbox="allow-same-origin" style={{ height: frameHeight }} />
              <div className="eb-overlay">
                {hov && hovBlock && (
                  <div className="eb-box eb-box--hover" style={{ top: hov.top, height: hov.height, left: hov.left, width: hov.width }}>
                    <span className={`eb-chip${hov.top < 24 ? " eb-chip--inside" : ""}`} style={{ transform: `${hov.top < 24 ? "" : "translateY(-100%) "}scale(${inv})`, transformOrigin: "bottom left" }}>
                      <BlockIcon type={hovBlock.type} />
                      {BLOCK_LABELS[hovBlock.type]}
                    </span>
                  </div>
                )}
                {sel && selBlock && !dragging && (
                  <div className={`eb-box eb-box--selected${selIssues.some((i) => i.level === "error") ? " eb-box--error" : ""}`} style={{ top: sel.top, height: sel.height, left: sel.left, width: sel.width }}>
                    <span className={`eb-chip${sel.top < 24 ? " eb-chip--inside" : ""}`} style={{ transform: `${sel.top < 24 ? "" : "translateY(-100%) "}scale(${inv})`, transformOrigin: "bottom left", background: selIssues.some((i) => i.level === "error") ? "#d63638" : undefined }}>
                      {selBlock.type === "footer" ? <Lock /> : <BlockIcon type={selBlock.type} />}
                      {BLOCK_LABELS[selBlock.type]}
                      {selBlock.type === "footer" ? " · locked" : ""}
                      {selIssues.length > 0 && <TriangleAlert />}
                    </span>
                    {selBlock.type !== "footer" && (
                      <div className="eb-toolbar" style={{ transform: `scale(${inv})`, transformOrigin: "top right" }} role="toolbar" aria-label="Block actions">
                        <DragHandle id={selBlock.id} label={BLOCK_LABELS[selBlock.type]} />
                        <button type="button" className="eb-iconbtn" title="Move up (Alt+↑)" aria-label="Move block up" disabled={idx <= 0} onClick={() => onAction("up", selBlock.id)}>
                          <ArrowUp aria-hidden="true" />
                        </button>
                        <button type="button" className="eb-iconbtn" title="Move down (Alt+↓)" aria-label="Move block down" disabled={idx < 0 || idx >= order.length - 1} onClick={() => onAction("down", selBlock.id)}>
                          <ArrowDown aria-hidden="true" />
                        </button>
                        <button type="button" className="eb-iconbtn" title="Duplicate (Ctrl+D)" aria-label="Duplicate block" onClick={() => onAction("duplicate", selBlock.id)}>
                          <Copy aria-hidden="true" />
                        </button>
                        <button type="button" className="eb-iconbtn eb-iconbtn--danger" title="Delete (Del)" aria-label="Delete block" onClick={() => onAction("delete", selBlock.id)}>
                          <Trash2 aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {child && !dragging && <div className="eb-box eb-box--child" style={{ top: child.top, height: child.height, left: child.left, width: child.width }} />}
                {dropY != null && <div className="eb-drop-line" style={{ top: dropY }} />}
              </div>
            </div>
          </div>
        </div>
        {!ready && (
          <p className="eb-hint" style={{ marginTop: 12 }} role="status">
            Loading products and journal posts…
          </p>
        )}
      </div>
    </div>
  );
}
