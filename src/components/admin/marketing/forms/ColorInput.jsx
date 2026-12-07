"use client";

// Colour field without the browser's colour picker: a swatch that opens a small palette, plus a
// hex text box. Temporary local component: swap for the shared app colour picker once it exists.

import { useEffect, useRef, useState } from "react";

const PALETTE = [
  "#000000", "#171717", "#404040", "#737373", "#d4d4d4", "#ffffff",
  "#4a2e1d", "#7a5236", "#b08968", "#e7e0d8", "#f3efe7", "#fdfaf5",
  "#7f1d1d", "#b91c1c", "#ea580c", "#ca8a04", "#15803d", "#0f766e",
  "#1d4ed8", "#2271b1", "#6d28d9", "#be185d", "#f472b6", "#a3e635",
];
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export default function ColorInput({ id, value, onChange, label }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value || "");
  const [seen, setSeen] = useState(value);
  const wrap = useRef(null);
  if (seen !== value) {
    setSeen(value);
    setText(value || "");
  }
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span className="mkfo-color" ref={wrap}>
      <button
        type="button"
        className="mkfo-color-swatch"
        style={{ background: HEX.test(value || "") ? value : "#ffffff" }}
        aria-label={`Choose ${label || "colour"}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      />
      <input
        id={id}
        className="mk-input mk-input--sm mkfo-color-input"
        value={text}
        maxLength={7}
        spellCheck={false}
        aria-label={label ? `${label} (hex)` : "Colour (hex)"}
        onChange={(e) => {
          let v = e.target.value.trim();
          if (v && !v.startsWith("#")) v = `#${v}`;
          setText(v);
          if (HEX.test(v)) onChange(v.toLowerCase());
        }}
        onBlur={() => setText(value || "")}
      />
      {open && (
        <span className="mkfo-color-pop" role="group" aria-label={label || "Colours"}>
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              style={{ background: c }}
              aria-label={c}
              aria-pressed={String(value).toLowerCase() === c}
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
            />
          ))}
        </span>
      )}
    </span>
  );
}
