"use client";

// Right-hand settings of the selected block, shared by every block builder: the header with the
// move / duplicate / delete actions, the two-column editor (child blocks in an accordion) and the
// kit's own fields. `patch(props, field)` merges props into the block; `field` lets the undo
// history group keystrokes in one field into a single step.

import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Plus, Trash2 } from "lucide-react";
import { EbField } from "./controls";

function ColumnsFields({ kit, block, patch, issues, remote, openChildId, setOpenChildId }) {
  const p = block.props || {};
  const BlockIcon = kit.Icon;
  const Fields = kit.BlockFields;
  const Options = kit.ColumnsOptions;
  const setSide = (side, list) => patch({ [side]: list });
  const childPatch = (side, childId) => (props, field) =>
    patch({ [side]: (p[side] || []).map((c) => (c.id === childId ? { ...c, props: { ...c.props, ...props } } : c)) }, field ? `${side}:${childId}:${field}` : undefined);
  const childTypes = kit.childTypes || [];
  return (
    <>
      {Options && <Options block={block} patch={patch} remote={remote} />}
      {["left", "right"].map((side) => {
        const kids = Array.isArray(p[side]) ? p[side] : [];
        return (
          <EbField key={side} label={side === "left" ? "Left column" : "Right column"}>
            <div className="eb-kids">
              {kids.map((kid, i) => {
                const open = openChildId === kid.id;
                const kidIssues = (issues || []).filter((x) => x.childId === kid.id);
                return (
                  <div key={kid.id} className="eb-kid" data-open={open}>
                    <div
                      className="eb-kid-head"
                      role="button"
                      tabIndex={0}
                      aria-expanded={open}
                      onClick={() => setOpenChildId(open ? null : kid.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setOpenChildId(open ? null : kid.id);
                        }
                      }}
                    >
                      {open ? <ChevronDown aria-hidden="true" size={14} /> : <ChevronRight aria-hidden="true" size={14} />}
                      <span className="eb-layer-icon">
                        <BlockIcon type={kid.type} />
                      </span>
                      <span className="eb-layer-text">
                        <span className="eb-layer-name">{kit.labels[kid.type]}</span>
                        <span className="eb-layer-sub">{(kit.childSummary || kit.summary)(kid)}</span>
                      </span>
                      {kidIssues.length > 0 && <span className={`eb-dot eb-dot--${kidIssues.some((x) => x.level === "error") ? "error" : "warning"}`} />}
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move up" title="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); const next = [...kids]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; setSide(side, next); }}>
                        <ArrowUp aria-hidden="true" />
                      </button>
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm" aria-label="Move down" title="Move down" disabled={i === kids.length - 1} onClick={(e) => { e.stopPropagation(); const next = [...kids]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; setSide(side, next); }}>
                        <ArrowDown aria-hidden="true" />
                      </button>
                      <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" aria-label={`Delete ${kit.labels[kid.type]}`} title="Delete" onClick={(e) => { e.stopPropagation(); setSide(side, kids.filter((k) => k.id !== kid.id)); }}>
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                    {open && (
                      <div className="eb-kid-body">
                        <Fields block={kid} patch={childPatch(side, kid.id)} issues={kidIssues} remote={remote} nested />
                      </div>
                    )}
                  </div>
                );
              })}
              {kids.length < 6 && (
                <div className="eb-kid-add" aria-label={`Add to the ${side} column`}>
                  {childTypes.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="eb-pill"
                      onClick={() => {
                        const child = kit.createChild ? kit.createChild(t) : kit.createBlock(t);
                        setSide(side, [...kids, child]);
                        setOpenChildId(child.id);
                      }}
                    >
                      <Plus aria-hidden="true" /> {kit.labels[t]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </EbField>
        );
      })}
      <p className="eb-hint">On phones the two columns stack, left first.</p>
    </>
  );
}

/** The whole right-hand panel for one selected block. */
export default function BlockSettingsFrame({ kit, block, issues, patch, remote, onDuplicate, onDelete, onMove, canMoveUp, canMoveDown, openChildId, setOpenChildId }) {
  if (kit.isPinned && kit.isPinned(block) && kit.PinnedSettings) {
    const Pinned = kit.PinnedSettings;
    return <Pinned block={block} remote={remote} />;
  }
  const BlockIcon = kit.Icon;
  const Fields = kit.BlockFields;
  return (
    <>
      <div className="eb-props-head">
        <span className="eb-lib-icon">
          <BlockIcon type={block.type} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="eb-props-title">{kit.labels[block.type]}</div>
        </div>
        <span className="eb-props-actions">
          <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move up (Alt+↑)" aria-label="Move block up" disabled={!canMoveUp} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden="true" />
          </button>
          <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Move down (Alt+↓)" aria-label="Move block down" disabled={!canMoveDown} onClick={() => onMove(1)}>
            <ArrowDown aria-hidden="true" />
          </button>
          {!(kit.cannotDuplicate && kit.cannotDuplicate(block)) && (
            <button type="button" className="eb-iconbtn eb-iconbtn--sm" title="Duplicate (Ctrl+D)" aria-label="Duplicate block" onClick={onDuplicate}>
              <Copy aria-hidden="true" />
            </button>
          )}
          <button type="button" className="eb-iconbtn eb-iconbtn--sm eb-iconbtn--danger" title="Delete (Del)" aria-label="Delete block" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="eb-props">
        {block.type === "columns" ? (
          <ColumnsFields kit={kit} block={block} patch={patch} issues={issues} remote={remote} openChildId={openChildId} setOpenChildId={setOpenChildId} />
        ) : (
          <Fields block={block} patch={patch} issues={issues} remote={remote} />
        )}
      </div>
    </>
  );
}
