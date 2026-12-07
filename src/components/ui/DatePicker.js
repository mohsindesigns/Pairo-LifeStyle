"use client";

/**
 * The app's own date field: use it instead of <input type="date"> (never the browser's picker).
 *
 *   <DatePicker id="from" value={from} min={a} max={b} onChange={(e) => setFrom(e.target.value)} className={WP.input} />
 *
 * Same value format as the native input: "YYYY-MM-DD", or "" when empty. onChange receives an
 * event-like object ({ target: { value, name, id, type: "date" } }) so existing handlers keep
 * working. Props: value / defaultValue, onChange, name, id, min, max, required, disabled,
 * className (applied to the trigger button, so the call site's input styles still apply), style,
 * placeholder, title, variant ("wp" | "store", default from context), aria-* and data-*.
 * `name` / `required` are carried by a hidden native input so forms keep working.
 */

import { useState } from "react";
import Calendar from "./Calendar";
import { CalendarIcon, HiddenFormValue, PickerPopup, triggerAria, usePickerPopup } from "./PickerShell";
import { changeEvent, displayDate, inRange, parseDate, todayValue } from "./picker-utils";

export default function DatePicker({
  value,
  defaultValue,
  onChange,
  onBlur,
  name,
  id,
  min,
  max,
  required = false,
  disabled = false,
  className = "",
  style,
  placeholder = "Select date",
  title,
  variant,
  ...rest
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue || "");
  const current = controlled ? value || "" : inner;
  const { open, openPopup, close, toggle, onTriggerBlur, triggerRef, popRef, look, host } = usePickerPopup({ disabled, variant });

  const emit = (next) => {
    close(true);
    if (next === current) return;
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, { name, id, type: "date" }));
  };

  const valid = parseDate(current);
  const shown = valid ? displayDate(current) : "";
  const today = todayValue();
  const label = rest["aria-label"] || title || "Choose date";

  return (
    <>
      <button
        {...triggerAria(rest)}
        ref={triggerRef}
        type="button"
        id={id}
        title={title}
        style={style}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={rest["aria-label"] ? `${rest["aria-label"]}${shown ? `, ${shown}` : ""}` : undefined}
        data-empty={shown ? undefined : true}
        data-value={current}
        className={`ui-pk-trigger${className ? ` ${className}` : ""}`}
        onClick={toggle}
        onBlur={(e) => {
          onTriggerBlur(e);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPopup();
          }
        }}
      >
        <span className="ui-pk-trigger__text">{shown || placeholder}</span>
        <CalendarIcon />
      </button>
      <HiddenFormValue name={name} value={current} required={required} disabled={disabled} triggerRef={triggerRef} />
      <PickerPopup
        open={open}
        host={host}
        popRef={popRef}
        look={look}
        close={close}
        triggerRef={triggerRef}
        label={label}
        footer={
          <>
            {!required && current ? (
              <button type="button" className="ui-pk__btn" onClick={() => emit("")}>
                Clear
              </button>
            ) : (
              <span />
            )}
            {inRange(today, min, max) && (
              <button type="button" className="ui-pk__btn" onClick={() => emit(today)}>
                Today
              </button>
            )}
          </>
        }
      >
        <Calendar value={current} min={min} max={max} onSelect={emit} />
      </PickerPopup>
    </>
  );
}
