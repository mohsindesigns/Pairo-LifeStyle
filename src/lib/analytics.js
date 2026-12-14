/**
 * Google Analytics 4 (GA4) & Google Tag Manager E-Commerce Helper
 * Resilient e-commerce tracking with deduplication, numeric normalization,
 * and fail-safe execution.
 */

import { recordSiteEvent } from "@/lib/siteAnalytics";
import { newPinterestEventId, pinTrack, reportPageVisit, sendServerCopy } from "@/lib/pinterestTag";

function safeNumber(val, fallback = 0) {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.-]+/g, "");
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

// One item_id for a product at every funnel step: the product's database id, which is also the <g:id> in the
// Google Merchant Center feed (src/app/feed.xml). GA4 joins list → view → cart → purchase by item_id, and Google Ads
// matches Shopping / dynamic-remarketing events to feed products by it, so it must never be a SKU or a size SKU.
// Cart lines carry the product id as _id, saved order lines as productId (an id or a populated product).
function productItemId(p = {}) {
  const fromOrder = p.productId && typeof p.productId === "object" ? p.productId._id : p.productId;
  return String(fromOrder || p._id || p.id || p.item_id || p.sku || "");
}

// The brand every product is sold under, as in the catalog feed (src/app/feed.xml): set by PinterestIdentity.
let storeBrand = "PAIRO";
export function setStoreBrand(name) {
  if (name) storeBrand = String(name);
}

// A product's category as the shop's navigation and the catalog feed name it. Saved order lines carry it as a string.
function productCategory(p = {}) {
  return p.primaryCategory?.name || p.categories?.find?.((c) => c?.name)?.name || (typeof p.category === "string" ? p.category : "") || undefined;
}

// Maps a cart-line item to GA4's item shape (shared by cart/checkout funnel events).
function mapCartItem(item = {}) {
  return {
    item_id: productItemId(item),
    item_name: String(item.title || item.name || "Product"),
    price: safeNumber(item.price ?? item.priceAtPurchase),
    quantity: Math.max(1, safeNumber(item.quantity, 1)),
    item_brand: storeBrand,
    item_category: productCategory(item),
    item_variant: [item.selectedSize, item.selectedColor].filter(Boolean).join(" / ") || item.selectedVariant?.title || undefined
  };
}

// ── Delivery to Google tags ─────────────────────────────────────────
// Every gtag event names its destinations (`send_to`) instead of relying on gtag's default routing. When the same GA4 ID
// is loaded both by our own script and by a Google tag inside GTM, whichever loads first decides the default route, and on
// about half of page loads events then went to Google Ads only: GA4 silently missed checkouts and purchases.
// The IDs are read from the `gtag('config', ID)` calls already on the page, so Admin › Settings › Scripts stays in charge.
const GTAG_POLL_MS = 200;
const GTAG_MAX_WAIT_MS = 10000;
const googleTagIds = new Set(); // remembered because GTM trims old entries off the dataLayer
let pendingGtagEvents = [];
let gtagTimer = null;

function findGoogleTagIds() {
  for (const entry of window.dataLayer || []) {
    if (entry?.[0] === "config" && /^(G|GT|AW|DC)-/.test(String(entry[1]))) googleTagIds.add(entry[1]);
  }
  return [...googleTagIds];
}

const isGA4Ready = () => typeof window.gtag === "function" && findGoogleTagIds().some((id) => id.startsWith("G-"));

function flushGtagEvents() {
  const events = pendingGtagEvents;
  pendingGtagEvents = [];
  if (typeof window.gtag !== "function") return; // no Google tag on this page (or it is blocked)
  const ids = findGoogleTagIds();
  for (const [name, params] of events) {
    window.gtag("event", name, ids.length ? { ...params, send_to: ids } : params);
  }
}

