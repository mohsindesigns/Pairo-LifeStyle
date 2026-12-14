import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/siteAnalytics", () => ({ recordSiteEvent: () => {} }));

const {
  trackViewItemList, trackSelectItem, trackViewItem, trackAddToCart,
  trackViewCart, trackBeginCheckout, trackPurchase,
} = await import("@/lib/analytics");

// Every funnel event must send the product's database id as item_id: it is the <g:id> in the Merchant Center feed,
// and GA4 / Google Ads join list -> view -> cart -> purchase by it. (They used to mix _id, SKU and size-SKU.)
const PRODUCT_ID = "6a980c3a66501e1684ed92fd";

let sent;
beforeEach(() => {
  sent = [];
  globalThis.window = { location: { pathname: "/" }, dataLayer: [["config", "G-TEST"]], gtag: (cmd, name, params) => sent.push({ name, params }) };
  globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
});

const ids = (name) => sent.filter((e) => e.name === name).flatMap((e) => e.params.items.map((i) => i.item_id));

describe("GA4 item_id is the same product id at every funnel step", () => {
  it("list, click, view, cart, checkout and purchase all use the product id, never a SKU", () => {
    const listed = { _id: PRODUCT_ID, name: "Jacket", price: 249.99 };            // category grid (no sku field)
    const viewed = { _id: PRODUCT_ID, sku: "PLS-0101", name: "Jacket", price: 249.99 }; // product page
    const cartLine = { _id: PRODUCT_ID, sku: "PLS-0101-XS", name: "Jacket", price: 249.99, quantity: 1, selectedSize: "XS" };
    const orderLine = { _id: "line-subdoc-id", productId: { _id: PRODUCT_ID }, sku: "PLS-0101-XS", name: "Jacket", priceAtPurchase: 249.99, quantity: 1 };

    trackViewItemList([listed], "Men");
    trackSelectItem(listed, "Men");
    trackViewItem(viewed);
    trackAddToCart(cartLine);
    trackViewCart([cartLine], 249.99);
    trackBeginCheckout([cartLine], 249.99);
    trackPurchase({ orderNumber: "PL-1001", financials: { total: 249.99, currency: "USD" }, items: [orderLine] });

    for (const name of ["view_item_list", "select_item", "view_item", "add_to_cart", "view_cart", "begin_checkout", "purchase"]) {
      expect(ids(name), name).toEqual([PRODUCT_ID]);
    }
    // The size is still reported, as the variant
    expect(sent.find((e) => e.name === "add_to_cart").params.items[0].item_variant).toBe("XS");
  });

  it("a saved order line with a plain productId string also uses it", () => {
    trackPurchase({ orderNumber: "PL-1002", total: 10, items: [{ _id: "line", productId: PRODUCT_ID, price: 10, quantity: 1 }] });
    expect(ids("purchase")).toEqual([PRODUCT_ID]);
  });
});
