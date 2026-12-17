import { describe, it, expect } from "vitest";
import {
  pickupDefaults,
  pickupFormError,
  shipperToday,
  pickupTimestamp,
  shipmentPickup,
  withShipmentPickup,
  buildPickupRequest,
  buildPickupUpdate,
  readPickupResponse,
  splitPickupTimestamp,
} from "@/lib/dhl/pickup";
import { readShipmentResponse } from "@/lib/dhl/payload";

// 2026-12-17 08:00 in Pakistan (UTC+5) = 03:00 UTC.
const MORNING = new Date("2026-12-17T03:00:00Z");
// 2026-12-17 14:20 in Pakistan.
const AFTERNOON = new Date("2026-12-17T09:20:00Z");

const settings = {
  accountNumber: " 123456789 ",
  shipper: {
    companyName: "Pairo Lifestyle",
    fullName: "Shipping desk",
    email: "ship@example.com",
    phone: "",
    addressLine1: "1 Test Road",
    cityName: "Sialkot",
    postalCode: "51310",
    countryCode: "PK",
    registrationNumbers: [{ typeCode: "VAT", number: "12345678", issuerCountryCode: "PK" }],
  },
};

const shipments = [
  { trackingNumber: "1234567890", productCode: "P", international: true, declaredValue: 120.456, currency: "usd", packages: [{ weight: 2, length: 40, width: 30, height: 10 }] },
  { trackingNumber: "2234567890", productCode: "N", international: false, packages: [{ weight: 1, length: 20, width: 20, height: 5 }, { weight: 1.5, length: 20, width: 20, height: 5 }] },
];

describe("pickupDefaults", () => {
  it("fills missing or bad values", () => {
    expect(pickupDefaults()).toEqual({ readyTime: "10:00", closeTime: "18:00", location: "Reception", locationType: "business", instructions: "" });
    expect(pickupDefaults({ readyTime: "25:00", locationType: "castle", location: "  Front   desk " })).toMatchObject({
      readyTime: "10:00",
      locationType: "business",
      location: "Front desk",
    });
  });
});

describe("pickupFormError", () => {
  const ok = { date: "2026-12-18", readyTime: "10:00", closeTime: "18:00", location: "Reception" };
  it("accepts a good form, and settings without a date", () => {
    expect(pickupFormError(ok, "2026-12-17")).toBe("");
    expect(pickupFormError({ readyTime: "09:00", closeTime: "17:00", location: "Gate" })).toBe("");
  });
  it("names the problem", () => {
    expect(pickupFormError({ ...ok, date: "" })).toMatch(/date/);
    expect(pickupFormError({ ...ok, date: "2026-12-16" }, "2026-12-17")).toMatch(/past/);
    expect(pickupFormError({ ...ok, readyTime: "9" })).toMatch(/ready/);
    expect(pickupFormError({ ...ok, closeTime: "09:00" })).toMatch(/after the ready time/);
    expect(pickupFormError({ ...ok, location: "  " })).toMatch(/where/i);
  });
});

describe("dates and times", () => {
  it("gives today where the parcels leave from", () => {
    expect(shipperToday("PK", new Date("2026-12-17T20:00:00Z"))).toBe("2026-12-18");
    expect(shipperToday("GB", new Date("2026-12-17T20:00:00Z"))).toBe("2026-12-17");
  });
  it("uses the ready time on a later day or before it passes today", () => {
    expect(pickupTimestamp("2026-12-18", "10:00", "PK", MORNING)).toBe("2026-12-18T10:00:00 GMT+05:00");
    expect(pickupTimestamp("2026-12-17", "10:00", "PK", MORNING)).toBe("2026-12-17T10:00:00 GMT+05:00");
  });
  it("asks for a quarter of an hour from now once today's ready time has passed, and never a past day", () => {
    expect(pickupTimestamp("2026-12-17", "10:00", "PK", AFTERNOON)).toBe("2026-12-17T14:35:00 GMT+05:00");
    expect(pickupTimestamp("2026-12-01", "10:00", "PK", AFTERNOON)).toBe("2026-12-17T14:35:00 GMT+05:00");
  });
  it("writes negative offsets", () => {
    expect(pickupTimestamp("2026-12-18", "09:30", "US", MORNING)).toBe("2026-12-18T09:30:00 GMT-05:00");
  });
  it("splits a timestamp back", () => {
    expect(splitPickupTimestamp("2026-12-18T10:00:00 GMT+05:00")).toEqual({ date: "2026-12-18", readyTime: "10:00" });
    expect(splitPickupTimestamp("")).toEqual({ date: "", readyTime: "" });
  });
});

