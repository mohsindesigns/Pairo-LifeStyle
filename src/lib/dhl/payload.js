// DHL Express (MyDHL API) request builders and response readers. Pure: no database, no network, no secrets, so the
// shapes are unit-tested (src/__tests__/dhl-payload.test.js). The server side that sends them is src/lib/dhl/client.js.
// API reference: https://developer.dhl.com/api-reference/dhl-express-mydhl-api

import { lineCustoms } from "@/lib/customs";

export const DHL_BASE_URLS = {
  test: "https://express.api.dhl.com/mydhlapi/test",
  production: "https://express.api.dhl.com/mydhlapi",
};

// Global product codes a merchant account commonly has. "Test connection" lists the ones the account really offers.
export const DHL_PRODUCTS = [
  { code: "P", label: "EXPRESS WORLDWIDE (parcels)" },
  { code: "U", label: "EXPRESS WORLDWIDE (within the EU)" },
  { code: "Y", label: "EXPRESS 12:00" },
  { code: "E", label: "EXPRESS 9:00" },
  { code: "H", label: "ECONOMY SELECT" },
  { code: "N", label: "DOMESTIC EXPRESS" },
];

export const DHL_INCOTERMS = [
  { code: "DAP", label: "DAP: the customer pays any import duties and taxes" },
  { code: "DDP", label: "DDP: you pay the import duties and taxes" },
];

export const DHL_TRACKING_URL = "https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id=";

// Local time offset of the shipper's country (minutes east of UTC), for the planned shipping time DHL expects.
const SHIPPER_UTC_OFFSETS = { PK: 300, AE: 240, SA: 180, IN: 330, BD: 360, GB: 0, US: -300, CA: -300, AU: 600, TR: 180, CN: 480 };

const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const round = (n, places) => Math.round(Number(n) * 10 ** places) / 10 ** places;
const pad = (n) => String(n).padStart(2, "0");

/** A street address as DHL's address lines: at most 3 lines of 45 characters, broken between words. */
export function splitAddressLines(text, max = 45, maxLines = 3) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let line = "";
  for (let word of words) {
    while (word.length > max) {
      // A single word longer than a line (rare: a long building name or URL-like text) is cut.
      if (line) { lines.push(line); line = ""; }
      lines.push(word.slice(0, max));
      word = word.slice(max);
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= max) line += ` ${word}`;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    // Never drop text silently: whatever doesn't fit joins the last line, cut at the limit.
    const kept = lines.slice(0, maxLines - 1);
    kept.push(lines.slice(maxLines - 1).join(" ").slice(0, max));
    return kept;
  }
  return lines;
}

/** A phone number as DHL accepts it: digits, spaces, + ( ) - only. */
export function cleanPhone(phone) {
  return String(phone || "").replace(/[^\d+()\- ]/g, "").replace(/\s+/g, " ").trim().slice(0, 70);
}

export function isDomestic(shipperCountryCode, receiverCountryCode) {
  return !!shipperCountryCode && String(shipperCountryCode).toUpperCase() === String(receiverCountryCode || "").toUpperCase();
}

/**
 * The planned shipping date and time in the format DHL wants ("2026-12-10T10:00:00 GMT+05:00"), in the shipper's
 * local time. A date in the past or today means "now + 15 minutes" (DHL refuses a time already gone).
 */
