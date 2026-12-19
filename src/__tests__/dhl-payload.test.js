import { describe, it, expect } from "vitest";
import {
  splitAddressLines,
  cleanPhone,
  plannedShippingTimestamp,
  normalizePackages,
  buildCustomsLines,
  goodsValueToShip,
  customsPreview,
  buildShipmentRequest,
  buildRateRequest,
  shipmentProblems,
  NO_SHIPPER_PHONE,
  shipperRegistrationNumbers,
  taxNumberError,
  taxNumberIssuer,
  dhlErrorMessage,
  readShipmentResponse,
  readRatesResponse,
  readTrackingResponse,
  laterPickupTimes,
  withPlannedTime,
  isPickupDateUnavailable,
} from "@/lib/dhl/payload";

// Shapes checked against the DHL sandbox (MyDHL API): bodies built here reached DHL's account check.

const settings = {
  username: "user",
  password: "pass",
  accountNumber: "123456789",
  productCodeInternational: "P",
  productCodeDomestic: "N",
  incoterm: "DAP",
  contentsDescription: "Leather jackets",
  hsCode: "4203.10",
  manufacturerCountry: "PK",
  shipper: { companyName: "Pairo Lifestyle", fullName: "Ahsan", phone: "+92 300 1234567", email: "", addressLine1: "Shop 12, Tariq Road", addressLine2: "PECHS", cityName: "Karachi", postalCode: "75400", countryCode: "PK" },
};
const order = (addr = {}, items) => ({
  orderNumber: "PA-1001",
  customer: { email: "buyer@example.com" },
  shippingAddress: { fullName: "Test Buyer", phone: "+44 7700 900000", street: "10 Downing Street", city: "London", zip: "SW1A 2AA", country: "United Kingdom", ...addr },
  items: items || [{ name: "Jacket", selectedVariant: { title: "M" }, priceAtPurchase: 249.99, quantity: 1 }],
});
const parcel = { weight: 2.2, length: 40, width: 30, height: 10 };
const NOW = new Date("2026-12-09T08:00:00Z"); // 13:00 in Karachi

describe("address helpers", () => {
  it("splits a long street into at most three 45-character lines between words", () => {
    const lines = splitAddressLines("Apartment 4B, The Very Long Building Name Residences, 1600 Pennsylvania Avenue Northwest, Near The Park Entrance");
    expect(lines.length).toBeLessThanOrEqual(3);
    lines.forEach((l) => expect(l.length).toBeLessThanOrEqual(45));
    expect(lines.join(" ")).toContain("1600 Pennsylvania");
  });

  it("keeps only the characters DHL accepts in a phone number", () => {
    expect(cleanPhone("+92 (300) 123-4567 ext.")).toBe("+92 (300) 123-4567");
  });
});

describe("planned shipping time", () => {
  it("uses the shipper's local time zone and never a time already gone", () => {
    expect(plannedShippingTimestamp("2026-12-08", "PK", NOW)).toBe("2026-12-09T13:15:00 GMT+05:00");
    expect(plannedShippingTimestamp("2026-12-12", "PK", NOW)).toBe("2026-12-12T10:00:00 GMT+05:00");
  });
});

describe("parcels", () => {
  it("rounds sizes up to whole centimetres and refuses impossible parcels", () => {
    expect(normalizePackages([{ weight: 1.23456, length: 10.2, width: 5, height: 1 }])).toEqual([{ weight: 1.235, length: 11, width: 5, height: 1 }]);
    expect(() => normalizePackages([])).toThrow(/at least one parcel/);
    expect(() => normalizePackages([{ weight: 0, length: 1, width: 1, height: 1 }])).toThrow(/Parcel 1/);
  });
});

