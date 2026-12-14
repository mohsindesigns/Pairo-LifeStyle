import crypto from "crypto";
import { Country, State } from "country-state-city";
import { COUNTRIES } from "@/lib/countries";
import { CONSENT_COOKIE, MATCH_COOKIE, XID_COOKIE, parseMatch, validXid } from "@/lib/pinterestCookies";
import Product from "@/models/Product";
import SiteConfig from "@/models/SiteConfig";
import "@/models/Category";

const PINTEREST_API = "https://api.pinterest.com/v5";

// Pinterest requires customer data to be normalized, then SHA-256 hashed (hex), each value in an array.
// https://help.pinterest.com/en/business/article/conversions-api-data-requirements
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const withoutEmpty = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ""));

const lower = (value) => String(value ?? "").normalize("NFKC").trim().toLowerCase();
/** Lowercase letters and digits only (city, state, ZIP): no spaces or punctuation. */
const compact = (value) => lower(value).replace(/[^\p{L}\p{N}]/gu, "");

let countryIndex = null;
/** The ISO 3166-1 alpha-2 code of a country as checkout stores it ("United Kingdom" → "GB"); "" if unknown. */
export function countryIsoCode(name) {
  const raw = String(name ?? "").trim();
  if (!raw) return "";
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  if (!countryIndex) {
    countryIndex = new Map();
    Country.getAllCountries().forEach((c) => countryIndex.set(c.name.toLowerCase(), c.isoCode));
    COUNTRIES.forEach((c) => countryIndex.set(c.name.toLowerCase(), c.code));
  }
  return countryIndex.get(raw.toLowerCase()) || "";
}

/** A state as its 2-letter code where the country has one ("California" → "ca"), else the name compacted. */
function stateCode(state, iso) {
  const raw = String(state ?? "").trim();
  if (!raw) return "";
  if (iso) {
    const match = State.getStatesOfCountry(iso).find((s) => s.name.toLowerCase() === raw.toLowerCase() || s.isoCode.toLowerCase() === raw.toLowerCase());
    if (match && /^[A-Za-z0-9]{1,3}$/.test(match.isoCode)) return match.isoCode.toLowerCase();
  }
  return compact(raw);
}

/**
 * A phone number as Pinterest wants it: digits only, with the country calling code. A number typed without one
 * ("0300 1234567" in Pakistan) gets the country's code in place of the leading trunk 0.
 */
function phoneDigits(phone, iso) {
  const raw = String(phone ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  const code = iso ? String(Country.getCountryByCode(iso)?.phonecode || "").replace(/\D/g, "") : "";
  if (!code) return digits;
  digits = digits.replace(/^0+/, "");
  return digits.startsWith(code) && digits.length > 10 ? digits : `${code}${digits}`;
}

/** A US ZIP is its first 5 digits; elsewhere the postcode compacted ("SW1A 2AA" → "sw1a2aa"). */
function zipCode(zip, iso) {
  const z = compact(zip);
  return iso === "US" ? z.replace(/\D/g, "").slice(0, 5) : z;
}

/**
 * A shopper's contact details as Pinterest wants them, each normalized then SHA-256 hashed: { em, ph, fn, ln, ct, st, zp,
 * country }. Details the shopper didn't give are left out (an empty value is never hashed).
 */
export function hashCustomerData({ email, phone, firstName, lastName, city, state, zip, country } = {}) {
  const iso = countryIsoCode(country);
  const normalized = {
    em: lower(email),
    ph: phoneDigits(phone, iso),
    fn: lower(firstName),
    ln: lower(lastName),
    ct: compact(city),
    st: stateCode(state, iso),
    zp: zipCode(zip, iso),
    country: iso.toLowerCase(),
  };
  return Object.fromEntries(Object.entries(withoutEmpty(normalized)).map(([key, value]) => [key, sha256(value)]));
}

/** First word and the rest of a full name. */
export function splitName(fullName) {
  const [firstName = "", ...rest] = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName, lastName: rest.join(" ") };
}

