"use client";

// Shipping options on the bag page, like WooCommerce's cart totals: the customer picks the
// country they ship to and sees the shipping methods set up for it under Shipping in the dashboard
// (e.g. "Standard" and "Express"), with their prices, before checkout. The choice carries on:
// checkout starts with that country and keeps the same method when the full address offers it.

import { useEffect, useState } from "react";
import { COUNTRIES } from "@/lib/countries";
import { useMoney } from "@/lib/useStoreCurrency";
import ThemedSelect from "@/components/ui/ThemedSelect";

const METHOD_KEY = "pairo-shipping-method";
const COUNTRY_KEY = "pairo-ship-country";
// The checkout page's own saved form (src/app/checkout/page.js): the bag fills in the country.
const CHECKOUT_DRAFT_KEY = "pairo-checkout-draft";

export function rememberShippingChoice(methodId) {
  try { sessionStorage.setItem(METHOD_KEY, String(methodId)); } catch { /* storage off */ }
}
export function rememberedShippingChoice() {
  try { return sessionStorage.getItem(METHOD_KEY); } catch { return null; }
}

function readDraft() {
  try { return JSON.parse(sessionStorage.getItem(CHECKOUT_DRAFT_KEY) || "null"); } catch { return null; }
}

/** The country the bag starts with: the one typed at checkout, else the last one picked here. */
function initialCountry() {
  const draftCode = readDraft()?.fields?.countryCode;
  if (draftCode && COUNTRIES.some((c) => c.code === draftCode)) return draftCode;
  try {
    const saved = sessionStorage.getItem(COUNTRY_KEY);
    if (saved && COUNTRIES.some((c) => c.code === saved)) return saved;
  } catch { /* storage off */ }
  return "";
}

/** Picks a country in the bag and pre-fills it at checkout (only when checkout has no other country yet). */
function chooseCountry(code) {
  const c = COUNTRIES.find((x) => x.code === code);
  if (!c) return;
  try {
    sessionStorage.setItem(COUNTRY_KEY, code);
    const draft = readDraft();
    const fields = draft?.fields || {};
    if (fields.countryCode !== code) {
      // A new country clears the state / city typed for the old one.
      const next = { ...fields, country: c.name, countryCode: code, state: "", stateCode: "", city: "", county: "", zip: "" };
      sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify({ v: 1, key: draft?.key || "", submitted: draft?.submitted === true, ...draft, fields: next }));
    }
  } catch { /* storage off */ }
}

/**
 * Loads the rates for the bag's country and keeps the chosen one in the cart's selectedShipping.
 * Returns { country, setCountry, status: "pick" | "loading" | "none" | "free" | "ready", rates }.
 * "free": no shipping method is set up for that country, so the server charges nothing for shipping.
 */
export function useBagShippingRates({ enabled, subtotal, items, setSelectedShipping }) {
  const [country, setCountryState] = useState("");
  const [state, setState] = useState({ status: "pick", rates: [] });
  const quantity = items.reduce((n, i) => n + (Number(i.quantity) || 1), 0);

  // Start with the country already known (checkout or an earlier pick), else the visitor's own.
  useEffect(() => {
    let cancelled = false;
    // sessionStorage is only readable in the browser, so this runs after the first render.
    const known = initialCountry();
    if (known) {
      Promise.resolve().then(() => { if (!cancelled) setCountryState(known); });
      return () => { cancelled = true; };
    }
    fetch("/api/shipping/calculate", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const code = String(d?.visitorCountry || "").toUpperCase();
        if (!cancelled && COUNTRIES.some((c) => c.code === code)) setCountryState(code);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const setCountry = (code) => {
    setCountryState(code);
    chooseCountry(code);
  };

  useEffect(() => {
    if (!enabled || !items.length || !country) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setState((s) => ({ ...s, status: "loading" }));
      try {
        const name = COUNTRIES.find((c) => c.code === country)?.name || country;
        const res = await fetch("/api/shipping/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            address: { country: name, countryCode: country },
            subtotal: Math.max(0, Number(subtotal) || 0),
            items: items.map((i) => ({ quantity: Number(i.quantity) || 1 })),
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        // Pickup is chosen at checkout, where the pickup address is shown.
        const rates = data.success && data.shippingEnabled !== false
          ? (data.rates || []).filter((r) => r.provider !== "LOCAL_PICKUP")
          : [];
        const noMethods = data.success && data.shippingEnabled !== false && (data.rates || []).length === 0;
        setState({ status: rates.length ? "ready" : noMethods ? "free" : "none", rates });
        if (!rates.length) { setSelectedShipping(null); return; }
        // Keep the method already chosen (here or at checkout), else the one remembered, else the first.
        setSelectedShipping((prev) => {
          const want = prev?.methodId ?? rememberedShippingChoice();
          return rates.find((r) => String(r.methodId) === String(want)) || rates[0];
        });
      } catch {
        if (!cancelled) setState({ status: "none", rates: [] });
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // quantity, not items: a new array on every render would refetch endlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, country, subtotal, quantity, items.length, setSelectedShipping]);

  return { country, setCountry, ...state };
}

/** "Ship to" and the methods for that country, under the Shipping line of the order summary. */
export function BagShipping({ bag, selectedShipping, setSelectedShipping, freeByPromo }) {
  const { price } = useMoney();
  return (
    <div className="space-y-2.5">
      <label className="flex items-center justify-between gap-3 text-[11px] font-bold text-black/60 uppercase tracking-wider">
        <span>Ship to</span>
        <ThemedSelect
          value={bag.country}
          onChange={(e) => bag.setCountry(e.target.value)}
          className="max-w-[60%] bg-white border border-neutral-300 rounded-[4px] px-2 py-1.5 text-[12px] font-semibold normal-case tracking-normal text-black outline-none focus:border-black"
        >
          <option value="" disabled>Choose a country</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </ThemedSelect>
      </label>
      {bag.status === "loading" && <p className="text-[11px] text-black/50">Checking shipping options…</p>}
      {bag.status === "free" && bag.country && (
        <p className="text-[11px] font-semibold text-black/60" role="status">Free delivery to this country.</p>
      )}
      {bag.status === "none" && bag.country && (
        <p className="text-[11px] text-black/50" role="status">Shipping options are shown at checkout.</p>
      )}
      {bag.status === "ready" && (
        <fieldset className="space-y-2" aria-label="Shipping method">
          {bag.rates.map((rate) => {
            const on = String(selectedShipping?.methodId) === String(rate.methodId);
            const free = freeByPromo || Number(rate.cost) === 0;
            return (
              <label
                key={rate.methodId}
                className={`flex items-center gap-3 rounded-[4px] border bg-white px-3 py-2.5 cursor-pointer transition-colors ${on ? "border-black" : "border-neutral-200 hover:border-neutral-400"}`}
              >
                <input
                  type="radio"
                  name="bag-shipping-method"
                  checked={on}
                  onChange={() => { setSelectedShipping(rate); rememberShippingChoice(rate.methodId); }}
                  className="accent-black m-0"
                />
                <span className="flex-1 min-w-0 text-[12px] font-semibold text-black">
                  {rate.methodName}
                  {rate.description ? <small className="block text-[11px] font-normal text-black/50">{rate.description}</small> : null}
                </span>
                <span className="text-[12px] font-bold text-black font-mono">{free ? "Free" : price(rate.cost)}</span>
              </label>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}
