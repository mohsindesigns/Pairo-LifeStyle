"use client";

/**
 * The app's own time field: use it instead of <input type="time">.
 *
 *   <TimePicker value={t} onChange={(e) => setT(e.target.value)} className="mk-input" />
 *
 * Value format as the native input: "HH:mm" (24-hour), "" when empty. onChange receives
 * { target: { value, name, id, type: "time" } }. Props: value / defaultValue, onChange, name, id,
 * required, disabled, className, style, placeholder, title, minuteStep (default 1), variant,
 * aria-* / data-*. Also exports <TimeColumns> (hour + minute listboxes) for DateTimePicker.
 */

import { useEffect, useId, useRef, useState } from "react";
import { ClockIcon, HiddenFormValue, PickerPopup, triggerAria, usePickerPopup } from "./PickerShell";
import { changeEvent, displayTime, formatTime, parseTime } from "./picker-utils";

const pad = (n) => String(n).padStart(2, "0");

function Column({ label, values, selected, onPick, autoFocus }) {
  const listRef = useRef(null);
  const [active, setActive] = useState(() => Math.max(0, values.indexOf(selected)));
  const uid = useId();

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-i="${active}"]`);
    const l = listRef.current;
    if (el && l) l.scrollTop = el.offsetTop - l.clientHeight / 2 + el.offsetHeight / 2;
  }, [active]);

  const move = (i) => {
    const next = (i + values.length) % values.length;
    setActive(next);
    onPick(values[next]);
  };

  return (
    <div className="ui-time__col">
      <div className="ui-time__label" aria-hidden="true">{label}</div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        tabIndex={0}
        className="ui-time__list"
        aria-activedescendant={`${uid}-${active}`}
        data-autofocus={autoFocus ? true : undefined}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
          if (step !== undefined) {
            e.preventDefault();
            move(active + step);
          } else if (e.key === "Home") {
            e.preventDefault();
            move(0);
          } else if (e.key === "End") {
            e.preventDefault();
            move(values.length - 1);
          } else if (/^\d$/.test(e.key)) {
            const hit = values.findIndex((v) => pad(v).startsWith(e.key) || pad(v) === `0${e.key}`);
            if (hit >= 0) move(hit);
          }
        }}
      >
        {values.map((v, i) => (
          <div
            key={v}
            id={`${uid}-${i}`}
            role="option"
            data-i={i}
            aria-selected={v === selected}
            data-active={i === active ? true : undefined}
            className="ui-time__opt"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setActive(i);
              onPick(v);
              listRef.current?.focus({ preventScroll: true });
            }}
          >
            {pad(v)}
          </div>
        ))}
      </div>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** Hour and minute listboxes. `value` is "HH:mm" or ""; onChange gets "HH:mm". */
export function TimeColumns({ value, onChange, minuteStep = 1, autoFocus = true }) {
  const t = parseTime(value || "");
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
  if (t && !minutes.includes(t.minute)) {
    minutes.push(t.minute);
    minutes.sort((a, b) => a - b);
  }
  const hour = t ? t.hour : null;
  const minute = t ? t.minute : null;
  return (
    <div className="ui-time" role="group" aria-label="Time">
      <Column label="Hour" values={HOURS} selected={hour} autoFocus={autoFocus} onPick={(h) => onChange(formatTime({ hour: h, minute: minute ?? 0 }))} />
      <Column label="Min" values={minutes} selected={minute} onPick={(m) => onChange(formatTime({ hour: hour ?? 0, minute: m }))} />
    </div>
  );
}

export default function TimePicker({
  value,
  defaultValue,
  onChange,
  onBlur,
  name,
  id,
  required = false,
  disabled = false,
  className = "",
  style,
  placeholder = "--:--",
  title,
  minuteStep = 1,
  variant,
  ...rest
}) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue || "");
  const current = controlled ? value || "" : inner;
  const { open, openPopup, close, toggle, onTriggerBlur, triggerRef, popRef, look, host } = usePickerPopup({ disabled, variant });

  const emit = (next) => {
    if (next === current) return;
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, { name, id, type: "time" }));
  };

  const shown = displayTime(current);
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
        <ClockIcon />
      </button>
      <HiddenFormValue name={name} value={current} required={required} disabled={disabled} triggerRef={triggerRef} />
      <PickerPopup
        open={open}
        host={host}
        popRef={popRef}
        look={look}
        close={close}
        triggerRef={triggerRef}
        label={rest["aria-label"] || title || "Choose time"}
        footer={
          <>
            {!required && current ? (
              <button type="button" className="ui-pk__btn" onClick={() => { emit(""); close(true); }}>
                Clear
              </button>
            ) : (
              <span />
            )}
            <button type="button" className="ui-pk__btn ui-pk__btn--primary" onClick={() => close(true)}>
              Done
            </button>
          </>
        }
      >
        <TimeColumns value={current} onChange={emit} minuteStep={minuteStep} />
      </PickerPopup>
    </>
  );
}
