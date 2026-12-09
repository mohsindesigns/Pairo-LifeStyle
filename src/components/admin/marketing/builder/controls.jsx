"use client";

// Small form controls used by the builder's settings panels.

import { useId, useState } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { COLOR_SWATCHES, isHexColor } from "./blocks";
import ColorPicker from "@/components/ui/ColorPicker";

/** Label + control + hint + inline issues ({ level, message }[]). */
export function EbField({ label, hint, issues, children, aside, htmlFor }) {
  const list = Array.isArray(issues) ? issues : [];
  return (
    <div className="eb-field">
      {(label || aside) && (
        <label className="eb-label" htmlFor={htmlFor}>
          <span>{label}</span>
          {aside}
        </label>
      )}
      {children}
      {hint && <p className="eb-hint">{hint}</p>}
      {list.map((i, n) => (
        <p key={n} className={i.level === "error" ? "eb-error" : "eb-warning"} role={i.level === "error" ? "alert" : undefined}>
          {i.level === "error" ? <CircleAlert aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          {i.message}
        </p>
      ))}
    </div>
  );
}

/** Segmented control: options [{ value, label, icon, title }]. */
export function Segmented({ options, value, onChange, label, block = true }) {
  return (
    <div className={`eb-seg${block ? " eb-seg--block" : ""}`} role="group" aria-label={label}>
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <button
            key={String(o.value)}
            type="button"
            className="eb-seg-btn"
            aria-pressed={value === o.value}
            title={o.title || (typeof o.label === "string" ? o.label : undefined)}
            aria-label={o.icon && !o.label ? o.title : undefined}
            onClick={() => onChange(o.value)}
          >
            {Icon && <Icon aria-hidden="true" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Colour picker: the app's picker + hex field + brand swatches. `allowEmpty` adds a "default" state.
 * The hex field keeps what is typed locally and passes on complete colours only (#rrggbb as you
 * type, #rgb when you leave the field), so a half-typed code is never stored or wiped.
 */
export function ColorField({ label, value, onChange, hint, emptyLabel = "Default", allowEmpty = false, fallback = "#4A2E1D" }) {
  const id = useId();
  const [draft, setDraft] = useState(null);
  const current = isHexColor(value) ? value : "";
  const shown = current || fallback;
  const withHash = (v) => (v.startsWith("#") ? v : `#${v}`);
  const finish = () => {
    const v = draft == null ? "" : draft.trim();
    if (v && isHexColor(withHash(v)) && withHash(v).toLowerCase() !== current.toLowerCase()) onChange(withHash(v));
    setDraft(null);
  };
  return (
    <EbField label={label} hint={hint} htmlFor={id}>
      <div className="eb-color">
        <span className="eb-color-swatch" style={{ background: shown }}>
          <ColorPicker
            aria-label={`${label}: pick a colour`}
            value={shown.length === 4 ? `#${shown[1]}${shown[1]}${shown[2]}${shown[2]}${shown[3]}${shown[3]}` : shown}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
        <input
          id={id}
          className="eb-input eb-input--mono"
          style={{ textTransform: "none" }}
          value={draft ?? current}
          placeholder={allowEmpty ? `${emptyLabel} (${fallback})` : fallback}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            const v = e.target.value.trim();
            if (!/^#?[0-9a-f]{0,6}$/i.test(v)) return;
            setDraft(v);
            if (!v && allowEmpty) onChange("");
            else if (/^#?[0-9a-f]{6}$/i.test(v)) onChange(withHash(v));
          }}
          onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish();
          }}
          aria-invalid={draft == null && current === "" && value && !allowEmpty ? true : undefined}
        />
      </div>
      <div className="eb-swatches" role="group" aria-label={`${label} presets`}>
        {allowEmpty && (
          <button type="button" className="eb-swatch" title={emptyLabel} aria-label={emptyLabel} aria-pressed={!current} style={{ background: `linear-gradient(135deg, ${fallback} 50%, #fff 50%)` }} onClick={() => onChange("")} />
        )}
        {COLOR_SWATCHES.map((c) => (
          <button key={c} type="button" className="eb-swatch" title={c} aria-label={c} aria-pressed={current.toLowerCase() === c} style={{ background: c }} onClick={() => onChange(c)} />
        ))}
      </div>
    </EbField>
  );
}

export function RangeField({ label, value, min, max, step = 1, unit = "px", onChange, hint }) {
  const id = useId();
  return (
    <EbField label={label} hint={hint} htmlFor={id}>
      <div className="eb-range">
        <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="eb-range-value">
          {value}
          {unit}
        </span>
      </div>
    </EbField>
  );
}

export function Check({ label, checked, onChange }) {
  return (
    <label className="eb-check">
      <input type="checkbox" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Callout({ tone = "info", icon: Icon, children }) {
  return (
    <div className={`eb-callout${tone === "error" ? " eb-callout--error" : tone === "warn" ? " eb-callout--warn" : ""}`}>
      {Icon && <Icon aria-hidden="true" />}
      <div>{children}</div>
    </div>
  );
}
