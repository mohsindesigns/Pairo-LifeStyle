import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/siteAnalytics", () => ({ recordSiteEvent: () => {} }));

const order = { orderNumber: "PAI-2001", financials: { total: 174.99, currency: "USD" }, items: [{ productId: "p1", name: "Jacket", priceAtPurchase: 174.99, quantity: 1 }] };
const cart = [{ _id: "p1", title: "Jacket", price: 174.99, quantity: 1 }];

let gtagCalls, pinCalls, analytics;
const gtag = (...args) => gtagCalls.push(args);

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-14T10:00:00Z") });
  vi.resetModules(); // the remembered tag IDs and the waiting events live in the module
  gtagCalls = [];
  pinCalls = [];
  globalThis.window = { location: { pathname: "/checkout" }, dataLayer: [], pintrk: (...args) => pinCalls.push(args) };
  const store = {};
  globalThis.sessionStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  analytics = await import("@/lib/analytics");
});
afterEach(() => vi.useRealTimers());

describe("Google tag delivery", () => {
  it("addresses the purchase to every configured Google tag, GA4 included", () => {
    window.dataLayer.push(["js", new Date()], ["config", "AW-111"], ["config", "G-222"]);
    window.gtag = gtag;
    analytics.trackPurchase(order);
    expect(gtagCalls).toHaveLength(1);
    const [cmd, name, params] = gtagCalls[0];
    expect([cmd, name]).toEqual(["event", "purchase"]);
    expect(params.send_to).toEqual(["AW-111", "G-222"]);
    expect(params).toMatchObject({ transaction_id: "PAI-2001", value: 174.99, currency: "USD" });
    // GTM's copy of the event carries no gtag routing
    expect(window.dataLayer.find((e) => e.event === "purchase").ecommerce.send_to).toBeUndefined();
  });

  it("holds events until GA4 is configured, then sends them once and in order", () => {
    analytics.trackBeginCheckout(cart, 174.99);
    window.gtag = gtag;
    window.dataLayer.push(["config", "AW-111"]); // Ads is ready first: GA4 would still miss the event
    vi.advanceTimersByTime(1000);
    analytics.trackPurchase(order);
    expect(gtagCalls).toHaveLength(0);

    window.dataLayer.push(["config", "G-222"]);
    vi.advanceTimersByTime(1000);
    expect(gtagCalls.map((c) => c[1])).toEqual(["begin_checkout", "purchase"]);
    expect(gtagCalls.every((c) => c[2].send_to.includes("G-222"))).toBe(true);
    vi.advanceTimersByTime(60000);
    expect(gtagCalls).toHaveLength(2);
  });

  it("still sends to Google Ads when the site has no GA4 tag", () => {
    window.gtag = gtag;
    window.dataLayer.push(["config", "AW-111"]);
    analytics.trackPurchase(order);
    vi.advanceTimersByTime(11000);
    expect(gtagCalls.map((c) => [c[1], c[2].send_to])).toEqual([["purchase", ["AW-111"]]]);
  });

  it("gives up quietly when there is no Google tag at all", () => {
    analytics.trackPurchase(order);
    vi.advanceTimersByTime(60000);
    expect(gtagCalls).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("remembers the tag IDs after GTM trims the dataLayer", () => {
    window.gtag = gtag;
    window.dataLayer.push(["config", "G-222"]);
    analytics.trackBeginCheckout(cart, 174.99);
    window.dataLayer.length = 0;
    analytics.trackPurchase(order);
    expect(gtagCalls.map((c) => c[2].send_to)).toEqual([["G-222"], ["G-222"]]);
  });
});

describe("Pinterest", () => {
  it("gets checkout started and the completed order as separate events", () => {
    analytics.trackBeginCheckout(cart, 174.99);
    analytics.trackPurchase(order);
    expect(pinCalls.map((c) => c.slice(0, 2))).toEqual([["track", "initiatecheckout"], ["track", "checkout"]]);
    expect(pinCalls[0][2]).toMatchObject({ value: 174.99, currency: "USD", order_quantity: 1 });
    expect(pinCalls[0][2].event_id).toBeTruthy();
    expect(pinCalls[1][2].event_id).toBe("checkout_PAI-2001"); // same id as the Conversions API event
  });
});
