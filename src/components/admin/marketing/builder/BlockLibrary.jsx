"use client";

// Left pane: the block library (drag onto the canvas, or click to add) and the layers list
// (drag to reorder, keyboard buttons to move).

import { useDraggable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Lock, Plus } from "lucide-react";
import { BLOCK_LIBRARY, BLOCK_LABELS } from "./blocks";
import { BlockIcon } from "./icons";

function LibraryItem({ item, onAdd }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `lib:${item.type}`, data: { kind: "lib", type: item.type } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="eb-lib-item"
      style={{ opacity: isDragging ? 0.45 : 1 }}
      title={`${item.hint}. Drag onto the email, or click to add.`}
      aria-label={`Add ${item.label} block`}
      {...listeners}
      {...attributes}
      onClick={() => onAdd(item.type)}
    >
      <span className="eb-lib-icon">
        <BlockIcon type={item.type} />
      </span>
      <span className="eb-lib-name">{item.label}</span>
      <span className="eb-lib-plus" aria-hidden="true">
        <Plus />
      </span>
    </button>
  );
}

export function BlockLibraryPanel({ onAdd }) {
  const groups = [...new Set(BLOCK_LIBRARY.map((b) => b.group))];
  return (
    <div>
      {groups.map((g) => (
        <div key={g}>
          <span className="eb-section-label">{g}</span>
          <div className="eb-lib-grid">
            {BLOCK_LIBRARY.filter((b) => b.group === g).map((item) => (
              <LibraryItem key={item.type} item={item} onAdd={onAdd} />
            ))}
          </div>
        </div>
      ))}
      <p className="eb-lib-tip">
        Drag a block to where you want it in the email, or click it to add it below the selected block. The footer with the unsubscribe link is always included.
      </p>
    </div>
  );
}

function summary(block) {
  const p = block.props || {};
  switch (block.type) {
    case "heading":
      return p.text || "Empty heading";
    case "text":
      return String(p.html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim() || "Empty text";
    case "button":
      return p.label || "Button";
    case "image":
      return p.alt || (p.src ? "Image" : "No image yet");
    case "products":
      return p.source === "newest" ? `Newest ${p.count || 4}` : p.source === "featured" ? `Featured ${p.count || 4}` : `${(p.productIds || []).length} hand-picked`;
    case "blog":
      return `Latest ${p.count || 3}${p.category ? ` in ${p.category}` : ""}`;
    case "coupon":
      return p.code || "No code";
    case "spacer":
      return `${p.height || 24}px`;
    case "columns":
      return `${(p.left || []).length} + ${(p.right || []).length} blocks`;
    case "logo":
      return "Brand mark";
    default:
      return "";
  }
}

function LayerRow({ block, index, count, selected, issues, onSelect, onMove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: `lay:${block.id}`,
    data: { kind: "lay", id: block.id },
  });
  const level = issues?.some((i) => i.level === "error") ? "error" : issues?.length ? "warning" : null;
  return (
    <li
      ref={setNodeRef}
      className={`eb-layer${isDragging ? " eb-layer--dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(block.id)}
    >
      <button ref={setActivatorNodeRef} type="button" className="eb-layer-grip" aria-label={`Drag ${BLOCK_LABELS[block.type]} to reorder`} {...listeners} {...attributes} tabIndex={-1}>
        <GripVertical aria-hidden="true" />
      </button>
      <span className="eb-layer-icon">
        <BlockIcon type={block.type} />
      </span>
      <span className="eb-layer-text">
        <button
          type="button"
          className="eb-sr"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(block.id);
          }}
        >
          Select {BLOCK_LABELS[block.type]} {index + 1}
        </button>
        <span className="eb-layer-name">{BLOCK_LABELS[block.type]}</span>
        <span className="eb-layer-sub">{summary(block)}</span>
      </span>
      {level && <span className={`eb-dot eb-dot--${level}`} title={issues.map((i) => i.message).join("\n")} />}
      <span className="eb-layer-actions">
        <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move up" title="Move up" disabled={index === 0} onClick={(e) => { e.stopPropagation(); onMove(block.id, -1); }}>
          <ArrowUp aria-hidden="true" />
        </button>
        <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move down" title="Move down" disabled={index === count - 1} onClick={(e) => { e.stopPropagation(); onMove(block.id, 1); }}>
          <ArrowDown aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}

export function LayersPanel({ blocks, selectedId, issuesByBlock, onSelect, onMove }) {
  const movable = blocks.filter((b) => b.type !== "footer");
  const footer = blocks.find((b) => b.type === "footer");
  return (
    <SortableContext items={movable.map((b) => `lay:${b.id}`)} strategy={verticalListSortingStrategy}>
      <ul className="eb-layers" aria-label="Blocks in this email">
        {movable.map((b, i) => (
          <LayerRow key={b.id} block={b} index={i} count={movable.length} selected={selectedId === b.id} issues={issuesByBlock[b.id]} onSelect={onSelect} onMove={onMove} />
        ))}
        {footer && (
          <li className="eb-layer" aria-current={selectedId === footer.id ? "true" : undefined} onClick={() => onSelect(footer.id)}>
            <span className="eb-layer-grip" aria-hidden="true" style={{ cursor: "default" }}>
              <Lock />
            </span>
            <span className="eb-layer-icon">
              <BlockIcon type="footer" />
            </span>
            <span className="eb-layer-text">
              <button type="button" className="eb-sr" onClick={(e) => { e.stopPropagation(); onSelect(footer.id); }}>
                Select footer
              </button>
              <span className="eb-layer-name">Footer</span>
              <span className="eb-layer-sub">Unsubscribe, preferences and address (locked)</span>
            </span>
          </li>
        )}
      </ul>
    </SortableContext>
  );
}
