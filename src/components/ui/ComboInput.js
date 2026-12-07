"use client";

/**
 * A text input with a suggestion popup: the app's own replacement for <input list> + <datalist>.
 * Free text still works; suggestions are filtered by what is typed and picked with the mouse or
 * Up/Down + Enter. All other props go to the <input> unchanged.
 *
 *   <ComboInput id="lab" value={lab} onChange={(e) => setLab(e.target.value)} suggestions={labs} className={WP.input} />
 *
 * onChange receives the real input event while typing and { target: { value, name, id } } when a
 * suggestion is picked, so `e.target.value` handlers work in both cases.
 */

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./select.css";
import { portalHost, resolveLook, useOutsidePress, usePopoverPlacement } from "./popover";

export default function ComboInput({
  suggestions = [],
  value,
  onChange,
  onKeyDown,
  onBlur,
  onFocus,
  onClick,
  variant,
  maxSuggestions = 100,
  ref,
  ...rest
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const inputRef = useRef(null);
  const popRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [look, setLook] = useState({ variant: "store" });
  const [host, setHost] = useState(null);

  const text = value == null ? "" : String(value);
  const matches = useMemo(() => {
    const uniq = [...new Set((suggestions || []).filter((s) => s != null && s !== "").map(String))];
    const q = text.trim().toLowerCase();
    const list = q ? uniq.filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q) : uniq;
    return list.slice(0, maxSuggestions);
  }, [suggestions, text, maxSuggestions]);
  const showing = open && matches.length > 0;

  const setRef = useCallback((el) => {
    inputRef.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  }, [ref]);

  const show = () => {
    if (rest.disabled || rest.readOnly) return;
    setLook(resolveLook(inputRef.current, variant));
    setHost(portalHost(inputRef.current));
    setOpen(true);
  };
  const hide = useCallback(() => { setOpen(false); setActive(-1); }, []);

  const pick = (s) => {
    hide();
    const target = { value: s, name: rest.name, id: rest.id };
    onChange?.({ target, currentTarget: target, type: "change", preventDefault() {}, stopPropagation() {}, persist() {} });
    inputRef.current?.focus({ preventScroll: true });
  };

  usePopoverPlacement(showing, inputRef, popRef, { maxHeight: 280, onLost: hide });
  const refs = useMemo(() => [inputRef, popRef], []);
  useOutsidePress(showing, refs, hide);

  const keyDown = (e) => {
    if (showing) {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % matches.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a <= 0 ? matches.length - 1 : a - 1)); return; }
      if (e.key === "Enter" && active >= 0 && matches[active] !== undefined) { e.preventDefault(); e.stopPropagation(); pick(matches[active]); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); return; }
      if (e.key === "Tab") hide();
    } else if (e.key === "ArrowDown" && matches.length) {
      e.preventDefault();
      show();
      setActive(0);
      return;
    }
    onKeyDown?.(e);
  };

  const activeId = showing && active >= 0 ? `${uid}-o${active}` : undefined;

  return (
    <>
      <input
        {...rest}
        ref={setRef}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={showing ? listId : undefined}
        aria-activedescendant={activeId}
        autoComplete={rest.autoComplete ?? "off"}
        onChange={(e) => { onChange?.(e); show(); setActive(-1); }}
        onKeyDown={keyDown}
        onFocus={(e) => { onFocus?.(e); }}
        onClick={(e) => { onClick?.(e); if (!open) show(); }}
        onBlur={(e) => { onBlur?.(e); if (!popRef.current?.contains(e.relatedTarget)) hide(); }}
      />
      {showing && host && createPortal(
        <div
          ref={popRef}
          className="ui-pop"
          data-variant={look.variant}
          style={look.style}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div id={listId} role="listbox" className="ui-pop__list">
            {matches.map((s, i) => (
              <div
                key={s}
                id={`${uid}-o${i}`}
                role="option"
                aria-selected={i === active}
                data-active={i === active || undefined}
                className="ui-pop__opt ui-pop__opt--plain"
                onMouseMove={() => active !== i && setActive(i)}
                onClick={() => pick(s)}
              >
                <span>{s}</span>
              </div>
            ))}
          </div>
        </div>,
        host,
      )}
    </>
  );
}
