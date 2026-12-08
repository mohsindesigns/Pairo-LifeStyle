"use client";

// Left pane of a block builder (email or sign-up form, through its kit): the block library (drag
// onto the canvas, or click to add) and the layers list (drag to reorder, keyboard buttons to move).

import { useDraggable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Lock, Plus } from "lucide-react";

function LibraryItem({ kit, item, onAdd, disabledReason }) {
  const BlockIcon = kit.Icon;
  const disabled = Boolean(disabledReason);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `lib:${item.type}`, data: { kind: "lib", type: item.type }, disabled });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="eb-lib-item"
      style={{ opacity: isDragging ? 0.45 : disabled ? 0.5 : 1 }}
      title={disabled ? disabledReason : `${item.hint}. Drag onto the ${kit.noun}, or click to add.`}
      aria-label={`Add ${item.label} block`}
      aria-disabled={disabled || undefined}
      {...listeners}
      {...attributes}
      onClick={() => !disabled && onAdd(item.type)}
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

export function BlockLibraryPanel({ kit, onAdd, blocks = [] }) {
  const library = kit.library;
  const groups = [...new Set(library.map((b) => b.group))];
  return (
    <div>
      {groups.map((g) => (
        <div key={g}>
          <span className="eb-section-label">{g}</span>
          <div className="eb-lib-grid">
            {library
              .filter((b) => b.group === g)
              .map((item) => (
                <LibraryItem key={item.type} kit={kit} item={item} onAdd={onAdd} disabledReason={kit.cannotAdd ? kit.cannotAdd(item.type, blocks) : ""} />
              ))}
          </div>
        </div>
      ))}
      <p className="eb-lib-tip">{kit.libraryTip}</p>
    </div>
  );
}

function LayerRow({ kit, block, index, count, selected, issues, onSelect, onMove }) {
  const BlockIcon = kit.Icon;
  const label = kit.labels[block.type];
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
      <button ref={setActivatorNodeRef} type="button" className="eb-layer-grip" aria-label={`Drag ${label} to reorder`} {...listeners} {...attributes} tabIndex={-1}>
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
          Select {label} {index + 1}
        </button>
        <span className="eb-layer-name">{label}</span>
        <span className="eb-layer-sub">{kit.summary(block)}</span>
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

export function LayersPanel({ kit, blocks, selectedId, issuesByBlock, onSelect, onMove }) {
  const BlockIcon = kit.Icon;
  const isPinned = kit.isPinned || (() => false);
  const movable = blocks.filter((b) => !isPinned(b));
  const pinned = blocks.filter((b) => isPinned(b));
  return (
    <SortableContext items={movable.map((b) => `lay:${b.id}`)} strategy={verticalListSortingStrategy}>
      <ul className="eb-layers" aria-label={`Blocks in this ${kit.noun}`}>
        {movable.map((b, i) => (
          <LayerRow key={b.id} kit={kit} block={b} index={i} count={movable.length} selected={selectedId === b.id} issues={issuesByBlock[b.id]} onSelect={onSelect} onMove={onMove} />
        ))}
        {pinned.map((p) => {
          const info = kit.pinnedLayer ? kit.pinnedLayer(p) : { name: kit.labels[p.type], sub: "" };
          return (
            <li key={p.id} className="eb-layer" aria-current={selectedId === p.id ? "true" : undefined} onClick={() => onSelect(p.id)}>
              <span className="eb-layer-grip" aria-hidden="true" style={{ cursor: "default" }}>
                <Lock />
              </span>
              <span className="eb-layer-icon">
                <BlockIcon type={p.type} />
              </span>
              <span className="eb-layer-text">
                <button type="button" className="eb-sr" onClick={(e) => { e.stopPropagation(); onSelect(p.id); }}>
                  Select {info.name.toLowerCase()}
                </button>
                <span className="eb-layer-name">{info.name}</span>
                <span className="eb-layer-sub">{info.sub}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </SortableContext>
  );
}
