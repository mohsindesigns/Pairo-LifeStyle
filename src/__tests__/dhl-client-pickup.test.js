import { describe, it, expect, vi, afterEach } from "vitest";
import { createDhlShipment, getDhlRates, DhlError } from "@/lib/dhl/client";

// DHL answers 996 when it doesn't collect on the planned day (after today's cut-off, a Sunday, a holiday). Nothing is
// created then, so the client books the following collection days instead, and says which day it used.

const settings = { environment: "test", username: "user", password: "pass", accountNumber: "123456789", shipper: { countryCode: "PK", cityName: "Karachi", postalCode: "75400" } };
const NOT_COLLECTING = { status: 422, detail: "996: The requested product(s) not available for the requested pickup date. Process ID associated for this transaction ('6b19')" };
const reply = (status, body) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const sentBody = (fetchMock, call) => JSON.parse(fetchMock.mock.calls[call][1].body);

// Saturday 12 Dec 2026, 8:28 PM in Karachi.
const request = {
  plannedShippingDateAndTime: "2026-12-12T20:28:00 GMT+05:00",
  productCode: "P",
  content: { exportDeclaration: { invoice: { number: "PA-1001", date: "2026-12-12" }, lineItems: [] } },
};

afterEach(() => vi.unstubAllGlobals());

describe("DHL pickup date fallback", () => {
  it("books the next collection day (Sunday skipped) when DHL doesn't collect on the chosen one", async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => reply(422, NOT_COLLECTING))
      .mockImplementationOnce(() => reply(200, { shipmentTrackingNumber: "1234567890" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createDhlShipment(settings, request);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBody(fetchMock, 0).plannedShippingDateAndTime).toBe("2026-12-12T20:28:00 GMT+05:00");
    expect(sentBody(fetchMock, 1).plannedShippingDateAndTime).toBe("2026-12-14T10:00:00 GMT+05:00");
    expect(sentBody(fetchMock, 1).content.exportDeclaration.invoice.date).toBe("2026-12-14");
    expect(result.response.shipmentTrackingNumber).toBe("1234567890");
    expect(result.plannedShippingDateAndTime).toBe("2026-12-14T10:00:00 GMT+05:00");
  });

  it("returns the chosen day when DHL accepts it straight away", async () => {
    const fetchMock = vi.fn(() => reply(200, { shipmentTrackingNumber: "1" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await createDhlShipment(settings, request);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.plannedShippingDateAndTime).toBe(request.plannedShippingDateAndTime);
  });

  it("never retries other errors", async () => {
    const fetchMock = vi.fn(() => reply(400, { status: 400, detail: "8003: Account not allowed" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(createDhlShipment(settings, request)).rejects.toBeInstanceOf(DhlError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after three more days and shows DHL's reason", async () => {
    const fetchMock = vi.fn(() => reply(422, NOT_COLLECTING));
    vi.stubGlobal("fetch", fetchMock);
    await expect(createDhlShipment(settings, request)).rejects.toThrow(/996/);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("quotes prices for the next collection day too", async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => reply(422, NOT_COLLECTING))
      .mockImplementationOnce(() => reply(200, { products: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const rates = await getDhlRates(settings, {
      receiver: { countryCode: "GB", cityName: "London", postalCode: "SW1A 1AA" },
      packages: [{ weight: 2, length: 40, width: 30, height: 10 }],
      plannedDate: "2026-12-12",
    });
    expect(rates).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBody(fetchMock, 0).nextBusinessDay).toBe(true);
    expect(sentBody(fetchMock, 1).plannedShippingDateAndTime.endsWith("T10:00:00 GMT+05:00")).toBe(true);
  });
});