describe("courier booked with the label", () => {
  it("adds the pickup part, with the note only when there is one", () => {
    expect(shipmentPickup({ closeTime: "17:00", location: "Gate" })).toEqual({ isRequested: true, closeTime: "17:00", location: "Gate" });
    expect(shipmentPickup({ instructions: "Ring twice" }).specialInstructions).toEqual([{ value: "Ring twice", typeCode: "TBD" }]);
  });
  it("moves the planned shipping time to the ready time", () => {
    const request = { plannedShippingDateAndTime: "2026-12-17T08:30:00 GMT+05:00", productCode: "P" };
    const out = withShipmentPickup(request, { readyTime: "11:00", closeTime: "18:00", location: "Reception" }, "PK", MORNING);
    expect(out.plannedShippingDateAndTime).toBe("2026-12-17T11:00:00 GMT+05:00");
    expect(out.productCode).toBe("P");
    expect(out.pickup).toMatchObject({ isRequested: true, closeTime: "18:00", location: "Reception" });
  });
  it("reads the dispatch confirmation number of a shipment", () => {
    const res = readShipmentResponse({ shipmentTrackingNumber: "1234567890", dispatchConfirmationNumber: "PRG201220123456", packages: [], documents: [] });
    expect(res.dispatchConfirmationNumber).toBe("PRG201220123456");
  });
});

describe("buildPickupRequest", () => {
  const opts = { settings, date: "2026-12-18", readyTime: "10:00", closeTime: "18:00", location: "Reception", locationType: "residence", instructions: "Side door", shipments, now: MORNING };

  it("builds one visit for all labels", () => {
    const body = buildPickupRequest(opts);
    expect(body.plannedPickupDateAndTime).toBe("2026-12-18T10:00:00 GMT+05:00");
    expect(body).toMatchObject({ closeTime: "18:00", location: "Reception", locationType: "residence" });
    expect(body.accounts).toEqual([{ typeCode: "shipper", number: "123456789" }]);
    expect(body.specialInstructions).toEqual([{ value: "Side door", typeCode: "TBD" }]);
    expect(body.customerDetails.shipperDetails.postalAddress.cityName).toBe("Sialkot");
    expect(body.customerDetails.shipperDetails.registrationNumbers).toBeUndefined();
    expect(body.shipmentDetails).toHaveLength(2);
  });

  it("describes each label", () => {
    const [intl, domestic] = buildPickupRequest(opts).shipmentDetails;
    expect(intl).toMatchObject({
      productCode: "P",
      isCustomsDeclarable: true,
      declaredValue: 120.46,
      declaredValueCurrency: "USD",
      unitOfMeasurement: "metric",
      shipmentTrackingNumber: "1234567890",
    });
    expect(intl.packages).toEqual([{ weight: 2, dimensions: { length: 40, width: 30, height: 10 } }]);
    expect(domestic.isCustomsDeclarable).toBe(false);
    expect(domestic.declaredValue).toBeUndefined();
    expect(domestic.packages).toHaveLength(2);
  });

  it("refuses an empty pickup", () => {
    expect(() => buildPickupRequest({ ...opts, shipments: [] })).toThrow(/at least one label/);
  });

  it("builds a change with the confirmation number", () => {
    const body = buildPickupUpdate("PRG201220123456", opts);
    expect(body.dispatchConfirmationNumber).toBe("PRG201220123456");
    expect(body.originalShipperAccountNumber).toBe("123456789");
    expect(body.shipmentDetails).toHaveLength(2);
  });
});

describe("readPickupResponse", () => {
  it("reads DHL's answer", () => {
    expect(readPickupResponse({ dispatchConfirmationNumbers: ["PRG201220123456"], readyByTime: "10:00", nextPickupDate: "2026-12-18", warnings: ["Pickup is on a holiday"] })).toEqual({
      confirmationNumber: "PRG201220123456",
      readyByTime: "10:00",
      nextPickupDate: "2026-12-18",
      warnings: ["Pickup is on a holiday"],
    });
    expect(readPickupResponse({})).toEqual({ confirmationNumber: "", readyByTime: "", nextPickupDate: "", warnings: [] });
  });
});
