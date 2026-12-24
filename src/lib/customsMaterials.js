// The materials a product can list in Product › Customs, for the DHL undertaking letter (src/lib/undertaking.js).
// Pure and dependency-free, so src/lib/customs.js can use it without importing the undertaking rules.

const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const MAX_MATERIALS = 8;

/**
 * The materials a product can list. `declare`: DHL asks for an undertaking when an item has it. `clause`: the point
 * printed once on the letter when any chosen item has it (editable in Settings › Shipping › DHL Express › Undertaking).
 * Real animal fur is not offered: DHL does not carry it.
 */
export const MATERIALS = [
  { code: "faux_fur", label: "Artificial (faux) fur", declare: true,
    clause: "The fur used in the goods is artificial (synthetic) and is not derived from any animal." },
  { code: "cow_leather", label: "Cow leather", declare: true,
    clause: "The cow leather used in the goods is from domesticated cattle (Bos taurus) and not from any endangered or protected species." },
  { code: "sheep_leather", label: "Sheep / lamb leather", declare: true,
    clause: "The sheep and lamb leather used in the goods is from domesticated sheep (Ovis aries) and not from any endangered or protected species." },
  { code: "goat_leather", label: "Goat leather", declare: true,
    clause: "The goat leather used in the goods is from domesticated goats (Capra hircus) and not from any endangered or protected species." },
  { code: "shearling", label: "Sheepskin / shearling", declare: true,
    clause: "The sheepskin (shearling) used in the goods is from domesticated sheep (Ovis aries) and not from any endangered or protected species." },
  { code: "down", label: "Down / feathers", declare: true,
    clause: "The down and feathers used in the goods are from domesticated ducks or geese, cleaned and treated, and not from wild or protected birds." },
  { code: "wool", label: "Wool", declare: true,
    clause: "The wool used in the goods is from domesticated sheep and not from any endangered or protected species." },
  { code: "textile", label: "Synthetic / textile (nothing to declare)", declare: false, clause: "" },
];
const MATERIAL_BY_CODE = new Map(MATERIALS.map((m) => [m.code, m]));

/** The label of a material code ("" when unknown). */
export function materialLabel(code) {
  return MATERIAL_BY_CODE.get(code)?.label || "";
}

/** A product's materials as they are stored: known codes only, part and details trimmed, empty rows dropped. */
export function normalizeMaterials(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .map((m) => ({
      part: clip(m.part, 40),
      material: MATERIAL_BY_CODE.has(m.material) ? m.material : "",
      details: clip(m.details, 80),
    }))
    .filter((m) => m.material)
    .slice(0, MAX_MATERIALS);
}

/** Whether these materials need an undertaking. */
export function needsUndertaking(materials) {
  return normalizeMaterials(materials).some((m) => MATERIAL_BY_CODE.get(m.material)?.declare);
}

/** One material as the letter states it: "Collar: artificial (faux) fur, 100% polyester". */
export function materialText(m) {
  const label = materialLabel(m.material).replace(/\s*\(nothing to declare\)$/, "");
  const what = [label, m.details].filter(Boolean).join(", ");
  return m.part ? `${m.part}: ${what.charAt(0).toLowerCase()}${what.slice(1)}` : what;
}
