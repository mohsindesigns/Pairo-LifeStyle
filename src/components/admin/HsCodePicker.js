"use client";

// The HS code picker of the product editor's Customs tab and the order's DHL box: a code already added to products,
// none (the store default from Settings › Shipping › DHL Express), or one typed by hand.

import { useEffect, useState } from "react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { hsCodeDigits, hsCodeError } from "@/lib/customs";

const MANUAL = "__manual";

/** The HS codes already added to products and the store default (loaded once `enabled`). `reload()` after a save. */
export function useHsCodes(enabled = true) {
  const [state, setState] = useState({ codes: [], storeDefault: "" });
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    fetch("/api/admin/products/hs-codes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && Array.isArray(d.codes)) setState({ codes: d.codes, storeDefault: d.storeDefault || "" });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, reloads]);
  return { ...state, reload: () => setReloads((n) => n + 1) };
}

/**
 * value / onChange(code): the HS code text. A saved code the list doesn't have (or a list that didn't load) shows in
 * the typing box. `inputId` is the typing box's id, `hintId` the element describing both.
 */
export default function HsCodePicker({ id, inputId, hintId, value, onChange, hsCodes }) {
  const [manual, setManual] = useState(false);
  const text = value || "";
  const digits = hsCodeDigits(text);
  const choice = manual ? MANUAL : !digits ? "" : hsCodes.codes.some((c) => c.digits === digits) ? digits : MANUAL;

  const choose = (next) => {
    if (next === MANUAL) {
      setManual(true);
      return;
    }
    setManual(false);
    onChange(next ? hsCodes.codes.find((c) => c.digits === next)?.code || next : "");
  };

  return (
    <>
      <ThemedSelect id={id} className="wp-select" aria-describedby={hintId} value={choice} onChange={(e) => choose(e.target.value)}>
        <option value="">{hsCodes.storeDefault ? `None: use the store default (${hsCodes.storeDefault})` : "None"}</option>
        {hsCodes.codes.map((c) => (
          <option key={c.digits} value={c.digits}>
            {`${c.code}${c.description ? ` · ${c.description}` : ""} · ${c.products} product${c.products === 1 ? "" : "s"}`}
          </option>
        ))}
        <option value={MANUAL}>Enter a code manually…</option>
      </ThemedSelect>
      {choice === MANUAL && (
        <input
          id={inputId}
          className="wp-input"
          style={{ marginTop: 6 }}
          placeholder="e.g. 4203.10"
          aria-label="HS code"
          aria-describedby={hintId}
          aria-invalid={!!hsCodeError(text)}
          spellCheck={false}
          inputMode="decimal"
          autoFocus={manual && !text}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </>
  );
}