/** user_data for an event: hashes in arrays, the client IP, user agent and Pinterest click id as they are (Pinterest wants those raw). */
function buildUserData(match, { externalId = "", clientIp = null, clientUserAgent = null, clickId = null } = {}) {
  const ip = clientIp && clientIp !== "unknown" ? String(clientIp).split(",")[0].trim() : null;
  return withoutEmpty({
    ...Object.fromEntries(Object.entries(match).map(([key, hash]) => [key, [hash]])),
    external_id: externalId ? [sha256(lower(externalId))] : undefined,
    client_ip_address: ip,
    client_user_agent: clientUserAgent ? String(clientUserAgent) : undefined,
    click_id: clickId || undefined,
  });
}

/**
 * The user_data of a Pinterest conversion for an order: email, phone, first and last name, city, state, ZIP, country
 * and external ID. externalId is the id the browser tag uses for this shopper (pinterestRequestContext); without one it is
 * the buyer's account, or a guest's email.
 */
export function buildPinterestUserData(order, { externalId = "", ...client } = {}) {
  const a = order?.shippingAddress || {};
  const email = order?.customer?.email;
  const match = hashCustomerData({ email, phone: a.phone, ...splitName(a.fullName), city: a.city, state: a.state, zip: a.zip, country: a.country });
  return buildUserData(match, { ...client, externalId: externalId || order?.customer?.userId || email || "" });
}

/**
 * What a shopper's own request says about them for Pinterest: their id, the id of the Pinterest ad click, and whether they
 * declined cookies. Saved with a card checkout, whose order is created later by a request from Stripe.
 */
export function pinterestRequestContext(req) {
  const cookie = (name) => req?.cookies?.get?.(name)?.value || "";
  return {
    externalId: validXid(cookie(XID_COOKIE)),
    clickId: /^[\w.~=-]{4,512}$/.test(cookie("_epik")) ? cookie("_epik") : "",
    declined: cookie(CONSENT_COOKIE) === "declined",
  };
}

/** The hashed details this shopper gave us before (their match cookie). */
export const pinterestMatchFromRequest = (req) => parseMatch(req?.cookies?.get?.(MATCH_COOKIE)?.value);

/** Name, brand and category of products as the catalog feed lists them (src/app/feed.xml), by product id. */
async function catalogDetails(ids) {
  const valid = [...new Set(ids.map(String))].filter((id) => /^[a-f0-9]{24}$/i.test(id));
  if (!valid.length) return new Map();
  const [products, config] = await Promise.all([
    Product.find({ _id: { $in: valid } }).select("name primaryCategory categories").populate("primaryCategory", "name").populate("categories", "name").lean(),
    SiteConfig.findOne({}).select("siteName").lean(),
  ]);
  return new Map(products.map((p) => [String(p._id), {
    name: p.name || "",
    brand: config?.siteName || "PAIRO",
    category: p.primaryCategory?.name || p.categories?.find((c) => c?.name)?.name || "",
  }]));
}

/** custom_data's product fields. Product ids are database ids: the <g:id> of the catalog feed and the browser tag's product_id. */
function productData(lines, catalog) {
  const contents = lines.map((line) => {
    const details = catalog.get(line.id) || {};
    return withoutEmpty({
      id: line.id,
      item_name: details.name || line.name,
      item_brand: details.brand,
      item_category: details.category,
      item_price: String(line.price),
      quantity: line.quantity,
    });
  });
  return withoutEmpty({
    content_ids: lines.map((line) => line.id),
    content_name: contents.length === 1 ? contents[0].item_name : undefined,
    content_brand: contents.find((c) => c.item_brand)?.item_brand,
    content_category: contents.find((c) => c.item_category)?.item_category,
    contents,
    num_items: lines.reduce((sum, line) => sum + line.quantity, 0) || 1,
  });
}

const toLine = (id, name, price, quantity) => ({
  id: String(id || ""),
  name: String(name || ""),
  price: Number(price) || 0,
  quantity: Math.max(1, Math.round(Number(quantity)) || 1),
});

const siteUrl = (path) => {
  try { return new URL(String(path || "/"), process.env.NEXTAUTH_URL || "https://pairolifestyle.com"); } catch { return null; }
};

