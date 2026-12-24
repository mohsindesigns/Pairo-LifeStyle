// A product's customs details (Product › Customs): its HS code, the description customs reads and where it was made.
// Pure, so the product editor, the products API and the DHL label (src/lib/dhl/payload.js) share one set of rules.
import { normalizeMaterials } from "./customsMaterials";

/** The digits of an HS code, to check and compare codes ("4203.10.00" → "42031000"). */
export function hsCodeDigits(value) {
  return String(value ?? "").replace(/\D/g, "");
}

/**
 * An HS code as it goes to DHL and onto the customs invoice: written with the dots staff typed ("6202.90.0090"), without
 * spaces or dashes. DHL takes 18 characters at most, so a longer one goes as its digits.
 */
export function hsCodeText(value) {
  const text = String(value ?? "").replace(/[^\d.]/g, "").replace(/\.{2,}/g, ".").replace(/^\.|\.$/g, "");
  return text.length > 18 ? hsCodeDigits(text) : text;
}

/** Why an HS code can't be saved, as a sentence for the admin; "" when it's fine (an empty code is fine). */
export function hsCodeError(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/[^\d.\s-]/.test(text)) return "An HS code has only digits (dots and spaces are fine), e.g. 4203.10.";
  const digits = hsCodeDigits(text);
  if (digits.length < 6) return "An HS code has at least 6 digits, e.g. 4203.10.";
  if (digits.length > 18) return "An HS code has at most 18 digits.";
  return "";
}

/** A product's customs details as they are stored: trimmed, the country as an ISO code ("" = the store default). */
export function normalizeProductCustoms(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  const country = String(c.manufacturerCountry ?? "").trim().toUpperCase();
  return {
    hsCode: String(c.hsCode ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
    description: String(c.description ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    manufacturerCountry: /^[A-Z]{2}$/.test(country) ? country : "",
    // What it's made of, for the DHL undertaking (src/lib/undertaking.js).
    materials: normalizeMaterials(c.materials),
  };
}

/**
 * The customs details one order line goes out with: the product's own where it has them, else the store's defaults
 * (Settings › Shipping › DHL Express). `productCustoms` maps a product id to its stored customs details.
 * hsSource: "product" | "store" | "" (no HS code at all).
 */
export function lineCustoms(item, productCustoms, store = {}) {
  const own = normalizeProductCustoms(productCustoms?.[String(item?.productId ?? "")]);
  const ownHs = hsCodeText(own.hsCode);
  const storeHs = hsCodeText(store.hsCode);
  return {
    hsCode: ownHs || storeHs,
    hsSource: ownHs ? "product" : storeHs ? "store" : "",
    description: own.description,
    manufacturerCountry: own.manufacturerCountry || String(store.manufacturerCountry || "PK").toUpperCase(),
  };
}

/**
 * The HS codes already added to products, for the product editor's picker: one entry per code (by its digits, so
 * "4203.10" and "420310" are the same code), the most used first.
 * rows: products as { name, customs: { hsCode, description } }.
 * Returns [{ code (as most products write it), digits, products (how many), description (the most used customs
 * description, else a product name) }].
 */
export function summarizeHsCodes(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    const code = String(row?.customs?.hsCode ?? "").replace(/\s+/g, " ").trim();
    const digits = hsCodeDigits(code);
    if (!digits || hsCodeError(code)) continue;
    const g = groups.get(digits) || { digits, products: 0, spellings: new Map(), descriptions: new Map(), name: "" };
    g.products += 1;
    g.spellings.set(code, (g.spellings.get(code) || 0) + 1);
    const description = String(row?.customs?.description ?? "").replace(/\s+/g, " ").trim();
    if (description) g.descriptions.set(description, (g.descriptions.get(description) || 0) + 1);
    if (!g.name) g.name = String(row?.name ?? "").trim();
    groups.set(digits, g);
  }
  const mostUsed = (counts) => [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";
  return [...groups.values()]
    .map((g) => ({ code: mostUsed(g.spellings), digits: g.digits, products: g.products, description: mostUsed(g.descriptions) || g.name }))
    .sort((a, b) => b.products - a.products || a.digits.localeCompare(b.digits));
}