describe("customs lines", () => {
  it("declares exactly the value entered, even when equal unit prices can't reach it", () => {
    const { lineItems, declaredValue } = buildCustomsLines(order({}, [{ name: "Jacket", priceAtPurchase: 33.33, quantity: 3 }]), { totalWeight: 2, declaredValue: 100.01 });
    expect(declaredValue).toBe(100.01);
    const sum = lineItems.reduce((s, l) => s + l.price * l.quantity.value, 0);
    expect(Math.round(sum * 100) / 100).toBe(100.01);
    expect(lineItems.reduce((s, l) => s + l.quantity.value, 0)).toBe(3);
  });

  it("declares what was paid after the discounts, not the full prices", () => {
    const sale = ({ ...order({}, [{ name: "Jacket", priceAtPurchase: 349.99, quantity: 1 }]), financials: { subtotal: 349.99, discountTotal: 105, total: 244.99 } });
    expect(goodsValueToShip(sale)).toBe(244.99);
    const { lineItems, declaredValue } = buildCustomsLines(sale, { totalWeight: 2 });
    expect(declaredValue).toBe(244.99);
    expect(lineItems[0].price).toBe(244.99);
    expect(buildCustomsLines(sale, { totalWeight: 2, declaredValue: 200 }).declaredValue).toBe(200); // staff's own amount wins

    // Referral discounts count too, shipping doesn't, and a refunded unit takes its share of the discount with it.
    const part = { ...order({}, [{ name: "Jacket", priceAtPurchase: 100, quantity: 2, refundedQuantity: 1 }]), financials: { subtotal: 200, discountTotal: 30, affiliateDiscountAmount: 10, shippingCost: 25, total: 185 } };
    expect(goodsValueToShip(part)).toBe(80);
    expect(goodsValueToShip({ ...order({}, [{ name: "Jacket", priceAtPurchase: 50, quantity: 2 }]), financials: {} })).toBe(100);
  });

  it("leaves out refunded units and lines with nothing left to ship", () => {
    const { lineItems } = buildCustomsLines(order({}, [
      { name: "Jacket", priceAtPurchase: 100, quantity: 2, refundedQuantity: 1 },
      { name: "Gloves", priceAtPurchase: 20, quantity: 1, refundedQuantity: 1 },
    ]), { totalWeight: 2 });
    expect(lineItems).toHaveLength(1);
    expect(lineItems[0].quantity.value).toBe(1);
  });

  // Two products: a textile jacket with its own customs details, and gloves with none (store defaults).
  const mixed = () => order({}, [
    { productId: "p-textile", name: "Nylon Bomber", selectedVariant: { title: "L" }, priceAtPurchase: 120, quantity: 1 },
    { productId: "p-gloves", name: "Leather Gloves", priceAtPurchase: 40, quantity: 2 },
  ]);
  const productCustoms = {
    "p-textile": { hsCode: "6201.40", description: "Men's textile jacket", manufacturerCountry: "CN" },
    "p-gloves": { hsCode: "", description: "", manufacturerCountry: "" },
  };

  it("gives each line its product's HS code, description and country, and the store's where the product has none", () => {
    const { lineItems } = buildCustomsLines(mixed(), { totalWeight: 2, hsCode: "4203.10", manufacturerCountry: "PK", productCustoms });
    expect(lineItems[0]).toMatchObject({ description: "Men's textile jacket", commodityCodes: [{ typeCode: "outbound", value: "6201.40" }], manufacturerCountry: "CN" });
    expect(lineItems[1]).toMatchObject({ description: "Leather Gloves", commodityCodes: [{ typeCode: "outbound", value: "4203.10" }], manufacturerCountry: "PK" });
  });

  it("sends no commodity code for a line with no HS code anywhere", () => {
    const { lineItems } = buildCustomsLines(mixed(), { totalWeight: 2, productCustoms });
    expect(lineItems[0].commodityCodes[0].value).toBe("6201.40");
    expect(lineItems[1]).not.toHaveProperty("commodityCodes");
  });

  it("keeps a line's HS code on the extra line that carries the last cents", () => {
    const { lineItems } = buildCustomsLines(
      order({}, [{ productId: "p-textile", name: "Nylon Bomber", priceAtPurchase: 33.33, quantity: 3 }]),
      { totalWeight: 2, declaredValue: 100.01, productCustoms },
    );
    expect(lineItems).toHaveLength(2);
    lineItems.forEach((l) => expect(l.commodityCodes[0].value).toBe("6201.40"));
  });

  it("previews each line's HS code and where it comes from, without refunded lines", () => {
    const o = mixed();
    o.items.push({ productId: "p-textile", name: "Refunded", priceAtPurchase: 10, quantity: 1, refundedQuantity: 1 });
    expect(customsPreview(o, { hsCode: "4203.10", manufacturerCountry: "PK" }, productCustoms)).toEqual([
      { productId: "p-textile", name: "Nylon Bomber - L", quantity: 1, description: "Men's textile jacket", hsCode: "6201.40", hsSource: "product", manufacturerCountry: "CN" },
      { productId: "p-gloves", name: "Leather Gloves", quantity: 2, description: "", hsCode: "4203.10", hsSource: "store", manufacturerCountry: "PK" },
    ]);
  });
});

