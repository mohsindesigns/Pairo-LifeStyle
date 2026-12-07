"use client";

// Shared plumbing for the app's own pickers (DatePicker, TimePicker, DateTimePicker, ColorPicker):
// a trigger button that opens a non-modal popup dialog, portalled and placed like the app's
// dropdowns (popover.js), plus the hidden form control that keeps `name` / `required` working.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./select.css";
import "./pickers.css";
import { portalHost, resolveLook, useOutsidePress, usePopoverPlacement } from "./popover";

export function usePickerPopup({ disabled = false, variant } = {}) {
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const [openState, setOpen] = useState(false);
  const [look, setLook] = useState({ variant: "store" });
  const [host, setHost] = useState(null);
  const open = openState && !disabled;

  const close = useCallback((focusTrigger) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openPopup = useCallback(() => {
    if (disabled) return;
    const t = triggerRef.current;
    setLook(resolveLook(t, variant));
    setHost(portalHost(t));
    setOpen(true);
  }, [disabled, variant]);

  const toggle = useCallback(() => (open ? close(true) : openPopup()), [open, close, openPopup]);

  const onLost = useCallback(() => close(false), [close]);
  const place = usePopoverPlacement(open, triggerRef, popRef, { maxHeight: 520, onLost });
  const refs = useMemo(() => [triggerRef, popRef], []);
  useOutsidePress(open, refs, onLost);

  const onTriggerBlur = useCallback((e) => {
    const to = e.relatedTarget;
    if (open && to && !popRef.current?.contains(to)) close(false);
  }, [open, close]);

  return { open, openPopup, close, toggle, onTriggerBlur, triggerRef, popRef, look, host, place };
}

/** The popup container. Moves focus to the element marked data-autofocus when it opens, closes on
 *  Escape (focus back to the trigger) and when focus leaves both it and the trigger. */
export function PickerPopup({ open, host, popRef, look, close, triggerRef, label, children, footer }) {

  useEffect(() => {
    if (!open) return undefined;
    const id = requestAnimationFrame(() => {
      const el = popRef.current?.querySelector("[data-autofocus]") || popRef.current;
      el?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [open, popRef]);

  if (!open || !host) return null;
  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      tabIndex={-1}
      className="ui-pop ui-pk"
      data-variant={look.variant}
      style={look.style}
      onKeyDown={(e) => {
        // The popup is portalled, so to the page it is "outside" whatever form or popover holds the
        // trigger. Keep its keys and presses to itself: React's stopPropagation alone does not stop
        // listeners added on document (where React itself listens), stopImmediatePropagation does.
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation?.();
        if (e.key === "Escape") {
          e.preventDefault();
          close(true);
        }
      }}
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (to && !popRef.current?.contains(to) && to !== triggerRef.current) close(false);
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation?.();
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation?.();
      }}
    >
      <div className="ui-pk__body">{children}</div>
      {footer ? <div className="ui-pk__foot">{footer}</div> : null}
    </div>,
    host
  );
}

/** Visually hidden native input that carries `name` into FormData and `required` into the form's
 *  validation (the app's form-validation UI shows the message; focus goes to the trigger). */
export function HiddenFormValue({ name, value, required, disabled, triggerRef }) {
  if (!name && !required) return null;
  return (
    <input
      className="ui-select__native"
      tabIndex={-1}
      aria-hidden="true"
      type="text"
      name={name}
      value={value || ""}
      required={required}
      disabled={disabled}
      onChange={() => {}}
      onInvalid={() => triggerRef.current?.focus({ preventScroll: true })}
    />
  );
}

/** Props a picker passes straight to its trigger button. */
export function triggerAria(rest) {
  const out = {};
  for (const k of Object.keys(rest)) {
    if (k.startsWith("aria-") || k.startsWith("data-")) out[k] = rest[k];
  }
  return out;
}

export function CalendarIcon() {
  return (
    <svg className="ui-pk-trigger__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="3" y="4.5" width="14" height="12.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 8.5h14M7 2.5v4M13 2.5v4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function ClockIcon() {
  return (
    <svg className="ui-pk-trigger__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 6v4.25l2.75 1.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
