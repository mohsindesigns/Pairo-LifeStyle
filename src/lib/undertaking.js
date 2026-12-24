// The DHL undertaking: a signed letter, on the shipper's letterhead, declaring what an order's goods are made of
// (artificial fur, cow leather…) so DHL accepts them. Pure, so the product editor, the settings screen, the Edit order
// box and the PDF (src/lib/undertakingPdf.js) share one set of rules.
//
// A product lists its materials in Product › Customs (customs.materials). An order line "needs" an undertaking when
// one of its materials is one DHL asks about (MATERIALS[].declare). The letter names each item as the customs invoice
// does (src/lib/dhl/payload.js customsName), prints one point per material found, then the general points.

import { lineCustoms } from "./customs";
import { customsName, unitsToShip } from "./dhl/payload";
import { MATERIALS, normalizeMaterials, needsUndertaking, materialText } from "./customsMaterials";

export { MATERIALS, MAX_MATERIALS, materialLabel, normalizeMaterials, needsUndertaking, materialText } from "./customsMaterials";

const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const MAX_POINTS = 10;
export const MAX_SIGNATORIES = 5;

// ─── Settings ────────────────────────────────────────────────────────────────────────────────────

export const DEFAULT_GENERAL_POINTS = [
  "No part of the goods is made from an endangered or protected species (CITES), exotic skins, ivory, or any other material prohibited or restricted by DHL or the destination country.",
  "The shipment contains no dangerous goods, batteries, liquids or other prohibited items.",
  "We accept full responsibility for this declaration and for any duties, penalties or costs arising if it is found to be incorrect.",
];

export const DEFAULT_UNDERTAKING = {
  enabled: true,
  letterhead: {
    companyName: "Farman Traders",
    address: "5th Floor Z House, Gohar Rabi Center, Tariq Road, Karachi",
    phone: "+92-331-2822628",
    email: "info.farmantraders@gmail.com",
    logoUrl: "", // empty: the Farman Traders logo bundled with the app (src/assets/farman-traders-logo.png)
  },
  addressee: "DHL Express Pakistan, Customs Department",
  intro: "We, {company}, the shipper of the above consignment, hereby undertake and declare that the goods listed below are made of the materials stated, and that:",
  materialClauses: Object.fromEntries(MATERIALS.filter((m) => m.declare).map((m) => [m.code, m.clause])),
  generalPoints: DEFAULT_GENERAL_POINTS,
  signatories: [],
  // Off: the letter leaves room to sign and stamp by hand. On: prints the signatory's signature and the stamp image.
  useSignatureImages: false,
  stampUrl: "",
};

/** An image address the settings may keep: our own upload (/uploads/…) or an https address. "" otherwise. */
export function cleanImageUrl(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && s.length <= 500 ? u.toString() : "";
  } catch {
    return "";
  }
}

/** The undertaking settings with every default filled in (raw: SiteConfig.commerce.dhl.undertaking, maybe empty). */
export function undertakingSettings(raw) {
  const r = isObject(raw) ? raw : {};
  const d = DEFAULT_UNDERTAKING;
  const lh = isObject(r.letterhead) ? r.letterhead : {};
  const textOr = (value, fallback, max) => (typeof value === "string" ? clip(value, max) : fallback);
  const clauses = isObject(r.materialClauses) ? r.materialClauses : {};
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    letterhead: {
      companyName: textOr(lh.companyName, d.letterhead.companyName, 100) || d.letterhead.companyName,
      address: textOr(lh.address, d.letterhead.address, 160),
      phone: textOr(lh.phone, d.letterhead.phone, 40),
      email: textOr(lh.email, d.letterhead.email, 100),
      logoUrl: cleanImageUrl(lh.logoUrl),
    },
    addressee: textOr(r.addressee, d.addressee, 120),
    intro: textOr(r.intro, d.intro, 600) || d.intro,
    materialClauses: Object.fromEntries(
      Object.entries(d.materialClauses).map(([code, text]) => [code, typeof clauses[code] === "string" && clauses[code].trim() ? clip(clauses[code], 400) : text]),
    ),
    generalPoints: Array.isArray(r.generalPoints)
      ? r.generalPoints.map((p) => clip(p, 400)).filter(Boolean).slice(0, MAX_POINTS)
      : d.generalPoints,
    signatories: (Array.isArray(r.signatories) ? r.signatories : [])
      .filter(isObject)
      .map((s) => ({ name: clip(s.name, 80), title: clip(s.title, 80), signatureUrl: cleanImageUrl(s.signatureUrl) }))
      .filter((s) => s.name)
      .slice(0, MAX_SIGNATORIES),
    useSignatureImages: r.useSignatureImages === true,
    stampUrl: cleanImageUrl(r.stampUrl),
  };
}