/** Posts one event to the Conversions API. Never throws; does nothing until PINTEREST_ACCESS_TOKEN / PINTEREST_AD_ACCOUNT_ID are set. */
async function postEvent(event) {
  const token = process.env.PINTEREST_ACCESS_TOKEN;
  const adAccountId = process.env.PINTEREST_AD_ACCOUNT_ID;
  if (!token || !adAccountId) return;
  const res = await fetch(`${PINTEREST_API}/ad_accounts/${adAccountId}/events`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ data: [{ action_source: "web", event_time: Math.floor(Date.now() / 1000), ...event }] }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(`[PinterestCAPI] ${event.event_name} event failed (${res.status}): ${errText}`);
  }
}

// Our event names → the Conversions API's. The browser tag sends the same moments as "addtocart" and "initiatecheckout".
export const CART_EVENTS = { add_to_cart: "add_to_cart", begin_checkout: "initiate_checkout" };

/**
 * Sends an add-to-cart or checkout-started event the browser reported (/api/pinterest/event). eventId is the id the
 * browser tag used for the same event, so Pinterest counts the two as one. Returns false when nothing in it is a product
 * of ours (the endpoint is public). Never throws.
 */
export async function sendPinterestCartEvent(name, { eventId, items, value, currency, path }, { match = {}, ...client } = {}) {
  try {
    const eventName = CART_EVENTS[name];
    if (!eventName) return false;
    const lines = items.map((i) => toLine(i.id, i.name, i.price, i.quantity));
    const catalog = await catalogDetails(lines.map((l) => l.id));
    const known = lines.filter((l) => catalog.has(l.id));
    if (!known.length) return false;
    const url = siteUrl(path);
    await postEvent(withoutEmpty({
      event_name: eventName,
      event_id: eventId,
      // Without the query string: it can hold private keys (order links, sign-in tokens).
      event_source_url: url ? `${url.origin}${url.pathname}` : undefined,
      user_data: buildUserData(match, client),
      custom_data: { currency, value: String(value), ...productData(known, catalog) },
    }));
    return true;
  } catch (err) {
    console.error(`[PinterestCAPI] Error sending ${name} event:`, err.message);
    return true;
  }
}

/**
 * Sends a server-side "checkout" (purchase) conversion to the Pinterest Conversions API.
 *
 * Triggered from the backend order-creation flow (checkoutFulfillment) rather than a
 * frontend-callable route, so the access token never reaches the browser. Fire-and-forget:
 * it never throws, and no-ops when PINTEREST_ACCESS_TOKEN / PINTEREST_AD_ACCOUNT_ID aren't
 * set — so it's safely opt-in via env and can't break checkout. A buyer who declined cookies is not sent.
 *
 * The event_id matches the client pixel's checkout event_id (`checkout_<orderNumber>`), so
 * Pinterest de-duplicates the browser-pixel event and this server event into ONE conversion
 * instead of counting the purchase twice.
 *
 * Configure in .env.local (never commit these):
 *   PINTEREST_ACCESS_TOKEN=pina_...        (rotate if it was ever exposed)
 *   PINTEREST_AD_ACCOUNT_ID=549770680397
 */
export async function sendPinterestPurchaseEvent(order, { declined = false, ...client } = {}) {
  try {
    if (!order || declined || !process.env.PINTEREST_ACCESS_TOKEN || !process.env.PINTEREST_AD_ACCOUNT_ID) return;
    const lines = (Array.isArray(order.items) ? order.items : [])
      .map((i) => toLine(i.productId?._id || i.productId || i.sku, i.name, i.priceAtPurchase, i.quantity))
      .filter((l) => l.id);
    // Brand and category are extras: the sale is still sent when the products can't be read.
    const catalog = await catalogDetails(lines.map((l) => l.id)).catch(() => new Map());
    await postEvent({
      event_name: "checkout",
      event_id: `checkout_${order.orderNumber}`,
      event_source_url: siteUrl("/checkout/success")?.href,
      user_data: buildPinterestUserData(order, client),
      custom_data: {
        currency: String(order.financials?.currency || "USD"),
        value: String(order.financials?.total ?? 0),
        order_id: String(order.orderNumber || ""),
        ...productData(lines, catalog),
      },
    });
  } catch (err) {
    // Analytics must never break order creation.
    console.error("[PinterestCAPI] Error sending checkout event:", err.message);
  }
}
