// A product's customs details (Product › Customs): its HS code, the description customs reads and where it was made.
// Pure, so the product editor, the products API and the DHL label (src/lib/dhl/payload.js) share one set of rules.

/** The digits of an HS code as carriers want them ("4203.10.00" → "42031000"). */
export function hsCodeDigits(value) {
  return String(value ?? "").replace(/\D/g, "");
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
  };
}

/**
 * The customs details one order line goes out with: the product's own where it has them, else the store's defaults
 * (Settings › Shipping › DHL Express). `productCustoms` maps a product id to its stored customs details.
 * hsSource: "product" | "store" | "" (no HS code at all).
 */
export function lineCustoms(item, productCustoms, store = {}) {
  const own = normalizeProductCustoms(productCustoms?.[String(item?.productId ?? "")]);
  const ownHs = hsCodeDigits(own.hsCode);
  const storeHs = hsCodeDigits(store.hsCode);
  return {
    hsCode: ownHs || storeHs,
    hsSource: ownHs ? "product" : storeHs ? "store" : "",
    description: own.description,
    manufacturerCountry: own.manufacturerCountry || String(store.manufacturerCountry || "PK").toUpperCase(),
  };
}