describe("shipment request", () => {
  it("builds an international shipment with customs, a commercial invoice and the shipper account", () => {
    const body = buildShipmentRequest({ settings, order: order(), receiverCountryCode: "GB", packages: [parcel], plannedDate: "2026-12-12", now: NOW });
    expect(body.productCode).toBe("P");
    expect(body.accounts).toEqual([{ typeCode: "shipper", number: "123456789" }]);
    expect(body.content.isCustomsDeclarable).toBe(true);
    expect(body.content.declaredValue).toBe(249.99);
    expect(body.content.exportDeclaration.lineItems[0].commodityCodes[0].value).toBe("4203.10");
    expect(body.outputImageProperties.imageOptions.map((o) => o.typeCode)).toEqual(["label", "invoice"]);
    expect(body.customerDetails.receiverDetails.postalAddress.countryCode).toBe("GB");
  });

  it("puts each product's own HS code on the shipment's customs lines", () => {
    const body = buildShipmentRequest({
      settings,
      order: order({}, [{ productId: "p1", name: "Nylon Bomber", priceAtPurchase: 120, quantity: 1 }]),
      receiverCountryCode: "GB",
      packages: [parcel],
      productCustoms: { p1: { hsCode: "6201.40" } },
      now: NOW,
    });
    expect(body.content.exportDeclaration.lineItems[0].commodityCodes[0].value).toBe("6201.40");
  });

  it("builds a domestic shipment without customs", () => {
    const body = buildShipmentRequest({ settings, order: order({ country: "Pakistan", city: "Islamabad", zip: "44000" }), receiverCountryCode: "PK", packages: [parcel], plannedDate: "2026-12-12", now: NOW });
    expect(body.productCode).toBe("N");
    expect(body.content.isCustomsDeclarable).toBe(false);
    expect(body.content.exportDeclaration).toBeUndefined();
  });

  it("always sends postalCode (DHL requires the key, empty where there are no postcodes)", () => {
    const body = buildShipmentRequest({ settings, order: order({ zip: "", city: "Dubai", country: "United Arab Emirates" }), receiverCountryCode: "AE", packages: [parcel], now: NOW });
    expect(body.customerDetails.receiverDetails.postalAddress.postalCode).toBe("");
    const rates = buildRateRequest({ settings, receiver: { countryCode: "AE", cityName: "Dubai", postalCode: "" }, packages: [parcel], now: NOW });
    expect(rates.customerDetails.receiverDetails.postalCode).toBe("");
  });

  it("leaves out an empty shipper email (DHL refuses an empty string)", () => {
    const body = buildShipmentRequest({ settings, order: order(), receiverCountryCode: "GB", packages: [parcel], now: NOW });
    expect(body.customerDetails.shipperDetails.contactInformation).not.toHaveProperty("email");
  });

  it("sends the email and a placeholder phone when the shipper leaves the phone empty", () => {
    const shipper = { ...settings.shipper, phone: "", email: "orders@example.com" };
    const body = buildShipmentRequest({ settings: { ...settings, shipper }, order: order(), receiverCountryCode: "GB", packages: [parcel], now: NOW });
    expect(body.customerDetails.shipperDetails.contactInformation).toMatchObject({ phone: NO_SHIPPER_PHONE, email: "orders@example.com" });
    expect(shipmentProblems({ ...settings, shipper }, order(), "GB")).toEqual([]);
    // Neither an email nor a phone: DHL has no way to reach the store.
    expect(shipmentProblems({ ...settings, shipper: { ...shipper, email: "" } }, order(), "GB").join(" ")).toMatch(/\(email\)/);
  });

  it("lists what blocks a shipment in words the admin can act on", () => {
    const problems = shipmentProblems({ ...settings, accountNumber: "" }, order({ phone: "" }), "GB");
    expect(problems.join(" ")).toMatch(/account number/);
    expect(problems.join(" ")).toMatch(/no phone number/);
    expect(shipmentProblems(settings, order(), "GB")).toEqual([]);
  });
});

