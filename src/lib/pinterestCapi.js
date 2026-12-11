import crypto from "crypto";
import { Country, State } from "country-state-city";
import { COUNTRIES } from "@/lib/countries";

const PINTEREST_API = "https://api.pinterest.com/v5";

// Pinterest requires customer data to be normalized, then SHA-256 hashed (hex), each value in an array.
// https://help.pinterest.com/en/business/article/conversions-api-data-requirements
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const hashed = (value) => (value ? [sha256(value)] : undefined);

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
 * The user_data of a Pinterest conversion for an order: email, phone, first and last name, city, state, ZIP, country
 * and external ID, each normalized and hashed; the client IP and user agent as they are (Pinterest wants those raw).
 */
export function buildPinterestUserData(order, { clientIp = null, clientUserAgent = null } = {}) {
  const a = order?.shippingAddress || {};
  const iso = countryIsoCode(a.country);
  const [first = "", ...rest] = String(a.fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const email = lower(order?.customer?.email);
  // A stable id for the buyer: their account, or for a guest their email (the same person across orders).
  const externalId = order?.customer?.userId ? String(order.customer.userId) : email;

  const userData = {
    em: hashed(email),
    ph: hashed(phoneDigits(a.phone, iso)),
    fn: hashed(lower(first)),
    ln: hashed(lower(rest.join(" "))),
    ct: hashed(compact(a.city)),
    st: hashed(stateCode(a.state, iso)),
    zp: hashed(zipCode(a.zip, iso)),
    country: hashed(iso.toLowerCase()),
    external_id: hashed(externalId),
  };
  const ip = clientIp && clientIp !== "unknown" ? String(clientIp).split(",")[0].trim() : null;
  if (ip) userData.client_ip_address = ip;
  if (clientUserAgent) userData.client_user_agent = String(clientUserAgent);
  return Object.fromEntries(Object.entries(userData).filter(([, v]) => v !== undefined));
}

/**
 * Sends a server-side "checkout" (purchase) conversion to the Pinterest Conversions API.
 *
 * Triggered from the backend order-creation flow (checkoutFulfillment) rather than a
 * frontend-callable route, so the access token never reaches the browser. Fire-and-forget:
 * it never throws, and no-ops when PINTEREST_ACCESS_TOKEN / PINTEREST_AD_ACCOUNT_ID aren't
 * set — so it's safely opt-in via env and can't break checkout.
 *
 * The event_id matches the client pixel's checkout event_id (`checkout_<orderNumber>`), so
 * Pinterest de-duplicates the browser-pixel event and this server event into ONE conversion
 * instead of counting the purchase twice.
 *
 * Configure in .env.local (never commit these):
 *   PINTEREST_ACCESS_TOKEN=pina_...        (rotate if it was ever exposed)
 *   PINTEREST_AD_ACCOUNT_ID=549770680397
 */
export async function sendPinterestPurchaseEvent(order, { clientIp = null, clientUserAgent = null } = {}) {
  try {
    const token = process.env.PINTEREST_ACCESS_TOKEN;
    const adAccountId = process.env.PINTEREST_AD_ACCOUNT_ID;
    if (!token || !adAccountId || !order) return;

    const items = Array.isArray(order.items) ? order.items : [];
    const numItems = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0) || 1;
    const contentIds = items.map((i) => String(i.sku || i.productId || "")).filter(Boolean);

    const userData = buildPinterestUserData(order, { clientIp, clientUserAgent });

    const body = {
      data: [
        {
          event_name: "checkout",
          action_source: "web",
          event_time: Math.floor(Date.now() / 1000),
          event_id: `checkout_${order.orderNumber}`,
          user_data: userData,
          custom_data: {
            currency: String(order.financials?.currency || "USD"),
            value: String(order.financials?.total ?? 0),
            content_ids: contentIds,
            num_items: numItems,
            order_id: String(order.orderNumber || ""),
          },
        },
      ],
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${PINTEREST_API}/ad_accounts/${adAccountId}/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`[PinterestCAPI] checkout event failed (${res.status}): ${errText}`);
    }
  } catch (err) {
    // Analytics must never break order creation.
    console.error("[PinterestCAPI] Error sending checkout event:", err.message);
  }
}
