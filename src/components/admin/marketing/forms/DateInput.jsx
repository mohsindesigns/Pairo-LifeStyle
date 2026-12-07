"use client";

// Date field without the browser's date picker: a button showing the date that opens a small
// month calendar. value / onChange use ISO strings (or null). `endOfDay` stores 23:59:59 of the
// picked day (for "run until"). Temporary local component: swap for the shared app date picker
// once it exists.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const fmt = (d) => d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export default function DateInput({ id, value, onChange, placeholder = "Any date", endOfDay = false, label }) {
  const selected = value ? new Date(value) : null;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const d = selected || new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const first = (month.getDay() + 6) % 7; // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const today = new Date();

  const pick = (d) => {
    const v = new Date(d);
    if (endOfDay) v.setHours(23, 59, 59, 0);
    else v.setHours(0, 0, 0, 0);
    onChange(v.toISOString());
    setOpen(false);
  };

  return (
    <span className="mkfo-date" ref={wrap}>
      <button id={id} type="button" className="mk-btn mkfo-date-btn" aria-expanded={open} aria-label={label ? `${label}: ${selected ? fmt(selected) : placeholder}` : undefined} onClick={() => setOpen((o) => !o)}>
        {selected ? fmt(selected) : <span className="mk-muted">{placeholder}</span>}
      </button>
      {selected && (
        <button type="button" className="mkfo-linkbtn" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
      {open && (
        <div className="mkfo-cal" role="dialog" aria-label={label || "Choose a date"}>
          <div className="mkfo-cal-head">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</span>
            <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="mkfo-cal-grid">
            {DAYS.map((d) => (
              <span key={d}>{d}</span>
            ))}
            {cells.map((d, i) =>
              d ? (
                <button key={i} type="button" aria-pressed={Boolean(sameDay(d, selected))} className={sameDay(d, today) ? "is-today" : undefined} onClick={() => pick(d)}>
                  {d.getDate()}
                </button>
              ) : (
                <span key={i} />
              )
            )}
          </div>
        </div>
      )}
    </span>
  );
}
