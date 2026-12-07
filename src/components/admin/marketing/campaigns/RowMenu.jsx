"use client";

// Accessible "⋯" row-action menu. Rendered in a fixed-position portal so it is never clipped by a
// scrolling table; Esc / outside click / scroll close it; arrow keys move between items.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";

// `button` replaces the default "⋯" trigger: { content: node, className }.
export default function RowMenu({ items, label = "Actions", button, disabled }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const list = (items || []).filter(Boolean);

  const close = useCallback((focusButton) => {
    setOpen(false);
    if (focusButton) btnRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const menuH = menuRef.current?.offsetHeight || list.length * 34 + 12;
    const up = r.bottom + 4 + menuH > window.innerHeight - 8 && r.top - menuH - 4 > 8;
    setPos({ top: up ? r.top - menuH - 4 : r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
  }, [open, list.length]);

  useEffect(() => {
    if (!open) return undefined;
    const first = requestAnimationFrame(() => menuRef.current?.querySelector('[role="menuitem"]')?.focus());
    const onDown = (e) => {
      if (menuRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      close(false);
    };
    const onScroll = () => close(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(first);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, close]);

  const onKeyDown = (e) => {
    const nodes = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])];
    const i = nodes.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); nodes[(i + 1) % nodes.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); nodes[(i - 1 + nodes.length) % nodes.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); nodes[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); nodes[nodes.length - 1]?.focus(); }
    else if (e.key === "Tab") close(false);
  };

  if (!list.length) return null;
  return (
    <div className="mkc-menu-wrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        type="button"
        className={button?.className || "mk-iconbtn"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={button ? undefined : label}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {button ? button.content : <MoreHorizontal aria-hidden="true" />}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          className="mkc-menu mk-root"
          style={{ position: "fixed", top: pos?.top ?? -9999, right: pos?.right ?? 0, visibility: pos ? "visible" : "hidden" }}
          onKeyDown={onKeyDown}
        >
          {list.map((it, idx) => {
            if (it === "sep" || it.sep) return <hr key={`sep-${idx}`} />;
            const Icon = it.icon;
            const content = (<>{Icon && <Icon aria-hidden="true" />}{it.label}</>);
            if (it.href) {
              return (
                <Link key={it.key || it.label} href={it.href} role="menuitem" tabIndex={-1} className="mkc-menu-item" data-tone={it.tone} onClick={() => close(false)}>
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={it.key || it.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="mkc-menu-item"
                data-tone={it.tone}
                disabled={it.disabled}
                onClick={() => { close(false); it.onSelect?.(); }}
              >
                {content}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
}
