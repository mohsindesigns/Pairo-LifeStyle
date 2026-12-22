"use client";

// "Sort: Most popular" for the collection toolbar: a quiet text button opening a small list (not a native select).
// Keyboard: Enter/Space/ArrowDown open it, arrows move, Enter picks, Escape closes.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";

export default function SortMenu({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => wrapRef.current && !wrapRef.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const openMenu = () => {
    setActive(Math.max(0, options.indexOf(value)));
    setOpen(true);
  };
  const pick = (opt) => {
    onChange(opt);
    setOpen(false);
  };

  const onListKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(options[active]); }
    else if (e.key === "Escape" || e.key === "Tab") setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => e.key === "ArrowDown" && (e.preventDefault(), openMenu())}
        className="flex h-11 items-center gap-2 font-[family-name:var(--font-ui)] text-[12px] uppercase tracking-[0.14em] text-ink"
      >
        <span className="hidden sm:inline text-stone">Sort:</span>
        <span className="font-medium">{value}</span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${open ? "rotate-180" : ""}`} strokeWidth={1.5} />
      </button>
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-label="Sort products"
          aria-activedescendant={`sort-opt-${active}`}
          onKeyDown={onListKey}
          className="absolute right-0 top-full z-40 mt-1 min-w-[220px] border border-line bg-paper py-2 outline-none"
        >
          {options.map((opt, i) => (
            <li
              key={opt}
              id={`sort-opt-${i}`}
              role="option"
              aria-selected={opt === value}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(opt)}
              className={`flex cursor-pointer items-center justify-between px-4 py-2.5 font-[family-name:var(--font-ui)] text-[13px] ${i === active ? "bg-bone" : ""} ${opt === value ? "text-ink font-medium" : "text-ink-soft"}`}
            >
              {opt}
              {opt === value && <Check className="h-3.5 w-3.5" strokeWidth={1.5} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