// Sends now when GA4 is set up, otherwise holds the event (in order) until it is: on a page opened directly, an event can
// fire before the tag scripts have run.
function sendGtagEvent(eventName, params) {
  pendingGtagEvents.push([eventName, params]);
  if (isGA4Ready()) {
    flushGtagEvents();
    return;
  }
  if (gtagTimer) return;
  const startedAt = Date.now();
  gtagTimer = setInterval(() => {
    if (!isGA4Ready() && Date.now() - startedAt < GTAG_MAX_WAIT_MS) return;
    clearInterval(gtagTimer);
    gtagTimer = null;
    try { flushGtagEvents(); } catch (err) { console.debug("[GA4 Analytics Event Error]", err); }
  }, GTAG_POLL_MS);
}

export function trackGAEvent(eventName, params = {}) {
  if (typeof window === "undefined") return;

  // Never track on admin, staff login, or internal admin routes
  try {
    const currentPath = window.location?.pathname || "";
    if (currentPath.startsWith("/admin") || currentPath.startsWith("/admin-login")) {
      return;
    }
  } catch (e) {
    // ignore
  }

  recordSiteEvent(eventName, params);

  try {
    // Always push to the dataLayer in GA4 ecommerce format so Google Tag Manager can pick up,
    // transform, fix, enable/disable, and manage every event visually in its own UI — no code
    // change or redeploy needed to adjust events later. Initialising the array means events
    // still fire if they happen before GTM finishes loading; GTM replays the queued events.
    // (Add your GTM container under Admin → Settings → Scripts → "GTM Template".)
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ ecommerce: null }); // reset the ecommerce object between events
    window.dataLayer.push({ event: eventName, ecommerce: params });

    // Also fire directly to GA4 when a direct gtag tag is loaded (i.e. you're NOT using GTM to
    // forward to GA4). If you manage GA4 through GTM instead, do not also add a direct GA4
    // script in the Scripts screen, or these events will be counted twice.
    sendGtagEvent(eventName, params);

    // Pinterest conversion tracking — fires ONLY when the Pinterest tag is active (loaded from
    // the admin Scripts screen). Disabling the Pinterest script there stops these automatically,
    // so all Pinterest tracking is controlled from the DB with no code change.
    trackPinterestEvent(eventName, params);
  } catch (err) {
    // Analytics failures must never break customer checkout or navigation
    console.debug("[GA4 Analytics Event Error]", eventName, err);
  }
}

// Order-shaped payload for Pinterest's addtocart / initiatecheckout / checkout events.
function toPinterestOrderParams(params = {}) {
  const items = Array.isArray(params.items) ? params.items : [];
  return {
    value: safeNumber(params.value),
    order_quantity: items.reduce((sum, i) => sum + Math.max(1, safeNumber(i.quantity, 1)), 0) || 1,
    currency: String(params.currency || "USD"),
    line_items: items.map((i) => ({
      product_id: String(i.item_id || ""),
      product_name: String(i.item_name || ""),
      product_price: safeNumber(i.price),
      product_quantity: Math.max(1, safeNumber(i.quantity, 1)),
      product_brand: i.item_brand || undefined,
      product_category: i.item_category || undefined,
      product_variant: i.item_variant || undefined
    }))
  };
}