describe("DHL responses", () => {
  it("turns DHL errors into one readable sentence", () => {
    expect(dhlErrorMessage(401, {})).toMatch(/username or password/);
    expect(dhlErrorMessage(400, { detail: "803: Account not allowed for this service." })).toBe("DHL: 803: Account not allowed for this service.");
  });

  it("reads a created shipment with its documents and tracking link", () => {
    const read = readShipmentResponse({ shipmentTrackingNumber: 1234567890, packages: [{ trackingNumber: "JD01" }], documents: [{ typeCode: "label", imageFormat: "PDF", content: "JVBERi0=" }], estimatedDeliveryDate: { estimatedDeliveryDate: "2026-12-14" } });
    expect(read.shipmentTrackingNumber).toBe("1234567890");
    expect(read.trackingUrl).toContain("1234567890");
    expect(read.documents).toEqual([{ typeCode: "label", format: "PDF", content: "JVBERi0=" }]);
    expect(read.estimatedDelivery).toBe("2026-12-14");
  });

  it("sorts rates cheapest first using the billed price", () => {
    const rates = readRatesResponse({ products: [
      { productCode: "P", productName: "EXPRESS WORLDWIDE", totalPrice: [{ currencyType: "BILLC", priceCurrency: "PKR", price: 9000 }] },
      { productCode: "H", productName: "ECONOMY SELECT", totalPrice: [{ currencyType: "BILLC", priceCurrency: "PKR", price: 7000 }] },
    ] });
    expect(rates.map((r) => r.productCode)).toEqual(["H", "P"]);
  });

  it("shows tracking events newest first and never DHL's lookup status as the parcel status", () => {
    const empty = readTrackingResponse({ shipments: [{ shipmentTrackingNumber: "1234567890", status: "Success", events: [] }] });
    expect(empty.status).toBe("");
    const tracked = readTrackingResponse({ shipments: [{ shipmentTrackingNumber: "1", events: [
      { date: "2026-12-10", time: "09:00:00", GMTOffset: "+05:00", typeCode: "PU", description: "Shipment picked up" },
      { date: "2026-12-12", time: "14:00:00", GMTOffset: "+00:00", typeCode: "OK", description: "Delivered" },
    ] }] });
    expect(tracked.events[0].code).toBe("OK");
    expect(tracked.delivered).toBe(true);
    expect(tracked.status).toBe("Delivered");
  });
});

