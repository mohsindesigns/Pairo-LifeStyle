// Every Made to Measure measurement, in the order the form asks for them (src/components/product/MadeToMeasureModal.js).
// Used by the admin order page to list them all, including the ones the shopper left empty.
export const M2M_FIELD_LABELS = [
  { key: "chest", label: "Chest" },
  { key: "neck", label: "Neck" },
  { key: "shoulder", label: "Shoulder" },
  { key: "sleeveLength", label: "Sleeve Length" },
  { key: "bicep", label: "Bicep" },
  { key: "wrist", label: "Wrist" },
  { key: "waist", label: "Waist" },
  { key: "lowerWaist", label: "Lower Waist" },
  { key: "hips", label: "Hips" },
  { key: "jacketLength", label: "Jacket Length" },
  { key: "height", label: "Height" },
  { key: "weight", label: "Weight", weight: true },
];

export const M2M_LATER_NOTE = "[Customer will send measurements later]";

const M2M_KEYS = new Set(M2M_FIELD_LABELS.map((f) => f.key));
// Only files our own artwork upload endpoint stored (/uploads/<name>), never another site's link.
const OWN_UPLOAD = /^\/uploads\/[A-Za-z0-9._-]{1,200}$/;
const ARTWORK_KEYS = ["leftChest", "rightChest", "leftArm", "rightArm", "back", "other"];
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * The Made to Measure data saved on an order line, rebuilt from what the browser sent: known fields only, measurements
 * as short strings, artwork only from our own uploads. `surcharge` is the server's own figure.
 */
export function cleanMadeToMeasure(raw, surcharge) {
  if (!raw || typeof raw !== "object" || !raw.enabled) return null;
  const measurements = {};
  if (raw.measurements && typeof raw.measurements === "object") {
    for (const [k, v] of Object.entries(raw.measurements)) {
      if (!M2M_KEYS.has(k)) continue;
      const s = str(typeof v === "number" ? String(v) : v, 12);
      if (s) measurements[k] = s;
    }
  }
  const out = {
    enabled: true,
    surcharge,
    unit: raw.unit === "cm" ? "cm" : "inches",
    measurements,
    notes: str(raw.notes, 1200),
  };
  if (raw.measurementsLater === true) out.measurementsLater = true;
  if (raw.artwork && typeof raw.artwork === "object") {
    const artwork = {};
    let any = false;
    for (const key of ARTWORK_KEYS) {
      const a = raw.artwork[key];
      const url = a && typeof a.url === "string" ? a.url.trim() : "";
      if (url && OWN_UPLOAD.test(url)) {
        artwork[key] = { url, name: str(a.name, 200) || url.split("/").pop() };
        any = true;
      } else {
        artwork[key] = null;
      }
    }
    if (any) out.artwork = artwork;
  }
  return out;
}