// Fires the matching Pinterest conversion event, in Pinterest's own format — only when the
// Pinterest tag is active (loaded from the admin Scripts screen), so it's fully DB-controlled.
// PageVisit is sent by PinterestIdentity for every page, and here for a product page (with its product); signup/search are
// fired via their own helpers (trackSignup/trackSearch) at those moments.
function trackPinterestEvent(eventName, params = {}) {
  if (typeof window === "undefined" || typeof window.pintrk !== "function") return;
  try {
    if (eventName === "add_to_cart" || eventName === "begin_checkout") {
      // Sent from the browser and from our server with one event id, so Pinterest counts the two as one. (A purchase's
      // server copy is sent when the order is created: src/lib/pinterestCapi.js.)
      const eventId = newPinterestEventId();
      pinTrack(eventName === "add_to_cart" ? "addtocart" : "initiatecheckout", { event_id: eventId, ...toPinterestOrderParams(params) });
      sendServerCopy(eventName, eventId, params);
    } else if (eventName === "purchase") {
      pinTrack("checkout", {
        // Use the order id as the event id so a refresh/retry can't double-count the conversion.
        event_id: params.transaction_id ? `checkout_${params.transaction_id}` : newPinterestEventId(),
        order_id: params.transaction_id ? String(params.transaction_id) : undefined,
        ...toPinterestOrderParams(params)
      });
    } else if (eventName === "view_item") {
      const { currency, line_items } = toPinterestOrderParams(params);
      reportPageVisit({ currency, line_items });
    } else if (eventName === "view_item_list") {
      pinTrack("viewcategory", {
        event_id: newPinterestEventId(),
        line_items: [{ product_category: String(params.item_list_name || "Products") }]
      });
    }
  } catch (err) {
    console.debug("[Pinterest Event Error]", eventName, err);
  }
}

// signup — call on successful account registration. Fires GA4 sign_up (+ GTM dataLayer) and
// Pinterest's signup event.
export function trackSignup(method = "email") {
  trackGAEvent("sign_up", { method: String(method || "email") });
  if (typeof window !== "undefined" && typeof window.pintrk === "function") {
    try { pinTrack("signup", { event_id: newPinterestEventId() }); } catch (e) {}
  }
}

// search — call when a customer runs a search. Fires GA4 search (+ GTM dataLayer) and
// Pinterest's search event.
export function trackSearch(query) {
  const q = String(query || "").trim();
  if (!q) return;
  trackGAEvent("search", { search_term: q });
  if (typeof window !== "undefined" && typeof window.pintrk === "function") {
    try { pinTrack("search", { event_id: newPinterestEventId(), search_query: q }); } catch (e) {}
  }
}

export function trackAddToCart(product) {
  if (!product) return;

  const price = safeNumber(product.price ?? product.priceAtPurchase);
  const quantity = Math.max(1, safeNumber(product.quantity, 1));
  const variant = [product.selectedSize, product.selectedColor].filter(Boolean).join(" / ") || product.selectedVariant?.title || undefined;

  trackGAEvent("add_to_cart", {
    currency: String(product.currency || "USD"),
    value: price * quantity,
    items: [
      {
        item_id: productItemId(product),
        item_name: String(product.title || product.name || product.item_name || "Product"),
        price,
        quantity,
        item_brand: storeBrand,
        item_category: productCategory(product),
        item_variant: variant
      }
    ]
  });
}

let lastBeginCheckoutTs = 0;

export function trackBeginCheckout(cartItems = [], totalValue = 0) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) return;

  // Throttle: avoid duplicate events within 3 seconds (e.g., clicking Drawer CTA then page loading)
  const now = Date.now();
  if (now - lastBeginCheckoutTs < 3000) return;
  lastBeginCheckoutTs = now;

  trackGAEvent("begin_checkout", {
    currency: String(cartItems[0]?.currency || "USD"),
    value: safeNumber(totalValue),
    items: cartItems.map(mapCartItem)
  });
}

export function trackPurchase(orderData) {
  if (!orderData) return;

  const transactionId = String(orderData.orderId || orderData.orderNumber || orderData._id || "");
  if (!transactionId) return;

  // Deduplication: prevent duplicate purchase tracking on page refresh or back/forward navigation
  try {
    const dedupeKey = `pairo_ga_purchase_${transactionId}`;
    if (sessionStorage.getItem(dedupeKey)) {
      return;
    }
    sessionStorage.setItem(dedupeKey, "1");
  } catch {
    // Storage access unavailable
  }

  const items = Array.isArray(orderData.items) ? orderData.items : [];
  const total = safeNumber(
    orderData?.financials?.total ??
    orderData?.totalAmount ??
    orderData?.total
  );

  const currency = String(orderData?.financials?.currency || orderData?.currency || "USD");

  trackGAEvent("purchase", {
    transaction_id: transactionId,
    value: total,
    currency,
    items: items.map((item) => ({
      item_id: productItemId(item),
      item_name: String(item.name || item.title || "Product"),
      price: safeNumber(item.priceAtPurchase ?? item.price),
      quantity: Math.max(1, safeNumber(item.quantity, 1)),
      item_brand: storeBrand,
      item_category: productCategory(item),
      item_variant: item.selectedVariant?.title || (item.selectedVariant?.options ? Object.values(item.selectedVariant.options).join(" / ") : undefined)
    }))
  });
}

