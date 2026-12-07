"use client";

/**
 * The app's own date-and-time field: use it instead of <input type="datetime-local">.
 *
 *   <DateTimePicker value={at} min={nowLocal} onChange={(e) => setAt(e.target.value)} className="mk-input" />
 *
 * Value format as the native input: "YYYY-MM-DDTHH:mm" in local time, "" when empty. onChange
 * receives { target: { value, name, id, type: "datetime-local" } }. Picking a day keeps the chosen
 * time (00:00 when there is none yet); picking a time first uses today's date. min / max limit the
 * selectable days. Other props as DatePicker, plus minuteStep.
 */

import { useState } from "react";
import Calendar from "./Calendar";
import { TimeColumns } from "./TimePicker";
import { CalendarIcon, HiddenFormValue, PickerPopup, triggerAria, usePickerPopup } from "./PickerShell";
import { changeEvent, displayDateTime, inRange, splitDateTime, todayValue } from "./picker-utils";

export default function DateTimePicker({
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
  placeholder = "Select date and time",
  title,
  minuteStep = 1,
  variant,
  ...rest
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue || "");
  const current = controlled ? value || "" : inner;
  const { open, openPopup, close, toggle, onTriggerBlur, triggerRef, popRef, look, host } = usePickerPopup({ disabled, variant });
  const { date, time } = splitDateTime(current);

  const emit = (next) => {
    if (next === current) return;
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, { name, id, type: "datetime-local" }));
  };

  const minDate = min ? String(min).slice(0, 10) : "";
  const maxDate = max ? String(max).slice(0, 10) : "";
  const pickDate = (d) => emit(`${d}T${time || "00:00"}`);
  const pickTime = (t) => {
    let d = date;
    if (!d) {
      d = todayValue();
      if (minDate && d < minDate) d = minDate;
      if (maxDate && d > maxDate) d = maxDate;
    }
    emit(`${d}T${t}`);
  };

  const shown = displayDateTime(current);
  const today = todayValue();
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
        label={rest["aria-label"] || title || "Choose date and time"}
        footer={
          <>
            <span style={{ display: "inline-flex", gap: 4 }}>
              {!required && current ? (
                <button type="button" className="ui-pk__btn" onClick={() => { emit(""); close(true); }}>
                  Clear
                </button>
              ) : null}
              {inRange(today, minDate, maxDate) && (
                <button type="button" className="ui-pk__btn" onClick={() => pickDate(today)}>
                  Today
                </button>
              )}
            </span>
            <button type="button" className="ui-pk__btn ui-pk__btn--primary" onClick={() => close(true)}>
              Done
            </button>
          </>
        }
      >
        <Calendar value={date} min={minDate} max={maxDate} onSelect={pickDate} />
        <TimeColumns value={time} onChange={pickTime} minuteStep={minuteStep} autoFocus={false} />
      </PickerPopup>
    </>
  );
}
