"use client";

/**
 * Drop-in replacement for a native <select> that opens the app's own listbox instead of the
 * browser's / phone's picker (WAI-ARIA APG "select-only combobox").
 *
 *   <Select id="x" value={v} onChange={(e) => setV(e.target.value)} className={WP.select}>
 *     <option value="">Choose…</option>
 *     <optgroup label="Group">{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>
 *   </Select>
 *
 * Same props as the native element as used here: value / defaultValue, onChange (gets
 * { target: { value, name, id }, currentTarget } so `e.target.value` handlers work unchanged), name,
 * id (for <label htmlFor>), className, style, disabled, required, title, aria-*, data-*.
 * Children are <option> / <optgroup>, also through .map(), fragments and conditionals.
 * The look follows the context: wp-admin inside .admin-dashboard-container, the storefront's
 * otherwise; `variant="wp" | "store"` forces one. A hidden input carries `name` / `required` so
 * FormData and native required validation keep working.
 */

import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./select.css";
import { CheckIcon, isCoarsePointer, portalHost, resolveLook, useOutsidePress, usePopoverPlacement } from "./popover";

const SEARCH_THRESHOLD = 12;
const PAGE = 10;

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf(node.props.children);
  return "";
}

/** Flattens <option>/<optgroup> children (through arrays, fragments and conditionals). */
function parseItems(children) {
  const items = [];
  const walk = (nodes, groupDisabled) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === Fragment) return walk(child.props.children, groupDisabled);
      if (child.type === "optgroup") {
        const disabled = groupDisabled || !!child.props.disabled;
        items.push({ kind: "group", label: child.props.label ?? "", disabled });
        return walk(child.props.children, disabled);
      }
      if (child.type === "option") {
        const label = textOf(child.props.children) || (child.props.label != null ? String(child.props.label) : "");
        const value = child.props.value !== undefined && child.props.value !== null ? String(child.props.value) : label;
        if (child.props.hidden) return;
        items.push({ kind: "option", value, label, disabled: groupDisabled || !!child.props.disabled });
        return;
      }
      if (process.env.NODE_ENV !== "production") {
        console.warn("<Select>: only <option> / <optgroup> children are supported; ignoring", child.type);
      }
    });
  };
  walk(children, false);
  return items;
}

function filterItems(items, query) {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const out = [];
  let group = null;
  for (const it of items) {
    if (it.kind === "group") { group = it; continue; }
    if (it.label.toLowerCase().includes(q)) {
      if (group) { out.push(group); group = null; }
      out.push(it);
    }
  }
  return out;
}

const enabledIdx = (list) => list.map((it, i) => (it.kind === "option" && !it.disabled ? i : -1)).filter((i) => i >= 0);