// ── Full-funnel events ──────────────────────────────────────────────

// view_item — product detail page view
export function trackViewItem(product) {
  if (!product) return;
  const price = safeNumber(product.price ?? product.priceAtPurchase);
  trackGAEvent("view_item", {
    currency: String(product.currency || "USD"),
    value: price,
    items: [{
      item_id: productItemId(product),
      item_name: String(product.title || product.name || product.item_name || "Product"),
      price,
      quantity: 1,
      item_brand: storeBrand,
      item_category: productCategory(product),
      item_variant: [product.selectedSize, product.selectedColor].filter(Boolean).join(" / ") || product.selectedVariant?.title || undefined
    }]
  });
}

// view_item_list — a list/grid of products was shown (e.g. shop / category page)
export function trackViewItemList(products = [], listName = "Product List") {
  if (!Array.isArray(products) || products.length === 0) return;
  trackGAEvent("view_item_list", {
    item_list_name: String(listName),
    items: products.slice(0, 50).map((p, index) => ({
      item_id: productItemId(p),
      item_name: String(p.title || p.name || "Product"),
      price: safeNumber(p.price),
      index,
      item_list_name: String(listName)
    }))
  });
}

// select_item — a product was clicked within a list
export function trackSelectItem(product, listName = "Product List") {
  if (!product) return;
  trackGAEvent("select_item", {
    item_list_name: String(listName),
    items: [{
      item_id: productItemId(product),
      item_name: String(product.title || product.name || "Product"),
      price: safeNumber(product.price),
      item_list_name: String(listName)
    }]
  });
}

// view_cart — the cart was viewed (cart page / drawer opened)
export function trackViewCart(cartItems = [], totalValue = 0) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) return;
  trackGAEvent("view_cart", {
    currency: String(cartItems[0]?.currency || "USD"),
    value: safeNumber(totalValue),
    items: cartItems.map(mapCartItem)
  });
}

// remove_from_cart — an item (or units of it) was removed
export function trackRemoveFromCart(item) {
  if (!item) return;
  const price = safeNumber(item.price ?? item.priceAtPurchase);
  const quantity = Math.max(1, safeNumber(item.quantity, 1));
  trackGAEvent("remove_from_cart", {
    currency: String(item.currency || "USD"),
    value: price * quantity,
    items: [mapCartItem(item)]
  });
}

// add_shipping_info — a shipping method was chosen during checkout
export function trackAddShippingInfo(cartItems = [], totalValue = 0, shippingTier = undefined) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) return;
  trackGAEvent("add_shipping_info", {
    currency: String(cartItems[0]?.currency || "USD"),
    value: safeNumber(totalValue),
    shipping_tier: shippingTier ? String(shippingTier) : undefined,
    items: cartItems.map(mapCartItem)
  });
}

// add_payment_info — payment details were provided during checkout
export function trackAddPaymentInfo(cartItems = [], totalValue = 0, paymentType = undefined) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) return;
  trackGAEvent("add_payment_info", {
    currency: String(cartItems[0]?.currency || "USD"),
    value: safeNumber(totalValue),
    payment_type: paymentType ? String(paymentType) : undefined,
    items: cartItems.map(mapCartItem)
  });
}
