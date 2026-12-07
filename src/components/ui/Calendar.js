"use client";

// Month calendar used inside DatePicker / DateTimePicker. Values are "YYYY-MM-DD" strings.
// Keyboard (WAI-ARIA APG date picker): arrows move a day / week, Home / End to the start / end of the
// week, PageUp / PageDown a month (Shift: a year), Enter / Space picks. The title button switches to
// a month grid and then a year grid for quick jumps (e.g. a date of birth).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  displayDate,
  formatDate,
  inRange,
  longDate,
  monthGrid,
  monthName,
  parseDate,
  todayValue,
  weekday,
  WEEKDAYS_LONG,
  WEEKDAYS_SHORT,
} from "./picker-utils";

const Chevron = ({ dir }) => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
    <path d={dir < 0 ? "M12.5 5l-5 5 5 5" : "M7.5 5l5 5-5 5"} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function clampToRange(value, min, max) {
  if (min && value < min) return min;
  if (max && value > max) return max;
  return value;
}

export default function Calendar({ value, min, max, onSelect, autoFocus = true, weekStart = 0 }) {
  const minDate = min ? String(min).slice(0, 10) : "";
  const maxDate = max ? String(max).slice(0, 10) : "";
  const today = todayValue();
  const selected = parseDate(value || "") ? value : "";
  const [focused, setFocused] = useState(() => clampToRange(selected || today, minDate, maxDate));
  const [view, setView] = useState("days"); // days | months | years
  const gridRef = useRef(null);
  const moved = useRef(false);

  const f = parseDate(focused) || parseDate(today);
  const cells = useMemo(() => monthGrid(f.year, f.month, weekStart), [f.year, f.month, weekStart]);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    gridRef.current?.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [focused, view]);

  const go = (next) => {
    moved.current = true;
    setFocused(next);
  };

  const disabledDay = (d) => !inRange(d, minDate, maxDate);

  const onDayKey = (e) => {
    let next = null;
    switch (e.key) {
      case "ArrowLeft": next = addDays(focused, -1); break;
      case "ArrowRight": next = addDays(focused, 1); break;
      case "ArrowUp": next = addDays(focused, -7); break;
      case "ArrowDown": next = addDays(focused, 7); break;
      case "Home": next = addDays(focused, -((weekday(focused) - weekStart + 7) % 7)); break;
      case "End": next = addDays(focused, 6 - ((weekday(focused) - weekStart + 7) % 7)); break;
      case "PageUp": next = addMonths(focused, e.shiftKey ? -12 : -1); break;
      case "PageDown": next = addMonths(focused, e.shiftKey ? 12 : 1); break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (!disabledDay(focused)) onSelect(focused);
        return;
      default:
        return;
    }
    e.preventDefault();
    go(next);
  };

  const shiftMonth = (n) => setFocused((d) => addMonths(d, n));

  if (view === "months" || view === "years") {
    const decadeStart = f.year - (f.year % 12);
    const items =
      view === "months"
        ? Array.from({ length: 12 }, (_, i) => ({ key: i + 1, label: monthName(i + 1).slice(0, 3), full: `${monthName(i + 1)} ${f.year}`, pressed: i + 1 === f.month }))
        : Array.from({ length: 12 }, (_, i) => ({ key: decadeStart + i, label: String(decadeStart + i), full: String(decadeStart + i), pressed: decadeStart + i === f.year }));
    const pick = (key) => {
      moved.current = true;
      if (view === "months") {
        setFocused((d) => formatDate({ year: f.year, month: key, day: Math.min(parseDate(d).day, 28) }));
        setView("days");
      } else {
        setFocused(formatDate({ year: key, month: f.month, day: Math.min(f.day, 28) }));
        setView("months");
      }
    };
    const step = view === "months" ? 12 : 144;
    return (
      <div className="ui-cal">
        <div className="ui-cal__head">
          <button type="button" className="ui-cal__nav" aria-label={view === "months" ? "Previous year" : "Previous 12 years"} onClick={() => shiftMonth(-step)}>
            <Chevron dir={-1} />
          </button>
          <button type="button" className="ui-cal__title" onClick={() => setView(view === "months" ? "years" : "days")} aria-label={view === "months" ? `${f.year}, choose a year` : "Back to the calendar"}>
            {view === "months" ? f.year : `${decadeStart}–${decadeStart + 11}`}
          </button>
          <button type="button" className="ui-cal__nav" aria-label={view === "months" ? "Next year" : "Next 12 years"} onClick={() => shiftMonth(step)}>
            <Chevron dir={1} />
          </button>
        </div>
        <div ref={gridRef} className="ui-cal__grid ui-cal__grid--wide">
          {items.map((it, i) => (
            <button
              key={it.key}
              type="button"
              className="ui-cal__cell"
              aria-pressed={it.pressed}
              aria-label={it.full}
              tabIndex={it.pressed ? 0 : -1}
              data-autofocus={it.pressed && autoFocus ? true : undefined}
              onClick={() => pick(it.key)}
              onKeyDown={(e) => {
                const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
                if (delta === undefined) return;
                e.preventDefault();
                const btns = gridRef.current?.querySelectorAll("button");
                btns?.[(i + delta + 12) % 12]?.focus();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const title = `${monthName(f.month)} ${f.year}`;
  return (
    <div className="ui-cal">
      <div className="ui-cal__head">
        <button type="button" className="ui-cal__nav" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
          <Chevron dir={-1} />
        </button>
        <button type="button" className="ui-cal__title" aria-live="polite" onClick={() => setView("months")} aria-label={`${title}, choose a month`}>
          {title}
        </button>
        <button type="button" className="ui-cal__nav" aria-label="Next month" onClick={() => shiftMonth(1)}>
          <Chevron dir={1} />
        </button>
      </div>
      <div ref={gridRef} role="grid" aria-label={title} className="ui-cal__grid">
        <div role="row" className="ui-cal__row">
          {WEEKDAYS_SHORT.map((_, i) => {
            const idx = (i + weekStart) % 7;
            return (
              <div key={idx} role="columnheader" className="ui-cal__dow" aria-label={WEEKDAYS_LONG[idx]}>
                {WEEKDAYS_SHORT[idx]}
              </div>
            );
          })}
        </div>
        {Array.from({ length: 6 }, (_, w) => (
          <div key={w} role="row" className="ui-cal__row">
            {cells.slice(w * 7, w * 7 + 7).map((d) => {
              const p = parseDate(d);
              const isFocused = d === focused;
              return (
                <button
                  key={d}
                  type="button"
                  role="gridcell"
                  className="ui-cal__cell"
                  tabIndex={isFocused ? 0 : -1}
                  aria-selected={d === selected}
                  aria-current={d === today ? "date" : undefined}
                  aria-label={longDate(d)}
                  title={displayDate(d)}
                  aria-disabled={disabledDay(d) || undefined}
                  data-outside={p.month !== f.month ? true : undefined}
                  data-today={d === today ? true : undefined}
                  data-autofocus={isFocused && autoFocus ? true : undefined}
                  onClick={() => {
                    if (!disabledDay(d)) onSelect(d);
                  }}
                  onKeyDown={onDayKey}
                  onFocus={() => {
                    if (!isFocused) setFocused(d);
                  }}
                >
                  {p.day}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