// DHL error 996 "The requested product(s) not available for the requested pickup date": asked after the day's pickup
// cut-off (the dashboard's test at 8 PM Karachi time), on a Sunday or a holiday.
describe("pickup date DHL doesn't collect on (996)", () => {
  it("asks DHL to quote the next collection day instead of failing", () => {
    const body = buildRateRequest({ settings, receiver: { countryCode: "GB", cityName: "London", postalCode: "SW1A 1AA" }, packages: [parcel], now: NOW });
    expect(body.nextBusinessDay).toBe(true);
  });

  it("lists the following collection days at 10:00 shipper time, skipping Sundays", () => {
    // Saturday 12 Dec 2026, 8:28 PM in Karachi: Sunday is skipped.
    expect(laterPickupTimes("2026-12-12T20:28:00 GMT+05:00", 3)).toEqual([
      "2026-12-14T10:00:00 GMT+05:00",
      "2026-12-15T10:00:00 GMT+05:00",
      "2026-12-16T10:00:00 GMT+05:00",
    ]);
    // Across the new year (Sunday 3 Jan 2027 skipped).
    expect(laterPickupTimes("2026-12-31T18:00:00 GMT+05:00", 3)).toEqual([
      "2027-01-01T10:00:00 GMT+05:00",
      "2027-01-02T10:00:00 GMT+05:00",
      "2027-01-04T10:00:00 GMT+05:00",
    ]);
    expect(laterPickupTimes("not a time")).toEqual([]);
  });

  it("moves a shipment to another day with its commercial invoice dated the same day, leaving the original alone", () => {
    const body = buildShipmentRequest({ settings, order: order(), receiverCountryCode: "GB", packages: [parcel], plannedDate: "2026-12-09", now: NOW });
    const moved = withPlannedTime(body, "2026-12-10T10:00:00 GMT+05:00");
    expect(moved.plannedShippingDateAndTime).toBe("2026-12-10T10:00:00 GMT+05:00");
    expect(moved.content.exportDeclaration.invoice.date).toBe("2026-12-10");
    expect(moved.content.exportDeclaration.lineItems).toEqual(body.content.exportDeclaration.lineItems);
    expect(body.plannedShippingDateAndTime.startsWith("2026-12-09T")).toBe(true);
    expect(body.content.exportDeclaration.invoice.date).toBe("2026-12-09");
  });

  it("recognises only DHL's 996 answer", () => {
    const text = "996: The requested product(s) not available for the requested pickup date. Process ID associated for this transaction ('6b19')";
    expect(isPickupDateUnavailable({ detail: text })).toBe(true);
    expect(isPickupDateUnavailable({ detail: "Multiple problems found, see Additional Details", additionalDetails: [text] })).toBe(true);
    expect(isPickupDateUnavailable({ detail: "8003: Account not allowed" })).toBe(false);
    expect(isPickupDateUnavailable({ detail: "Process 1996: failed" })).toBe(false);
    expect(isPickupDateUnavailable(null)).toBe(false);
  });
});

describe("shipper tax numbers (VAT, EORI...)", () => {
  const rows = [
    { typeCode: "VAT", number: " 1234567-8 ", issuerCountryCode: "PK" },
    { typeCode: "eor", number: "gb 123456789000", issuerCountryCode: "" },
    { typeCode: "XYZ", number: "999999" },
    { typeCode: "SDT", number: "" },
  ];
  it("are sent as DHL registration numbers with their type and issuing country", () => {
    expect(shipperRegistrationNumbers({ countryCode: "PK", registrationNumbers: rows })).toEqual([
      { typeCode: "VAT", number: "12345678", issuerCountryCode: "PK" },
      { typeCode: "EOR", number: "GB123456789000", issuerCountryCode: "GB" },
    ]);
    expect(taxNumberIssuer("EL123456789", "PK")).toBe("GR");
    expect(taxNumberIssuer("AB12345", "PK")).toBe("PK");
  });

  it("are left out of the shipment when there are none", () => {
    const none = buildShipmentRequest({ settings, order: order(), receiverCountryCode: "GB", packages: [parcel], now: NOW });
    expect(none.customerDetails.shipperDetails).not.toHaveProperty("registrationNumbers");
    const withVat = buildShipmentRequest({ settings: { ...settings, shipper: { ...settings.shipper, registrationNumbers: rows.slice(0, 1) } }, order: order(), receiverCountryCode: "GB", packages: [parcel], now: NOW });
    expect(withVat.customerDetails.shipperDetails.registrationNumbers).toEqual([{ typeCode: "VAT", number: "12345678", issuerCountryCode: "PK" }]);
  });

  it("refuses what can't be a tax number", () => {
    expect(taxNumberError("")).toBe("");
    expect(taxNumberError("1234567-8")).toBe("");
    expect(taxNumberError("12")).toMatch(/too short/);
    expect(taxNumberError("12@34#56", "Tax number 2")).toMatch(/^Tax number 2 has only letters/);
  });
});
