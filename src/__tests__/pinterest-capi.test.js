import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "crypto";
import { buildPinterestUserData, countryIsoCode, sendPinterestPurchaseEvent } from "@/lib/pinterestCapi";

// Pinterest Conversions API, Checkout event: every customer field Pinterest asks for, normalized then SHA-256 hashed.
const h = (v) => [crypto.createHash("sha256").update(v).digest("hex")];

const order = (address = {}, customer = {}) => ({
  orderNumber: "PAI-1001",
  customer: { email: "  Buyer@Example.COM ", userId: "6650a1b2c3d4e5f6a7b8c9d0", ...customer },
  shippingAddress: { fullName: "Mary Ann  Smith", phone: "+1 (415) 555-1234", street: "1 Market St", city: "San Francisco", state: "California", zip: "94105-1234", country: "United States", ...address },
  items: [{ sku: "PJ-1", quantity: 2 }],
  financials: { currency: "USD", total: 199.5 },
});

describe("Pinterest user data", () => {
  it("sends every customer field, normalized and hashed", () => {
    const data = buildPinterestUserData(order(), { clientIp: "203.0.113.9, 10.0.0.1", clientUserAgent: "Mozilla/5.0 Test" });
    expect(data).toEqual({
      em: h("buyer@example.com"),
      ph: h("14155551234"),
      fn: h("mary"),
      ln: h("ann smith"),
      ct: h("sanfrancisco"),
      st: h("ca"),
      zp: h("94105"),
      country: h("us"),
      external_id: h("6650a1b2c3d4e5f6a7b8c9d0"),
      client_ip_address: "203.0.113.9",
      client_user_agent: "Mozilla/5.0 Test",
    });
  });

  it("adds the country calling code to a number typed without it, and uses the email as a guest's id", () => {
    const data = buildPinterestUserData(order(
      { phone: "0300 1234567", country: "Pakistan", city: "Karachi", state: "Sindh", zip: "75400" },
      { userId: null },
    ));
    expect(data.ph).toEqual(h("923001234567"));
    expect(data.country).toEqual(h("pk"));
    expect(data.zp).toEqual(h("75400"));
    expect(data.external_id).toEqual(h("buyer@example.com"));
    expect(buildPinterestUserData(order({ phone: "00447700900000", country: "United Kingdom" })).ph).toEqual(h("447700900000"));
  });

  it("compacts a postcode outside the US and leaves out what the order doesn't have", () => {
    const data = buildPinterestUserData(order({ zip: "SW1A 2AA", country: "GB", state: "", fullName: "Cher", phone: "" }));
    expect(data.zp).toEqual(h("sw1a2aa"));
    expect(data.fn).toEqual(h("cher"));
    expect(data).not.toHaveProperty("ln");
    expect(data).not.toHaveProperty("st");
    expect(data).not.toHaveProperty("ph");
    expect(data).not.toHaveProperty("client_user_agent");
  });

  it("knows countries by name or code", () => {
    expect(countryIsoCode("United Kingdom")).toBe("GB");
    expect(countryIsoCode("pk")).toBe("PK");
    expect(countryIsoCode("Atlantis")).toBe("");
  });
});

describe("Pinterest Checkout event", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("posts the full user data with the checkout", async () => {
    vi.stubEnv("PINTEREST_ACCESS_TOKEN", "pina_test");
    vi.stubEnv("PINTEREST_AD_ACCOUNT_ID", "123");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendPinterestPurchaseEvent(order(), { clientIp: "203.0.113.9", clientUserAgent: "Mozilla/5.0 Test" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.pinterest.com/v5/ad_accounts/123/events");
    const event = JSON.parse(init.body).data[0];
    expect(event).toMatchObject({ event_name: "checkout", event_id: "checkout_PAI-1001", action_source: "web" });
    expect(Object.keys(event.user_data).sort()).toEqual(
      ["client_ip_address", "client_user_agent", "country", "ct", "em", "external_id", "fn", "ln", "ph", "st", "zp"],
    );
  });
});
