"use client";

/**
 * The app's own colour field: use it instead of <input type="color">.
 *
 *   <ColorPicker value={hex} onChange={(e) => setHex(e.target.value)} aria-label="Accent colour" />
 *
 * Value format as the native input: "#rrggbb" (lower case). The trigger is a swatch button painted
 * with the colour; `className` / `style` go on it (so a call site that overlaid an invisible native
 * input on its own swatch can pass the same classes). The popup has a saturation/brightness area,
 * a hue slider (both keyboard operable), a hex field and a palette. onChange receives
 * { target: { value, name, id, type: "color" } } and fires while dragging, as the native input did.
 * Props: value / defaultValue, onChange, name, id, disabled, className, style, title, palette
 * (array of hex strings), variant, aria-* / data-*.
 */

import { useRef, useState } from "react";
import { HiddenFormValue, PickerPopup, triggerAria, usePickerPopup } from "./PickerShell";
import { changeEvent, hexToHsv, hsvToHex, normalizeHex } from "./picker-utils";

export const DEFAULT_PALETTE = [
  "#000000", "#434343", "#666666", "#999999", "#cccccc", "#efefef", "#f3f3f3", "#ffffff",
  "#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff",
  "#9900ff", "#ff00ff", "#e6b8af", "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3",
  "#4a2e1d", "#8b5a2b", "#c19a6b", "#ee3823", "#2271b1", "#1d2327", "#0b1017", "#f6f7f7",
];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function useDrag(onMove) {
  const ref = useRef(null);
  const handle = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onMove(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1));
  };
  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ref.current?.focus({ preventScroll: true });
    ref.current?.setPointerCapture?.(e.pointerId);
    handle(e);
  };
  const onPointerMove = (e) => {
    if (ref.current?.hasPointerCapture?.(e.pointerId)) handle(e);
  };
  return { ref, onPointerDown, onPointerMove };
}

export function ColorPanel({ value, onChange, palette = DEFAULT_PALETTE }) {
  const hex = normalizeHex(value) || "#000000";
  // Hue / saturation are kept locally so they survive greys and black (where hex loses them).
  const [hsv, setHsv] = useState(() => hexToHsv(hex));
  const [text, setText] = useState(hex);
  const [seen, setSeen] = useState(hex);
  if (hex !== seen) {
    // The value changed from outside (or is our own change coming back): resync.
    setSeen(hex);
    setText(hex);
    if (hex !== hsvToHex(hsv)) setHsv(hexToHsv(hex));
  }

  const commitHsv = (next) => {
    setHsv(next);
    const h = hsvToHex(next);
    setText(h);
    if (h !== hex) onChange(h);
  };
  const commitHex = (h) => {
    const n = normalizeHex(h);
    if (!n) return;
    setHsv(hexToHsv(n));
    setText(n);
    if (n !== hex) onChange(n);
  };

  const { ref: svRef, onPointerDown: svDown, onPointerMove: svMove } = useDrag((x, y) => commitHsv({ ...hsv, s: x, v: 1 - y }));
  const { ref: hueRef, onPointerDown: hueDown, onPointerMove: hueMove } = useDrag((x) => commitHsv({ ...hsv, h: Math.min(x * 360, 359.9) }));

  const svKey = (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    commitHsv({ ...hsv, s: clamp(hsv.s + d[0], 0, 1), v: clamp(hsv.v + d[1], 0, 1) });
  };
  const hueKey = (e) => {
    const step = e.shiftKey ? 15 : 2;
    let h = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") h = hsv.h - step;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") h = hsv.h + step;
    else if (e.key === "Home") h = 0;
    else if (e.key === "End") h = 359.9;
    if (h === null) return;
    e.preventDefault();
    commitHsv({ ...hsv, h: clamp(h, 0, 359.9) });
  };

  const textOk = !!normalizeHex(text);
  return (
    <div className="ui-color">
      <div
        ref={svRef}
        className="ui-color__sv"
        style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }}
        role="slider"
        tabIndex={0}
        data-autofocus
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        onPointerDown={svDown}
        onPointerMove={svMove}
        onKeyDown={svKey}
      >
        <span className="ui-color__thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div
        ref={hueRef}
        className="ui-color__hue"
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={hueDown}
        onPointerMove={hueMove}
        onKeyDown={hueKey}
      >
        <span className="ui-color__thumb" style={{ left: `${(hsv.h / 360) * 100}%`, background: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} />
      </div>
      <div className="ui-color__row">
        <span className="ui-color__preview" style={{ background: hex }} aria-hidden="true" />
        <input
          className="ui-color__hex"
          aria-label="Hex colour"
          value={text}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!textOk || undefined}
          onChange={(e) => {
            setText(e.target.value);
            const n = normalizeHex(e.target.value);
            if (n && e.target.value.replace("#", "").length === 6) commitHex(n);
          }}
          onBlur={() => (textOk ? commitHex(text) : setText(hex))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (textOk) commitHex(text);
            }
          }}
        />
      </div>
      {palette?.length ? (
        <div className="ui-color__palette" role="group" aria-label="Palette">
          {palette.map((c) => {
            const n = normalizeHex(c);
            if (!n) return null;
            return (
              <button
                key={n}
                type="button"
                className="ui-color__chip"
                style={{ background: n }}
                aria-label={n}
                title={n}
                aria-pressed={n === hex}
                onClick={() => commitHex(n)}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function ColorPicker({
  value,
  defaultValue,
  onChange,
  onBlur,
  name,
  id,
  disabled = false,
  className,
  style,
  title,
  palette,
  variant,
  ...rest
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(normalizeHex(defaultValue) || "#000000");
  const current = normalizeHex(controlled ? value : inner) || "#000000";
  const { open, openPopup, close, toggle, onTriggerBlur, triggerRef, popRef, look, host } = usePickerPopup({ disabled, variant });

  const emit = (next) => {
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, { name, id, type: "color" }));
  };

  return (
    <>
      <button
        {...triggerAria(rest)}
        ref={triggerRef}
        type="button"
        id={id}
        title={title}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${rest["aria-label"] || title || "Colour"}: ${current}`}
        data-value={current}
        className={className === undefined ? "ui-pk-swatch" : className}
        style={{ ...style, backgroundColor: current }}
        onClick={toggle}
        onBlur={(e) => {
          onTriggerBlur(e);
          onBlur?.(e);
        }}
      />
      <HiddenFormValue name={name} value={current} disabled={disabled} triggerRef={triggerRef} />
      <PickerPopup
        open={open}
        host={host}
        popRef={popRef}
        look={look}
        close={close}
        triggerRef={triggerRef}
        label={rest["aria-label"] || title || "Choose colour"}
        footer={
          <>
            <span />
            <button type="button" className="ui-pk__btn ui-pk__btn--primary" onClick={() => close(true)}>
              Done
            </button>
          </>
        }
      >
        <ColorPanel value={current} onChange={emit} palette={palette} />
      </PickerPopup>
    </>
  );
}
