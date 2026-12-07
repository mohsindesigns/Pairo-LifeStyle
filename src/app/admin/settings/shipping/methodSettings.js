// Numeric settings per shipping provider. `required` fields must be a number on
// save; optional fields left blank are omitted (the providers in
// src/services/shipping/providers treat a missing value as 0 — e.g. a missing
// FREE_SHIPPING minimumOrderAmount means "no minimum, always free").
export const NUMERIC_METHOD_FIELDS = {
  FLAT_RATE: [
    { key: "cost", label: "Shipping cost", required: true },
    { key: "perItemCost", label: "Extra cost per item", required: false },
  ],
  FREE_SHIPPING: [
    { key: "minimumOrderAmount", label: "Minimum order amount", required: false },
    { key: "fallbackCost", label: "Fallback cost", required: false },
  ],
  LOCAL_PICKUP: [{ key: "cost", label: "Handling fee", required: false }],
};

const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/**
 * Turns the editor's raw settings (numeric inputs kept as strings while editing)
 * into what gets saved. Returns { settings } or { error }.
 */
// Conditions edited on the Shipping screen: order subtotal / number of items compared with a
// non-negative number. Other kinds already stored on a method are passed through unchanged.
export const NUMERIC_CONDITIONS = ["subtotal", "quantity"];
const OPERATORS = [">", "<", ">=", "<=", "==", "!="];

/** Returns null when the conditions can be saved, otherwise the reason they can't. */
export function validateConditions(conditions) {
  if (conditions === undefined) return null;
  if (!Array.isArray(conditions)) return "Conditions must be a list.";
  for (const c of conditions) {
    if (!c || !OPERATORS.includes(c.operator)) return "A condition has an unknown comparison.";
    if (NUMERIC_CONDITIONS.includes(c.type)) {
      const v = Number(c.value);
      if (c.value === "" || c.value === null || c.value === undefined || !Number.isFinite(v) || v < 0) return "Every condition needs an amount of zero or more.";
      if (c.type === "quantity" && !Number.isInteger(v)) return "A number of items must be a whole number.";
    }
  }
  return null;
}

/** Conditions as stored: numeric values saved as numbers. */
export function cleanConditions(conditions) {
  if (!Array.isArray(conditions)) return conditions;
  return conditions.map((c) => (NUMERIC_CONDITIONS.includes(c.type) ? { type: c.type, operator: c.operator, value: Number(c.value) } : c));
}

export function normalizeMethodSettings(provider, settings) {
  const out = { ...(settings || {}) };
  for (const field of NUMERIC_METHOD_FIELDS[provider] || []) {
    const raw = out[field.key];
    if (isBlank(raw)) {
      if (field.required) return { error: `${field.label} is required.` };
      delete out[field.key];
      continue;
    }
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isFinite(n)) return { error: `${field.label} must be a number.` };
    if (n < 0) return { error: `${field.label} cannot be negative.` };
    out[field.key] = n;
  }
  return { settings: out };
}