/**
 * Why these settings can't be saved, as a sentence for the admin; "" when they're fine. Checks what undertakingSettings
 * would otherwise quietly drop or cut, so nobody loses words they typed.
 */
export function undertakingSettingsError(raw) {
  if (!isObject(raw)) return "The undertaking settings were sent in the wrong format.";
  const lh = isObject(raw.letterhead) ? raw.letterhead : {};
  const tooLong = [
    [lh.companyName, 100, "The company name"],
    [lh.address, 160, "The address"],
    [lh.phone, 40, "The phone number"],
    [lh.email, 100, "The email"],
    [raw.addressee, 120, "The addressee"],
    [raw.intro, 600, "The opening paragraph"],
  ].find(([v, max]) => typeof v === "string" && v.trim().length > max);
  if (tooLong) return `${tooLong[2]} can be at most ${tooLong[1]} characters.`;
  if (typeof lh.companyName === "string" && !lh.companyName.trim()) return "Enter the company name the letter comes from.";
  if (typeof lh.email === "string" && lh.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lh.email.trim())) return "Enter a valid email address for the letterhead, or leave it empty.";
  for (const [value, label] of [[lh.logoUrl, "The logo"], [raw.stampUrl, "The stamp image"]]) {
    if (typeof value === "string" && value.trim() && !cleanImageUrl(value)) return `${label} must be an image from the media library.`;
  }
  if (Array.isArray(raw.generalPoints) && raw.generalPoints.filter((p) => String(p ?? "").trim()).length > MAX_POINTS) return `Add at most ${MAX_POINTS} declaration points.`;
  if (Array.isArray(raw.generalPoints) && raw.generalPoints.some((p) => String(p ?? "").trim().length > 400)) return "Each declaration point can be at most 400 characters.";
  if (isObject(raw.materialClauses) && Object.values(raw.materialClauses).some((p) => String(p ?? "").trim().length > 400)) return "Each material point can be at most 400 characters.";
  if (Array.isArray(raw.signatories)) {
    const named = raw.signatories.filter((s) => isObject(s) && String(s.name ?? "").trim());
    if (named.length > MAX_SIGNATORIES) return `Add at most ${MAX_SIGNATORIES} people who sign.`;
    if (raw.signatories.some((s) => isObject(s) && !String(s.name ?? "").trim() && (String(s.title ?? "").trim() || String(s.signatureUrl ?? "").trim()))) return "Each person who signs needs a name.";
    if (named.some((s) => String(s.name).trim().length > 80 || String(s.title ?? "").trim().length > 80)) return "A signatory's name and title can be at most 80 characters each.";
    if (named.some((s) => String(s.signatureUrl ?? "").trim() && !cleanImageUrl(s.signatureUrl))) return "A signature must be an image from the media library.";
  }
  return "";
}

// ─── An order's letter ───────────────────────────────────────────────────────────────────────────

/**
 * The order's lines still being shipped, as the Edit order box lists them. `productCustoms`: product id →
 * Product.customs. Each line: { index (in order.items), name (as on the customs invoice), storeName, quantity, hsCode,
 * materials, needed }.
 */
export function undertakingLines(order, productCustoms, store = {}) {
  return (order?.items || [])
    .map((it, index) => {
      const quantity = unitsToShip(it);
      if (quantity <= 0) return null;
      const own = productCustoms?.[String(it?.productId ?? "")] || {};
      const customs = lineCustoms(it, productCustoms, store);
      const materials = normalizeMaterials(own.materials);
      return {
        index,
        productId: it?.productId ? String(it.productId) : "",
        name: customsName(it, customs, "Apparel"),
        storeName: clip([it.name, it.selectedVariant?.title].filter(Boolean).join(" - ") || "Item", 200),
        quantity,
        hsCode: customs.hsCode,
        materials,
        needed: needsUndertaking(materials),
      };
    })
    .filter(Boolean);
}

/**
 * Which lines go on the letter: `requested` (indexes from the Edit order box, or a "1,3" query string), else every
 * line that needs one. Unknown indexes are ignored. Returns the chosen lines (maybe none).
 */
export function chooseLines(lines, requested) {
  const list = typeof requested === "string" ? requested.split(",") : Array.isArray(requested) ? requested : null;
  if (!list || (typeof requested === "string" && !requested.trim())) return lines.filter((l) => l.needed);
  const wanted = new Set(list.map((v) => Number(String(v).trim())).filter((n) => Number.isInteger(n) && n >= 0));
  return lines.filter((l) => wanted.has(l.index));
}

