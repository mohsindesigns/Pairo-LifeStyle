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
