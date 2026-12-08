"use client";

// Undo / redo for a controlled value (shared by the email and the sign-up form builders). commit(next, key) records the current value before emitting
// `next`; consecutive commits with the same key within 900 ms (typing in one field) form one step.
// When the parent replaces the value from outside (e.g. a template loads), the history resets.
// The history update and the parent's onChange happen in the same event, so React renders them
// together and the two never disagree.

import { useCallback, useRef, useState } from "react";

const LIMIT = 100;

// Parents often pass a fresh wrapper ({ blocks, design } for emails, { form, success, design } for
// sign-up forms) on every render; compare the parts.
const same = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b), "blocks", "design"]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
};
const GROUP_MS = 900;

export default function useBuilderHistory(value, onChange) {
  const [hist, setHist] = useState({ past: [], future: [], present: value });
  const lastRef = useRef({ key: null, at: 0 });

  // External change: adopt it and start a fresh history (adjusting state while rendering).
  let current = hist;
  if (!same(value, hist.present)) {
    current = { past: [], future: [], present: value };
    setHist(current);
  }

  const commit = useCallback(
    (next, key) => {
      const now = Date.now();
      const grouped = Boolean(key) && lastRef.current.key === key && now - lastRef.current.at < GROUP_MS;
      lastRef.current = { key: key || null, at: now };
      setHist((h) => ({
        past: grouped ? h.past : [...h.past, h.present].slice(-LIMIT),
        future: [],
        present: next,
      }));
      onChange?.(next);
    },
    [onChange]
  );

  const undo = useCallback(() => {
    if (!current.past.length) return;
    lastRef.current = { key: null, at: 0 };
    const prev = current.past[current.past.length - 1];
    setHist({ past: current.past.slice(0, -1), future: [current.present, ...current.future].slice(0, LIMIT), present: prev });
    onChange?.(prev);
  }, [current, onChange]);

  const redo = useCallback(() => {
    if (!current.future.length) return;
    lastRef.current = { key: null, at: 0 };
    const next = current.future[0];
    setHist({ past: [...current.past, current.present].slice(-LIMIT), future: current.future.slice(1), present: next });
    onChange?.(next);
  }, [current, onChange]);

  return { commit, undo, redo, canUndo: current.past.length > 0, canRedo: current.future.length > 0 };
}