export const MAX_EDIT_NAME = 200;
export const MAX_EDIT_DECLARED = 300;

/** The material text a line prints when nobody changed it for the order. */
export function defaultDeclared(line) {
  return line.materials.length ? line.materials.map(materialText).join("; ") : "No materials listed on the product.";
}

/**
 * Per-order changes to the letter, as stored on the order: one per line still being shipped, only the fields that
 * differ from the product's wording (an empty or unchanged field is dropped, so it follows the product again).
 * Returns { edits } or { error } (a sentence for the admin).
 */
export function cleanLetterEdits(raw, lines) {
  if (!Array.isArray(raw)) return { error: "The changes were sent in the wrong format." };
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const edits = [];
  for (const e of raw) {
    if (!isObject(e)) return { error: "The changes were sent in the wrong format." };
    const line = byIndex.get(Number(e.index));
    if (!line) return { error: "One of the items is no longer on this order. Reload the page." };
    const name = typeof e.name === "string" ? e.name.replace(/\s+/g, " ").trim() : "";
    const declared = typeof e.declared === "string" ? e.declared.replace(/\s+/g, " ").trim() : "";
    if (name.length > MAX_EDIT_NAME) return { error: `An item name can be at most ${MAX_EDIT_NAME} characters.` };
    if (declared.length > MAX_EDIT_DECLARED) return { error: `The material text can be at most ${MAX_EDIT_DECLARED} characters.` };
    const edit = { index: line.index, productId: line.productId };
    if (name && name !== (line.productName ?? line.name)) edit.name = name;
    if (declared && declared !== defaultDeclared(line)) edit.declared = declared;
    if (edit.name || edit.declared) edits.push(edit);
  }
  return { edits };
}

/** The lines with the order's own wording applied: name / declared replaced, `edited` set where changed. */
export function applyLetterEdits(lines, edits) {
  const byIndex = new Map((Array.isArray(edits) ? edits : []).map((e) => [Number(e?.index), e]));
  return lines.map((l) => {
    const found = byIndex.get(l.index);
    // An edit only applies to the item it was made for, even if the order's items change later.
    const e = found && String(found.productId ?? "") === l.productId ? found : null;
    const name = typeof e?.name === "string" && e.name.trim() ? e.name.trim() : "";
    const declared = typeof e?.declared === "string" && e.declared.trim() ? e.declared.trim() : "";
    return {
      ...l,
      productName: l.name,
      productDeclared: defaultDeclared(l),
      name: name || l.name,
      declared: declared || defaultDeclared(l),
      edited: !!(name || declared),
    };
  });
}

const formatDate = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" });

/**
 * Everything the PDF prints, as data. `lines`: chosen from undertakingLines; `settings`: undertakingSettings();
 * `signatory`: one of settings.signatories, or null for a blank line to sign by hand.
 */
export function undertakingDocument({ order, lines, settings, signatory = null, now = new Date() }) {
  const s = settings;
  const company = s.letterhead.companyName;
  // A test-environment label is not a real parcel, so its waybill never goes on a letter to DHL.
  const live = order?.dhl?.shipmentTrackingNumber && order.dhl.environment !== "test";
  const addr = order?.shippingAddress || {};
  const found = new Set(lines.flatMap((l) => l.materials.map((m) => m.material)));
  const materialPoints = MATERIALS.filter((m) => m.declare && found.has(m.code)).map((m) => s.materialClauses[m.code] || m.clause);
  return {
    letterhead: s.letterhead,
    title: "UNDERTAKING / DECLARATION OF MATERIALS",
    date: formatDate(now),
    reference: `UND-${String(order?.orderNumber || order?._id || "").replace(/^#/, "")}`,
    addressee: s.addressee,
    waybill: live ? String(order.dhl.shipmentTrackingNumber) : "",
    orderNumber: String(order?.orderNumber || ""),
    orderDate: order?.createdAt ? formatDate(order.createdAt) : "",
    shipper: [company, s.letterhead.address].filter(Boolean).join(", "),
    consignee: [addr.fullName, addr.city, addr.country].map((v) => clip(v, 60)).filter(Boolean).join(", "),
    intro: s.intro.replace(/\{company\}/g, company),
    items: lines.map((l) => ({
      name: l.name,
      hsCode: l.hsCode,
      quantity: l.quantity,
      declared: l.declared || defaultDeclared(l),
    })),
    points: [...materialPoints, ...s.generalPoints],
    signatory: signatory ? { name: signatory.name, title: signatory.title } : null,
    onBehalfOf: `For and on behalf of ${company}`,
    printImages: s.useSignatureImages,
  };
}
