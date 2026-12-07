"use client";

// Small dark HTML code editor: line numbers, per-line colouring (tags blue, lines with merge tags
// orange, text grey), Tab inserts two spaces. A transparent <textarea> sits over a coloured <pre>,
// so typing, selection and undo are the browser's own. The parent can insert text at the cursor
// through the ref: ref.current.insert("{{cart_items}}").
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";

const FONT = "Menlo, Consolas, 'Courier New', monospace";
const LINE = 16;

function colorOf(line) {
  if (line.includes("{{")) return "#ce9178";
  return line.trim().startsWith("<") ? "#569cd6" : "#d4d4d4";
}

const CodeEditor = forwardRef(function CodeEditor({ value, onChange, label = "HTML code", minLines = 26, maxHeight = 640 }, ref) {
  const area = useRef(null);
  const pre = useRef(null);
  const gutter = useRef(null);
  const lines = useMemo(() => String(value || "").split("\n"), [value]);
  const height = Math.min(maxHeight, Math.max(minLines, lines.length) * LINE + 20);

  const insertAt = (text, start, end) => {
    const el = area.current;
    const v = String(value || "");
    const next = v.slice(0, start) + text + v.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + text.length;
    });
  };

  useImperativeHandle(ref, () => ({
    insert(text) {
      const el = area.current;
      const len = String(value || "").length;
      const start = el && document.activeElement === el ? el.selectionStart : el?.dataset.caret ? Number(el.dataset.caret) : len;
      const end = el && document.activeElement === el ? el.selectionEnd : start;
      insertAt(text, Math.min(start, len), Math.min(end, len));
    },
    focus() {
      area.current?.focus();
    },
  }));

  const sync = () => {
    const el = area.current;
    if (!el) return;
    if (pre.current) {
      pre.current.scrollTop = el.scrollTop;
      pre.current.scrollLeft = el.scrollLeft;
    }
    if (gutter.current) gutter.current.scrollTop = el.scrollTop;
  };

  const remember = () => {
    const el = area.current;
    if (el) el.dataset.caret = String(el.selectionStart);
  };

  const common = {
    margin: 0,
    padding: "10px 12px 10px 0",
    fontFamily: FONT,
    fontSize: 12,
    lineHeight: `${LINE}px`,
    whiteSpace: "pre",
    tabSize: 2,
    letterSpacing: 0,
    border: 0,
  };

  return (
    <div className="flex bg-[#1e1e1e] min-w-0" style={{ height }}>
      <div ref={gutter} aria-hidden="true" className="shrink-0 overflow-hidden select-none" style={{ ...common, width: 44, padding: "10px 10px 10px 0", textAlign: "right", color: "#858585" }}>
        {lines.map((_, i) => <div key={i}>{i + 1}</div>)}
      </div>
      <div className="relative flex-1 min-w-0">
        <pre ref={pre} aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none" style={common}>
          {lines.map((l, i) => (
            <div key={i} style={{ color: colorOf(l), minHeight: LINE }}>{l || " "}</div>
          ))}
        </pre>
        <textarea
          ref={area}
          aria-label={label}
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          onChange={(e) => onChange(e.target.value)}
          onScroll={sync}
          onSelect={remember}
          onKeyUp={remember}
          onClick={remember}
          onKeyDown={(e) => {
            if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
              e.preventDefault();
              const el = e.currentTarget;
              insertAt("  ", el.selectionStart, el.selectionEnd);
            }
          }}
          className="absolute inset-0 w-full h-full resize-none outline-none bg-transparent focus:shadow-[inset_0_0_0_1px_#2271b1] selection:bg-[#264f78]"
          style={{ ...common, color: "transparent", WebkitTextFillColor: "transparent", caretColor: "#ffffff", overflow: "auto" }}
        />
      </div>
    </div>
  );
});

export default CodeEditor;
