import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/siteAnalytics", () => ({ recordSiteEvent: () => {} }));

// The browser side: every Pinterest event goes out after the shopper's identity is set, cart events also go to our
// server under the same event id, and a shopper who declined cookies is never identified or reported.
const XID = "3f0c1f0e-5a53-4c0e-9c38-2f6d3a6a1b11";
const EM = "a".repeat(64);

let calls, requests, jar, store, analytics, tag;

beforeEach(async () => {
  vi.resetModules();
  calls = [];
  requests = [];
  jar = {};
  store = { pairo_vid: XID };
  globalThis.window = { location: { pathname: "/shop", protocol: "https:" }, dataLayer: [], pintrk: (...a) => calls.push(a) };
  globalThis.document = {
    get cookie() { return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(c) { const [pair] = c.split("; "); const i = pair.indexOf("="); if (/Max-Age=0\b/.test(c)) delete jar[pair.slice(0, i)]; else jar[pair.slice(0, i)] = pair.slice(i + 1); },
  };
  const storage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  globalThis.localStorage = storage;
  globalThis.sessionStorage = storage;
  globalThis.fetch = vi.fn(async (url, init) => { requests.push([url, JSON.parse(init.body)]); return new Response("{}"); });
  analytics = await import("@/lib/analytics");
  tag = await import("@/lib/pinterestTag");
  analytics.setStoreBrand("Pairo Lifestyle");
});

const product = { _id: "6a980c3a66501e1684ed92fd", name: "Aviator", price: 249.99, primaryCategory: { name: "Shearling Jackets" } };

describe("Pinterest tag", () => {
  it("add to cart: identity first, brand and category, and a server copy with the same event id", () => {
    jar.pairo_match = `em.${EM}`;
    analytics.trackAddToCart(product);
    expect(calls[0]).toEqual(["set", { external_id: XID, em: EM }]);
    const [, name, data] = calls[1];
    expect(name).toBe("addtocart");
    expect(data).toMatchObject({ value: 249.99, currency: "USD", order_quantity: 1 });
    expect(data.line_items[0]).toMatchObject({ product_id: product._id, product_name: "Aviator", product_price: 249.99, product_quantity: 1, product_brand: "Pairo Lifestyle", product_category: "Shearling Jackets" });
    expect(requests).toHaveLength(1);
    expect(requests[0][0]).toBe("/api/pinterest/event");
    expect(requests[0][1]).toMatchObject({ event: "add_to_cart", eventId: data.event_id, items: [{ id: product._id, price: 249.99, quantity: 1 }] });
  });

  it("search and category views carry the external id too, without repeating it", () => {
    analytics.trackViewItemList([product], "Shop");
    analytics.trackSearch("aviator");
    expect(calls.map((c) => [c[0], typeof c[1] === "string" ? c[1] : c[1].external_id])).toEqual([["set", XID], ["track", "viewcategory"], ["track", "search"]]);
    expect(jar.pairo_xid).toBe(XID);
  });

  it("remembers typed details through our server and only once", async () => {
    await tag.rememberShopper({ email: "buyer@example.com", phone: "" });
    await tag.rememberShopper({ email: "buyer@example.com", phone: "" });
    expect(requests).toEqual([["/api/pinterest/match", { contact: { email: "buyer@example.com" } }]]);
    expect(JSON.stringify(calls)).not.toContain("buyer@example.com");
  });

  it("declined cookies: the tag is switched off and nothing is identified or sent", async () => {
    jar = { pairo_xid: XID, pairo_match: `em.${EM}` };
    store.pairo_cookie_consent = "declined";
    tag.applyPinterestConsent();
    analytics.trackAddToCart(product);
    await tag.rememberShopper({ email: "buyer@example.com" });
    expect(calls).toEqual([["setConsent", false]]);
    expect(requests).toEqual([]);
    expect(jar).toEqual({ pairo_cookie_consent: "declined" });
  });
});