export function plannedShippingTimestamp(dateIso, shipperCountryCode = "PK", now = new Date()) {
  const offset = SHIPPER_UTC_OFFSETS[String(shipperCountryCode || "").toUpperCase()] ?? 0;
  const sign = offset < 0 ? "-" : "+";
  const gmt = `GMT${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const local = new Date(now.getTime() + offset * 60000 + 15 * 60000); // shipper's wall clock, read with getUTC*
  const todayIso = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || "")) || dateIso <= todayIso) {
    return `${todayIso}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:00 ${gmt}`;
  }
  return `${dateIso}T10:00:00 ${gmt}`;
}

/** Parcels as DHL wants them: weight in kg (3 decimals), whole centimetres. Throws a readable error for bad sizes. */
export function normalizePackages(packages) {
  const list = Array.isArray(packages) ? packages : [];
  if (list.length === 0) throw new Error("Add at least one parcel.");
  if (list.length > 99) throw new Error("A DHL shipment can have at most 99 parcels.");
  return list.map((p, i) => {
    const weight = round(p?.weight, 3);
    const dims = ["length", "width", "height"].map((k) => Math.ceil(Number(p?.[k])));
    if (!(weight > 0) || weight > 1000) throw new Error(`Parcel ${i + 1}: enter a weight between 0.001 and 1000 kg.`);
    if (dims.some((d) => !(d >= 1) || d > 1000)) throw new Error(`Parcel ${i + 1}: enter length, width and height between 1 and 1000 cm.`);
    return { weight, length: dims[0], width: dims[1], height: dims[2] };
  });
}

/** The units of an order line still being shipped: its quantity minus the units refunded. */
export const unitsToShip = (it) => Math.max(0, (Number(it?.quantity) || 0) - (Number(it?.refundedQuantity) || 0));

/**
 * What the customer paid for the goods still to ship: each line's price × the units not refunded, minus their share of
 * the order's discounts (sale or coupon, and referral). Same split as a refund's (src/lib/refunds/calc.js). No shipping
 * or tax. This is the declared customs value unless staff enter another.
 */
export function goodsValueToShip(order) {
  const items = order?.items || [];
  const fin = order?.financials || {};
  const price = (it) => Math.max(0, Number(it?.priceAtPurchase) || 0);
  const goods = items.reduce((s, it) => s + price(it) * unitsToShip(it), 0);
  const subtotal = Number(fin.subtotal) > 0
    ? Number(fin.subtotal)
    : items.reduce((s, it) => s + price(it) * (Number(it?.quantity) || 0), 0);
  const discounts = Math.max(0, Number(fin.discountTotal) || 0) + Math.max(0, Number(fin.affiliateDiscountAmount) || 0);
  const share = subtotal > 0 ? goods / subtotal : 0;
  return Math.max(0, round(goods - discounts * share, 2));
}

/** An order line as the customs invoice names it: the product's customs description, else its name and variant. */
export function customsName(it, customs, fallbackDescription) {
  return clip(customs.description || [it.name, it.selectedVariant?.title].filter(Boolean).join(" - ") || fallbackDescription || "Apparel", 512);
}

/**
 * Which HS code, description and country each order line still being shipped goes out with, for the Edit order
 * screen to show before the label is created. store: { hsCode, manufacturerCountry } from the DHL settings.
 */
export function customsPreview(order, store, productCustoms) {
  return (order?.items || [])
    .filter((it) => unitsToShip(it) > 0)
    .map((it) => {
      const c = lineCustoms(it, productCustoms, store);
      return {
        productId: it.productId ? String(it.productId) : "",
        name: clip([it.name, it.selectedVariant?.title].filter(Boolean).join(" - ") || "Item", 512),
        quantity: unitsToShip(it),
        description: c.description,
        hsCode: c.hsCode,
        hsSource: c.hsSource,
        manufacturerCountry: c.manufacturerCountry,
      };
    });
}

/**
 * The customs lines for an order: one per order line still being shipped (quantity minus refunded). The unit prices
 * are scaled so the lines add up to exactly `declaredValue`, else to what was paid after discounts (goodsValueToShip)
 * (DHL checks that the declared value and the lines agree). Gross weight is shared out by quantity.
 * Each line carries its product's HS code, customs description and country of manufacture (`productCustoms`: product
 * id → Product.customs), falling back to the store's `hsCode` / `manufacturerCountry` where the product has none.
 */
export function buildCustomsLines(order, { totalWeight, declaredValue, hsCode, manufacturerCountry, fallbackDescription, productCustoms }) {
  const store = { hsCode, manufacturerCountry };
  const lines = (order?.items || [])
    .map((it) => {
      const customs = lineCustoms(it, productCustoms, store);
      return {
        name: customsName(it, customs, fallbackDescription),
        quantity: unitsToShip(it),
        unitPrice: Math.max(0, Number(it.priceAtPurchase) || 0),
        hsCode: customs.hsCode,
        manufacturerCountry: customs.manufacturerCountry,
      };
    })
    .filter((l) => l.quantity > 0);
  if (lines.length === 0) throw new Error("This order has nothing left to ship.");

  const goodsValue = round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), 2);
  const target = declaredValue != null && declaredValue !== "" ? round(declaredValue, 2) : goodsValueToShip(order);
  if (!(target > 0)) throw new Error("Enter the declared customs value: the items on this order add up to 0.");
  if (goodsValue > 0 && target !== goodsValue) {
    const factor = target / goodsValue;
    lines.forEach((l) => { l.unitPrice = round(l.unitPrice * factor, 2); });
  } else if (goodsValue === 0) {
    const units = lines.reduce((s, l) => s + l.quantity, 0);
    lines.forEach((l) => { l.unitPrice = round(target / units, 2); });
  }
  // Rounding: put the last few cents on the last line so the sum is exactly the declared value.
  const sum = round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), 2);
  const last = lines[lines.length - 1];
  if (sum !== target) last.unitPrice = round(last.unitPrice + (target - sum) / last.quantity, 2);
  // Equal 2-decimal unit prices can't always reach the exact total (100.01 over 3 units): then one unit of the last
  // line becomes its own line carrying the remaining cents, so the declared value is exactly what was entered.
  const lineSum = () => round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), 2);
  if (lineSum() !== target && last.quantity > 1) {
    last.quantity -= 1;
    lines.push({ ...last, quantity: 1, unitPrice: round(target - lineSum(), 2) });
  }
  const finalValue = lineSum();

  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const lineItems = lines.map((l, i) => {
    const gross = Math.max(0.001, round((totalWeight * l.quantity) / units, 3));
    return {
      number: i + 1,
      description: l.name,
      price: l.unitPrice,
      quantity: { value: l.quantity, unitOfMeasurement: "PCS" },
      ...(l.hsCode ? { commodityCodes: [{ typeCode: "outbound", value: l.hsCode.slice(0, 18) }] } : {}),
      exportReasonType: "permanent",
      manufacturerCountry: l.manufacturerCountry,
      weight: { netValue: Math.max(0.001, round(gross * 0.9, 3)), grossValue: gross },
    };
  });
  return { lineItems, declaredValue: finalValue };
}

function postalAddress({ addressLines, cityName, postalCode, countryCode, provinceName, countyName }) {
  const [addressLine1, addressLine2, addressLine3] = addressLines;
  return {
    // DHL requires the key even where there are no postcodes (UAE, Qatar, Hong Kong…): send "" there.
    postalCode: clip(postalCode, 12),
    cityName: clip(cityName, 45),
    countryCode: String(countryCode || "").toUpperCase(),
    ...(provinceName ? { provinceName: clip(provinceName, 35) } : {}),
    ...(countyName ? { countyName: clip(countyName, 45) } : {}),
    addressLine1: addressLine1 || "",
    ...(addressLine2 ? { addressLine2 } : {}),
    ...(addressLine3 ? { addressLine3 } : {}),
  };
}

/**
 * DHL requires a phone number for the shipper, and prints it on the label and the customs invoice the customer gets.
 * When the settings leave it empty (to keep the owner's own number away from customers), DHL gets this instead, next to
 * the shipping-from email it contacts the store on.
 */
export const NO_SHIPPER_PHONE = "0000000000";

/** A tax registration number as DHL takes it: capitals and digits, no spaces (" gb 123 456 789 " → "GB123456789"). */
export function cleanTaxNumber(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 35);
}

/** The kinds of tax number DHL takes (MyDHL API registrationNumbers typeCode), as offered on the DHL settings screen. */
export const DHL_REGISTRATION_TYPES = [
  { code: "VAT", label: "VAT / sales tax number (NTN, STRN)" },
  { code: "EOR", label: "EORI number (EU / UK customs)" },
  { code: "SDT", label: "IOSS / OSS / VOEC number" },
  { code: "GST", label: "GST number" },
  { code: "EIN", label: "EIN (US employer ID)" },
  { code: "FED", label: "Federal tax ID" },
  { code: "STA", label: "State tax ID" },
  { code: "TAN", label: "TAN (tax deduction number)" },
  { code: "DUN", label: "DUNS number" },
  { code: "NID", label: "National ID" },
];
const REGISTRATION_TYPE_CODES = new Set(DHL_REGISTRATION_TYPES.map((t) => t.code));
export const MAX_REGISTRATION_NUMBERS = 10;

/** Why a tax number can't be saved, as a sentence; "" when it's fine (empty is fine). */
export function taxNumberError(value, label = "The tax number") {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/[^A-Za-z0-9\s.\-/]/.test(raw)) return `${label} has only letters and digits (spaces, dots and dashes are fine).`;
  const clean = cleanTaxNumber(raw);
  if (clean.length < 4) return `${label} is too short.`;
  if (String(raw).replace(/[\s.\-/]/g, "").length > 35) return `${label} is at most 35 characters.`;
  return "";
}

// Countries whose VAT / EORI numbers start with their own code (the EU, the UK, Switzerland, Norway).
const PREFIXED_COUNTRIES = new Set("AT BE BG CY CZ DE DK EE EL ES FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK XI CH NO".split(" "));

/**
 * The country that issued a tax number, when the screen leaves it to us: the number's own country prefix when it has
 * one (EU and UK numbers: "DE123456789", "GB123456789000"), else the ship-from country.
 */
export function taxNumberIssuer(number, home = "PK") {
  const prefix = cleanTaxNumber(number).slice(0, 2);
  if (!PREFIXED_COUNTRIES.has(prefix)) return String(home || "PK").toUpperCase();
  return prefix === "EL" ? "GR" : prefix === "XI" ? "GB" : prefix; // Greece writes EL, Northern Ireland XI
}

/**
 * The shipper's tax numbers (Settings › Shipping › DHL Express) as DHL registration numbers: each with its type,
 * the number without spaces, and its issuing country. Rows without a number or with an unknown type are left out.
 */
export function shipperRegistrationNumbers(shipper = {}) {
  const home = String(shipper.countryCode || "PK").toUpperCase();
  return (Array.isArray(shipper.registrationNumbers) ? shipper.registrationNumbers : [])
    .map((r) => ({ typeCode: String(r?.typeCode || "").toUpperCase(), number: cleanTaxNumber(r?.number), issuer: String(r?.issuerCountryCode || "").toUpperCase() }))
    .filter((r) => r.number && REGISTRATION_TYPE_CODES.has(r.typeCode))
    .slice(0, MAX_REGISTRATION_NUMBERS)
    .map((r) => ({ typeCode: r.typeCode, number: r.number, issuerCountryCode: /^[A-Z]{2}$/.test(r.issuer) ? r.issuer : taxNumberIssuer(r.number, home) }));
}

/** The shipper (the store) as DHL's customer details, from Settings › Shipping › DHL Express. */
export function shipperDetails(shipper = {}) {
  return {
    postalAddress: postalAddress({
      addressLines: splitAddressLines([shipper.addressLine1, shipper.addressLine2].filter(Boolean).join(" ")),
      cityName: shipper.cityName,
      postalCode: shipper.postalCode,
      countryCode: shipper.countryCode || "PK",
    }),
    contactInformation: {
      // Optional for DHL, but an empty string is refused: leave the key out when the settings have no email.
      ...(clip(shipper.email, 70) ? { email: clip(shipper.email, 70) } : {}),
      phone: cleanPhone(shipper.phone) || NO_SHIPPER_PHONE,
      companyName: clip(shipper.companyName || shipper.fullName, 100),
      fullName: clip(shipper.fullName || shipper.companyName, 255),
    },
    // VAT, EORI...: only when there are some (DHL refuses an empty entry).
    ...(shipperRegistrationNumbers(shipper).length ? { registrationNumbers: shipperRegistrationNumbers(shipper) } : {}),
  };
}

/** The customer, from the order's shipping address. `countryCode` is the ISO code resolved from the country name. */
export function receiverDetails(order, countryCode) {
  const a = order?.shippingAddress || {};
  const name = clip(a.fullName, 255) || "Customer";
  return {
    postalAddress: postalAddress({
      addressLines: splitAddressLines(a.street),
      cityName: a.city,
      postalCode: a.zip,
      countryCode,
      provinceName: a.state,
      countyName: a.county,
    }),
    contactInformation: {
      ...(order?.customer?.email ? { email: clip(order.customer.email, 70) } : {}),
      phone: cleanPhone(a.phone),
      companyName: clip(name, 100),
      fullName: name,
    },
    typeCode: "private",
  };
}

/** What stops a shipment being created for this order with these settings, as sentences for the admin. */
export function shipmentProblems(settings, order, receiverCountryCode) {
  const problems = [];
  const s = settings?.shipper || {};
  if (!settings?.username || !settings?.password) problems.push("Add the DHL API username and password in Settings › Shipping › DHL Express.");
  if (!settings?.accountNumber) problems.push("Add your DHL account number in Settings › Shipping › DHL Express.");
  const missingShipper = [["companyName", "company name"], ["addressLine1", "address"], ["cityName", "city"], ["countryCode", "country"]]
    .filter(([k]) => !String(s[k] || "").trim()).map(([, label]) => label);
  // DHL contacts the store by email; the phone is optional (see NO_SHIPPER_PHONE). One of the two is needed.
  if (!String(s.email || "").trim() && !cleanPhone(s.phone)) missingShipper.splice(1, 0, "email");
  if (missingShipper.length) problems.push(`Fill in your shipping-from details (${missingShipper.join(", ")}) in Settings › Shipping › DHL Express.`);
  const a = order?.shippingAddress || {};
  if (!String(a.street || "").trim() || !String(a.city || "").trim()) problems.push("The order's shipping address has no street or city.");
  if (!receiverCountryCode) problems.push(`The order's country "${a.country || ""}" isn't a country DHL recognises. Edit the shipping address first.`);
  if (!cleanPhone(a.phone)) problems.push("The order has no phone number: DHL needs one for the customer.");
  return problems;
}

/**
 * The POST /shipments body for an order.
 * opts: { settings, order, receiverCountryCode, packages, plannedDate ("YYYY-MM-DD"), declaredValue (optional),
 *         currency, productCode (optional; else the domestic / international default), productCustoms (product id →
 *         Product.customs, for each line's HS code), now (tests) }
 */
export function buildShipmentRequest({ settings, order, receiverCountryCode, packages, plannedDate, declaredValue, currency = "USD", productCode, productCustoms, now = new Date() }) {
  const shipperCountry = String(settings?.shipper?.countryCode || "PK").toUpperCase();
  const domestic = isDomestic(shipperCountry, receiverCountryCode);
  const parcels = normalizePackages(packages);
  const totalWeight = round(parcels.reduce((s, p) => s + p.weight, 0), 3);
  const reference = clip(order?.orderNumber || String(order?._id || ""), 35);
  const description = clip(settings?.contentsDescription || "Apparel", 70);
  const code = clip(productCode || (domestic ? settings?.productCodeDomestic || "N" : settings?.productCodeInternational || "P"), 1).toUpperCase();

  const content = {
    packages: parcels.map((p) => ({
      weight: p.weight,
      dimensions: { length: p.length, width: p.width, height: p.height },
      ...(reference ? { customerReferences: [{ value: reference, typeCode: "CU" }] } : {}),
    })),
    isCustomsDeclarable: !domestic,
    description,
    incoterm: String(settings?.incoterm || "DAP").toUpperCase(),
    unitOfMeasurement: "metric",
  };

  const imageOptions = [{ typeCode: "label" }];
  if (!domestic) {
    const customs = buildCustomsLines(order, {
      totalWeight,
      declaredValue,
      hsCode: settings?.hsCode,
      manufacturerCountry: settings?.manufacturerCountry,
      fallbackDescription: description,
      productCustoms,
    });
    content.declaredValue = customs.declaredValue;
    content.declaredValueCurrency = String(currency || "USD").toUpperCase();
    const invoiceDate = plannedShippingTimestamp(plannedDate, shipperCountry, now).slice(0, 10);
    content.exportDeclaration = {
      lineItems: customs.lineItems,
      invoice: { number: reference || "INVOICE", date: invoiceDate },
      exportReason: "sale",
    };
    // The landscape layout: the same invoice as DHL's default, with room for a dotted HS code on one line. DHL prints
    // "OB:" (outbound, the export code) before the code itself.
    imageOptions.push({ typeCode: "invoice", isRequested: true, invoiceType: "commercial", templateName: "COMMERCIAL_INVOICE_L_10" });
  }

  return {
    plannedShippingDateAndTime: plannedShippingTimestamp(plannedDate, shipperCountry, now),
    pickup: { isRequested: false },
    productCode: code,
    accounts: [{ typeCode: "shipper", number: String(settings?.accountNumber || "").trim() }],
    outputImageProperties: { encodingFormat: "pdf", imageOptions },
    ...(reference ? { customerReferences: [{ value: reference, typeCode: "CU" }] } : {}),
    customerDetails: {
      shipperDetails: shipperDetails(settings?.shipper),
      receiverDetails: receiverDetails(order, receiverCountryCode),
    },
    content,
    estimatedDeliveryDate: { isRequested: true, typeCode: "QDDC" },
  };
}

/**
 * The POST /rates body: prices and delivery dates for parcels from the shipper to an address.
 * receiver: { countryCode, cityName, postalCode }.
 */
export function buildRateRequest({ settings, receiver, packages, plannedDate, now = new Date() }) {
  const shipper = settings?.shipper || {};
  const shipperCountry = String(shipper.countryCode || "PK").toUpperCase();
  const parcels = normalizePackages(packages);
  const place = ({ countryCode, cityName, postalCode }) => ({
    postalCode: clip(postalCode, 12), // required by DHL, "" where the country has no postcodes
    cityName: clip(cityName, 45),
    countryCode: String(countryCode || "").toUpperCase(),
  });
  return {
    customerDetails: {
      shipperDetails: place({ countryCode: shipperCountry, cityName: shipper.cityName, postalCode: shipper.postalCode }),
      receiverDetails: place(receiver || {}),
    },
    accounts: [{ typeCode: "shipper", number: String(settings?.accountNumber || "").trim() }],
    plannedShippingDateAndTime: plannedShippingTimestamp(plannedDate, shipperCountry, now),
    // After today's pickup cut-off (or on a day DHL doesn't collect) DHL answers 996 "product not available for the
    // requested pickup date"; with this it quotes the next day it does collect instead.
    nextBusinessDay: true,
    unitOfMeasurement: "metric",
    isCustomsDeclarable: !isDomestic(shipperCountry, receiver?.countryCode),
    packages: parcels.map((p) => ({ weight: p.weight, dimensions: { length: p.length, width: p.width, height: p.height } })),
  };
}

/**
 * The next `count` collection days after the date of a planned timestamp ("2026-12-09T20:28:00 GMT+05:00"), each at
 * 10:00 in the same time zone. Sundays are skipped (DHL doesn't collect then); other closed days come back as a 996
 * error and are skipped by trying the next one.
 */
export function laterPickupTimes(timestamp, count = 3) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2})? (GMT[+-]\d{2}:\d{2})$/.exec(String(timestamp || ""));
  if (!m) return [];
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const out = [];
  while (out.length < count) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() === 0) continue;
    out.push(`${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T10:00:00 ${m[4]}`);
  }
  return out;
}

/** A copy of a shipment or rate request planned for another time; a commercial invoice is dated the same day. */
export function withPlannedTime(request, timestamp) {
  const next = { ...request, plannedShippingDateAndTime: timestamp };
  const invoice = request?.content?.exportDeclaration?.invoice;
  if (invoice) {
    next.content = {
      ...request.content,
      exportDeclaration: { ...request.content.exportDeclaration, invoice: { ...invoice, date: String(timestamp).slice(0, 10) } },
    };
  }
  return next;
}

/** True for DHL's 996 "The requested product(s) not available for the requested pickup date" (nothing was created). */
export function isPickupDateUnavailable(body) {
  const texts = [body?.detail, body?.title, body?.message, ...(Array.isArray(body?.additionalDetails) ? body.additionalDetails : [])];
  return texts.some((t) => typeof t === "string" && (/(^|\D)996\s*:/.test(t) || /not available for the requested pickup date/i.test(t)));
}

/** A DHL error response as one sentence for the admin. */
export function dhlErrorMessage(status, body) {
  if (status === 401) return "DHL refused the API username or password for this environment (test credentials only work in Test mode).";
  if (status === 429) return "DHL is limiting requests right now. Try again in a minute.";
  const extra = Array.isArray(body?.additionalDetails) ? body.additionalDetails.filter(Boolean).join("; ") : "";
  let detail = body?.detail || body?.message || body?.title || (typeof body === "string" ? body : "");
  // "Multiple problems found, see Additional Details": the details follow, so the pointer to them is noise.
  if (extra && /see additional details/i.test(detail)) detail = "";
  const reasons = Array.isArray(body?.reasons) ? body.reasons.map((r) => r?.msg).filter(Boolean).join("; ") : "";
  const text = [detail, extra, reasons].filter(Boolean).join(": ");
  return text ? `DHL: ${text}` : `DHL answered with an error (HTTP ${status}).`;
}

/** The useful parts of a POST /shipments response. Documents keep their base64 content for storing. */
export function readShipmentResponse(resp) {
  const number = resp?.shipmentTrackingNumber ? String(resp.shipmentTrackingNumber) : "";
  return {
    shipmentTrackingNumber: number,
    trackingUrl: number ? `${DHL_TRACKING_URL}${encodeURIComponent(number)}` : "",
    packages: (resp?.packages || []).map((p) => ({ trackingNumber: p?.trackingNumber ? String(p.trackingNumber) : "" })),
    documents: (resp?.documents || [])
      .filter((d) => d?.content)
      .map((d) => ({ typeCode: String(d.typeCode || "label"), format: String(d.imageFormat || "PDF").toUpperCase(), content: d.content })),
    estimatedDelivery: resp?.estimatedDeliveryDate?.estimatedDeliveryDate || null,
    // Set when the shipment also booked the courier (pickup.isRequested).
    dispatchConfirmationNumber: resp?.dispatchConfirmationNumber ? String(resp.dispatchConfirmationNumber) : "",
  };
}

/** The products, prices and delivery dates of a /rates response, cheapest first. */
export function readRatesResponse(resp) {
  return (resp?.products || [])
    .map((p) => {
      const prices = Array.isArray(p?.totalPrice) ? p.totalPrice : [];
      const billed = prices.find((x) => x?.currencyType === "BILLC" && x?.price > 0) || prices.find((x) => x?.price > 0) || {};
      return {
        productCode: p?.productCode || "",
        productName: p?.productName || p?.productCode || "",
        price: typeof billed.price === "number" ? billed.price : null,
        currency: billed.priceCurrency || "",
        estimatedDelivery: p?.deliveryCapabilities?.estimatedDeliveryDateAndTime || null,
        transitDays: p?.deliveryCapabilities?.totalTransitDays ?? null,
      };
    })
    .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
}

/** A tracking response as { status, delivered, events (newest first) }. */
export function readTrackingResponse(resp) {
  const shipment = resp?.shipments?.[0] || {};
  const events = (shipment.events || [])
    .map((e) => ({
      at: e?.date ? `${e.date}${e.time ? ` ${e.time}` : ""}` : "",
      timestamp: e?.date ? Date.parse(`${e.date}T${e.time || "00:00:00"}${e.GMTOffset ? e.GMTOffset : "Z"}`) || 0 : 0,
      code: e?.typeCode || "",
      description: e?.description || "",
      location: (e?.serviceArea || []).map((a) => a?.description).filter(Boolean).join(", "),
      signedBy: e?.signedBy || "",
    }))
    .sort((a, b) => b.timestamp - a.timestamp);
  const delivered = events.some((e) => e.code === "OK");
  return {
    trackingNumber: shipment.shipmentTrackingNumber ? String(shipment.shipmentTrackingNumber) : "",
    // Not shipment.status: that is the outcome of the lookup ("Success"), not where the parcel is.
    status: delivered ? "Delivered" : events[0]?.description || "",
    delivered,
    estimatedDelivery: shipment.estimatedDeliveryDate || shipment.estimatedTimeOfDelivery || null,
    events,
  };
}