export default function Select({
  value,
  defaultValue,
  onChange,
  name,
  id,
  className = "",
  style,
  disabled = false,
  required = false,
  variant,
  children,
  ref,
  onKeyDown: userKeyDown,
  onBlur: userBlur,
  onClick: userClick,
  onMouseDown: userMouseDown,
  ...rest
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const listRef = useRef(null);
  const searchRef = useRef(null);
  const typeRef = useRef({ text: "", at: 0 });
  const nativeRef = useRef(null);

  const items = useMemo(() => parseItems(children), [children]);
  const options = useMemo(() => items.filter((i) => i.kind === "option"), [items]);

  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue !== undefined && defaultValue !== null ? String(defaultValue) : undefined);
  const raw = controlled ? (value === null ? "" : String(value)) : inner;
  const selected = options.find((o) => o.value === raw) || options.find((o) => !o.disabled) || options[0] || null;
  const current = selected ? selected.value : "";

  const [openState, setOpen] = useState(false);
  const open = openState && !disabled;
  const [look, setLook] = useState({ variant: "store" });
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [host, setHost] = useState(null);

  const searchable = options.length > SEARCH_THRESHOLD;
  const visible = useMemo(() => filterItems(items, query), [items, query]);

  const setTriggerRef = useCallback((el) => {
    triggerRef.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  }, [ref]);

  const close = useCallback((focusTrigger) => {
    setOpen(false);
    setQuery("");
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openList = useCallback((pick) => {
    if (disabled) return;
    const t = triggerRef.current;
    setLook(resolveLook(t, variant));
    setHost(portalHost(t));
    setQuery("");
    const idx = items.indexOf(selected);
    const enabled = enabledIdx(items);
    let start = idx >= 0 && !items[idx].disabled ? idx : enabled[0] ?? -1;
    if (pick === "first") start = enabled[0] ?? -1;
    if (pick === "last") start = enabled[enabled.length - 1] ?? -1;
    if (typeof pick === "number") start = pick;
    setActive(start);
    setOpen(true);
  }, [disabled, variant, items, selected]);

  const commit = useCallback((opt) => {
    if (!opt || opt.disabled) return;
    // Focus goes back to the trigger before onChange runs, so a handler that moves focus (e.g. the
    // rich-text toolbar refocusing its editor) keeps it.
    close(true);
    if (opt.value === current) return;
    if (!controlled) setInner(opt.value);
    if (onChange) {
      const target = { value: opt.value, name, id, type: "select-one" };
      onChange({
        target,
        currentTarget: target,
        type: "change",
        preventDefault() {},
        stopPropagation() {},
        persist() {},
        isDefaultPrevented: () => false,
        isPropagationStopped: () => false,
      });
    }
  }, [close, current, controlled, onChange, name, id]);

  const onLost = useCallback(() => close(false), [close]);
  usePopoverPlacement(open, triggerRef, popRef, { maxHeight: look.variant === "wp" ? 420 : 360, onLost });
  const outsideRefs = useMemo(() => [triggerRef, popRef], []);
  useOutsidePress(open, outsideRefs, useCallback(() => close(false), [close]));

  // Focusing the search box on open.
  useEffect(() => {
    if (open && searchable && !isCoarsePointer()) searchRef.current?.focus({ preventScroll: true });
  }, [open, searchable]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open || active < 0) return;
    const el = listRef.current?.querySelector(`[data-idx="${active}"]`);
    if (el && listRef.current) {
      const l = listRef.current;
      if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop;
      else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight;
    }
  }, [open, active, visible]);

  const search = (q) => {
    setQuery(q);
    setActive(enabledIdx(filterItems(items, q))[0] ?? -1);
  };

  const move = (list, from, delta) => {
    const enabled = enabledIdx(list);
    if (!enabled.length) return -1;
    let p = enabled.indexOf(from);
    if (p < 0) return delta > 0 ? (enabled.find((i) => i > from) ?? enabled[enabled.length - 1]) : ([...enabled].reverse().find((i) => i < from) ?? enabled[0]);
    p = Math.min(enabled.length - 1, Math.max(0, p + delta));
    return enabled[p];
  };

  const typeahead = (ch) => {
    const now = Date.now();
    const st = typeRef.current;
    st.text = now - st.at > 600 ? ch : st.text + ch;
    st.at = now;
    const text = st.text.toLowerCase();
    const allSame = text.split("").every((c) => c === text[0]);
    const enabled = enabledIdx(items);
    const from = open ? active : items.indexOf(selected);
    const order = [...enabled.filter((i) => i > from), ...enabled.filter((i) => i <= from)];
    const startsWith = (i, s) => items[i].label.trim().toLowerCase().startsWith(s);
    let hit = order.find((i) => startsWith(i, text));
    if (hit === undefined && allSame) hit = order.find((i) => startsWith(i, text[0]));
    return hit;
  };

  const handleKeys = (e, list, inSearch) => {
    const { key } = e;
    if (!open) {
      if ((key === "ArrowDown" || key === "ArrowUp") || key === "Enter" || key === " ") {
        e.preventDefault();
        openList();
        return true;
      }
      if (key === "Home" || key === "End") { e.preventDefault(); openList(key === "Home" ? "first" : "last"); return true; }
      if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && key !== " ") {
        const hit = typeahead(key);
        e.preventDefault();
        openList(hit ?? undefined);
        return true;
      }
      return false;
    }
    switch (key) {
      case "ArrowDown": e.preventDefault(); setActive((a) => move(list, a, 1)); return true;
      case "ArrowUp":
        e.preventDefault();
        if (e.altKey) { commit(list[active]); return true; }
        setActive((a) => move(list, a, -1)); return true;
      case "PageDown": e.preventDefault(); setActive((a) => move(list, a, PAGE)); return true;
      case "PageUp": e.preventDefault(); setActive((a) => move(list, a, -PAGE)); return true;
      case "Home": if (inSearch) return false; e.preventDefault(); setActive(enabledIdx(list)[0] ?? -1); return true;
      case "End": if (inSearch) return false; e.preventDefault(); { const en = enabledIdx(list); setActive(en[en.length - 1] ?? -1); } return true;
      case "Enter": e.preventDefault(); if (active >= 0) commit(list[active]); else close(true); return true;
      case "Escape": e.preventDefault(); close(true); return true;
      case "Tab": close(false); if (inSearch) triggerRef.current?.focus({ preventScroll: true }); return false;
      case " ":
        if (inSearch) return false;
        e.preventDefault();
        if (typeRef.current.text && Date.now() - typeRef.current.at < 600) { const hit = typeahead(" "); if (hit !== undefined) setActive(hit); return true; }
        if (active >= 0) commit(list[active]);
        return true;
      default:
        if (!inSearch && key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          if (searchable && searchRef.current) {
            searchRef.current.focus({ preventScroll: true });
            search(query + key);
            return true;
          }
          const hit = typeahead(key);
          if (hit !== undefined) setActive(hit);
          return true;
        }
        return false;
    }
  };

  const onTriggerKeyDown = (e) => {
    userKeyDown?.(e);
    if (e.defaultPrevented && !open) return;
    if (handleKeys(e, visible, false)) e.stopPropagation();
  };

  // Opens on press, as a native select does (a layout shift between press and release must not
  // swallow the click); a click with no press (label activation, element.click()) toggles too.
  const toggle = () => {
    if (disabled) return;
    if (open) close(true);
    else openList();
  };
  const onTriggerMouseDown = (e) => {
    userMouseDown?.(e);
    if (e.button !== 0 || disabled) return;
    e.preventDefault();
    triggerRef.current?.focus({ preventScroll: true });
    toggle();
  };
  const onTriggerClick = (e) => {
    userClick?.(e);
    if (e.detail === 0) toggle();
  };

  const onTriggerBlur = (e) => {
    userBlur?.(e);
    const to = e.relatedTarget;
    if (open && to && popRef.current?.contains(to)) return;
    if (open && to) close(false);
  };

  const shown = selected ? selected.label : "";

  // The hidden native control's value changes without user input: tell validation listeners so a
  // shown "please choose" message clears, and mirror its invalid state onto the visible trigger.
  useEffect(() => {
    const n = nativeRef.current;
    if (n?.dataset.appErrorId) n.dispatchEvent(new Event("input", { bubbles: true }));
  }, [current]);
  useEffect(() => {
    const n = nativeRef.current;
    const t = triggerRef.current;
    if (!n || !t || typeof MutationObserver === "undefined") return undefined;
    const sync = () => {
      const bad = n.getAttribute("aria-invalid");
      if (bad) t.setAttribute("aria-invalid", bad);
      else if (!("aria-invalid" in rest)) t.removeAttribute("aria-invalid");
      const by = n.getAttribute("aria-describedby");
      if (by) t.setAttribute("aria-describedby", by);
      else if (!("aria-describedby" in rest)) t.removeAttribute("aria-describedby");
    };
    const mo = new MutationObserver(sync);
    mo.observe(n, { attributes: true, attributeFilter: ["aria-invalid", "aria-describedby"] });
    return () => mo.disconnect();
  }, [name, required]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeId = open && active >= 0 && visible[active] ? `${uid}-o${active}` : undefined;

  const popup = open && host ? createPortal(
    <div
      ref={popRef}
      className="ui-pop"
      data-variant={look.variant}
      style={look.style}
      onMouseDown={(e) => { if (e.target !== searchRef.current) e.preventDefault(); e.stopPropagation(); }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {searchable && (
        <div className="ui-pop__search">
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => handleKeys(e, visible, true)}
            onBlur={(e) => { const to = e.relatedTarget; if (to && to !== triggerRef.current && !popRef.current?.contains(to)) close(false); }}
            placeholder="Search…"
            aria-label="Search options"
            aria-controls={listId}
            aria-activedescendant={activeId}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      )}
      <div ref={listRef} id={listId} role="listbox" className="ui-pop__list" aria-label={rest["aria-label"] || undefined} aria-labelledby={rest["aria-labelledby"] || undefined}>
        {visible.length === 0 && <div className="ui-pop__empty">No matches</div>}
        {visible.map((it, i) => it.kind === "group" ? (
          <div key={`g${i}`} role="presentation" className="ui-pop__group" data-disabled={it.disabled || undefined}>{it.label}</div>
        ) : (
          <div
            key={`o${i}-${it.value}`}
            id={`${uid}-o${i}`}
            role="option"
            data-idx={i}
            aria-selected={it === selected}
            aria-disabled={it.disabled || undefined}
            data-active={i === active || undefined}
            className="ui-pop__opt"
            onMouseMove={() => { if (!it.disabled && active !== i) setActive(i); }}
            onClick={() => commit(it)}
          >
            {it === selected && <CheckIcon />}
            <span>{it.label || " "}</span>
          </div>
        ))}
      </div>
    </div>,
    host,
  ) : null;

  return (
    <>
      <button
        {...rest}
        ref={setTriggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={searchable ? undefined : activeId}
        aria-required={required || rest["aria-required"] || undefined}
        disabled={disabled}
        className={`ui-select${className ? ` ${className}` : ""}`}
        style={style}
        data-value={current}
        onClick={onTriggerClick}
        onMouseDown={onTriggerMouseDown}
        onKeyDown={onTriggerKeyDown}
        onBlur={onTriggerBlur}
      >
        <span className="ui-select__value">
          <span className="ui-select__text">{shown || " "}</span>
          {/* Invisible copies of every label: the control is as wide as its longest option, as a native select is. */}
          {options.slice(0, 300).map((o, i) => (
            <span key={i} className="ui-select__sizer" aria-hidden="true">{o.label}</span>
          ))}
        </span>
        <svg className="ui-select__chev" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {(name || required) && (
        // Hidden native control for the form: carries `name` into FormData and `required` into
        // the browser's validation (and the app's FormValidationUI messages).
        <select
          ref={nativeRef}
          className="ui-select__native"
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          value={current}
          required={required}
          disabled={disabled}
          onChange={() => {}}
          onInvalid={() => triggerRef.current?.focus({ preventScroll: true })}
        >
          <option value={current}>{shown}</option>
        </select>
      )}
      {popup}
    </>
  );
}
