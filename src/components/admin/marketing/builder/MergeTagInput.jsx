"use client";

// Text input / textarea with a merge-tag inserter ({{first_name|there}} etc.), inserted at the caret.
// Reusable outside the builder (campaign subject and preview text):
//   <MergeTagInput value={subject} onChange={setSubject} placeholder="Subject" />

import { useEffect, useRef, useState } from "react";
import { Braces } from "lucide-react";
import { MERGE_TAGS } from "./blocks";
import "./builder.css";

/** Dropdown of merge tags. Calls onPick(tag). */
/** `tags` ([{ tag, label }]) replaces the email merge tags (the sign-up form builder has its own). */
export function MergeTagMenu({ onPick, label = "Insert a personal detail", buttonClassName = "eb-iconbtn eb-iconbtn--sm", exclude = [], tags: list }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const tags = (list || MERGE_TAGS).filter((t) => !exclude.includes(t.tag));
  return (
    <span className="eb-rel" ref={wrapRef} style={{ display: "inline-flex" }}>
      <button
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        aria-label={label}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Braces aria-hidden="true" />
      </button>
      {open && (
        <div className="eb-mt-menu" role="menu" aria-label="Merge tags">
          {tags.map((t) => (
            <button
              key={t.tag}
              type="button"
              role="menuitem"
              className="eb-mt-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(t.tag);
                setOpen(false);
              }}
            >
              <span className="eb-mt-item-label">{t.label}</span>
              <span className="eb-mt-item-tag">{t.tag}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export default function MergeTagInput({
  value,
  onChange,
  placeholder,
  multiline = false,
  rows = 3,
  id,
  maxLength,
  invalid,
  className = "",
  ariaLabel,
  excludeTags,
  tags,
  ...rest
}) {
  const ref = useRef(null);
  const insert = (tag) => {
    const el = ref.current;
    const v = String(value ?? "");
    const start = el && typeof el.selectionStart === "number" ? el.selectionStart : v.length;
    const end = el && typeof el.selectionEnd === "number" ? el.selectionEnd : v.length;
    const next = (v.slice(0, start) + tag + v.slice(end)).slice(0, maxLength || undefined);
    onChange(next);
    requestAnimationFrame(() => {
      if (!ref.current) return;
      ref.current.focus();
      const pos = Math.min(next.length, start + tag.length);
      ref.current.setSelectionRange(pos, pos);
    });
  };
  const common = {
    ref,
    id,
    value: value ?? "",
    placeholder,
    maxLength,
    "aria-label": ariaLabel,
    "aria-invalid": invalid ? true : undefined,
    onChange: (e) => onChange(e.target.value),
    ...rest,
  };
  return (
    <div className={`eb eb-mt ${className}`}>
      {multiline ? <textarea className="eb-textarea eb-mt-input" rows={rows} {...common} /> : <input type="text" className="eb-input eb-mt-input" {...common} />}
      <span className="eb-mt-btn">
        <MergeTagMenu onPick={insert} exclude={excludeTags} tags={tags} />
      </span>
    </div>
  );
}
