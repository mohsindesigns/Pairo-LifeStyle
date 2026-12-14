import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { PINTEREST_BOOT_SCRIPT } from "@/lib/pinterestBootScript";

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

describe("PageVisit (Pinterest's verified merchant program requires it)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const visits = () => calls.filter((c) => c[1] === "pagevisit");
  const open = (path) => { window.location.pathname = path; };

  it("is sent once for every page opened", () => {
    for (const path of ["/", "/shop", "/"]) {
      open(path);
      tag.schedulePageVisit();
      vi.advanceTimersByTime(1500);
    }
    expect(visits()).toHaveLength(3);
    expect(new Set(visits().map((c) => c[2].event_id)).size).toBe(3);
  });

  it("a product page reports itself once, with its product, whichever comes first", () => {
    open("/product/aviator");
    tag.schedulePageVisit();
    analytics.trackViewItem(product);
    vi.advanceTimersByTime(1500);
    open("/product/bomber");
    analytics.trackViewItem({ ...product, _id: "6a980c3a66501e1684ed92fe" });
    tag.schedulePageVisit();
    vi.advanceTimersByTime(1500);
    expect(visits().map((c) => c[2].line_items[0].product_id)).toEqual([product._id, "6a980c3a66501e1684ed92fe"]);
    expect(visits()[0][2].line_items[0]).toMatchObject({ product_brand: "Pairo Lifestyle", product_category: "Shearling Jackets", product_price: 249.99 });
  });
});

describe("lead", () => {
  it("is sent after the new subscriber is remembered", async () => {
    globalThis.fetch = vi.fn(async () => { jar.pairo_match = `em.${EM}`; return new Response("{}"); });
    await tag.reportLead({ email: "buyer@example.com" });
    expect(calls.at(-2)).toEqual(["set", { external_id: XID, em: EM }]);
    expect(calls.at(-1)).toMatchObject(["track", "lead", { lead_type: "Newsletter" }]);
  });
});

describe("the head script", () => {
  const boot = (queue) => {
    window.pintrk.queue = queue;
    globalThis.location = { protocol: "https:" };
    new Function(PINTEREST_BOOT_SCRIPT)();
    return window.pintrk.queue;
  };

  it("gives the base tag's first event the shopper's id and hashed details, and nothing else from the cookie", () => {
    jar = { pairo_xid: XID, pairo_match: `em.${EM}_evil.${EM}_ph.not-a-hash` };
    expect(boot([["load", "261"], ["page"]])).toEqual([["load", "261", { external_id: XID, em: EM }], ["page"]]);
  });

  it("starts an id for a new visitor", () => {
    expect(boot([["load", "261"], ["page"]])[0][2]).toEqual({ external_id: XID });
    expect(jar.pairo_xid).toBe(XID);
  });

  it("switches the tag off before its first event after a decline", () => {
    store.pairo_cookie_consent = "declined";
    expect(boot([["load", "261"], ["page"]])).toEqual([["setConsent", false], ["load", "261"], ["page"]]);
    expect(jar).toEqual({});
  });

  it("does nothing without the Pinterest tag", () => {
    delete window.pintrk;
    expect(() => new Function(PINTEREST_BOOT_SCRIPT)()).not.toThrow();
    expect(jar).toEqual({});
  });
});
