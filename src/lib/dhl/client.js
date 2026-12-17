// Server only: DHL Express (MyDHL API) settings and requests. Request shapes live in ./payload.js (pure, tested).
// Credentials: Settings › Shipping › DHL Express (password encrypted at rest), else the DHL_* environment variables.
import crypto from "crypto";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import SiteConfig from "@/models/SiteConfig";
import Product from "@/models/Product";
import { encrypt, decrypt } from "@/lib/affiliate/encryption";
import {
  DHL_BASE_URLS,
  dhlErrorMessage,
  buildRateRequest,
  readRatesResponse,
  laterPickupTimes,
  withPlannedTime,
  isPickupDateUnavailable,
} from "./payload";
import { pickupDefaults } from "./pickup";

// DHL refuses a pickup date it doesn't collect on with error 996 (after the day's cut-off, a Sunday, a holiday), and
// nothing is created then. Each request is tried again for the following collection days, at most this many more times.
const LATER_PICKUP_TRIES = 3;

/** POSTs `body`, moving its planned time to the next collection days while DHL answers 996. Returns { data, body }. */
async function postWithLaterPickup(settings, path, body, timeoutMs) {
  const later = laterPickupTimes(body.plannedShippingDateAndTime, LATER_PICKUP_TRIES);
  let attempt = body;
  for (let i = 0; ; i++) {
    try {
      return { data: await dhlRequest(settings, { method: "POST", path, body: attempt, timeoutMs }), body: attempt };
    } catch (e) {
      if (!(e instanceof DhlError) || !isPickupDateUnavailable(e.body) || i >= later.length) throw e;
      attempt = withPlannedTime(body, later[i]);
    }
  }
}

export class DhlError extends Error {
  constructor(message, { status = 0, body = null } = {}) {
    super(message);
    this.name = "DhlError";
    this.status = status;
    this.body = body;
  }
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

/**
 * The DHL settings with the password decrypted. Each credential falls back to its environment variable
 * (DHL_API_USERNAME, DHL_API_PASSWORD, DHL_ACCOUNT_NUMBER, DHL_ENVIRONMENT) when the dashboard leaves it empty.
 * Never send this object to the browser: use publicDhlSettings().
 */
export async function getDhlSettings() {
  await dbConnect();
  const config = await SiteConfig.findOne({ key: "main" }).select("commerce.dhl").lean();
  const d = config?.commerce?.dhl || {};
  let password = "";
  if (d.passwordEnc) {
    try { password = decrypt(d.passwordEnc) || ""; } catch { password = ""; }
  }
  const envEnvironment = process.env.DHL_ENVIRONMENT === "production" ? "production" : "test";
  return {
    enabled: d.enabled === true,
    environment: d.environment === "production" || d.environment === "test" ? d.environment : envEnvironment,
    username: str(d.username) || str(process.env.DHL_API_USERNAME),
    password: password || str(process.env.DHL_API_PASSWORD),
    accountNumber: str(d.accountNumber) || str(process.env.DHL_ACCOUNT_NUMBER),
    productCodeInternational: str(d.productCodeInternational) || "P",
    productCodeDomestic: str(d.productCodeDomestic) || "N",
    incoterm: str(d.incoterm) || "DAP",
    contentsDescription: str(d.contentsDescription) || "Leather apparel",
    hsCode: str(d.hsCode),
    manufacturerCountry: str(d.manufacturerCountry) || "PK",
    shipper: {
      companyName: str(d.shipper?.companyName),
      fullName: str(d.shipper?.fullName),
      phone: str(d.shipper?.phone),
      email: str(d.shipper?.email),
      addressLine1: str(d.shipper?.addressLine1),
      addressLine2: str(d.shipper?.addressLine2),
      cityName: str(d.shipper?.cityName),
      postalCode: str(d.shipper?.postalCode),
      countryCode: (str(d.shipper?.countryCode) || "PK").toUpperCase(),
      registrationNumbers: (Array.isArray(d.shipper?.registrationNumbers) ? d.shipper.registrationNumbers : []).map((r) => ({
        typeCode: str(r?.typeCode).toUpperCase(),
        number: str(r?.number),
        issuerCountryCode: str(r?.issuerCountryCode).toUpperCase(),
      })),
    },
    // Courier pickup defaults (Settings › Shipping › DHL Express › Courier pickup).
    pickup: pickupDefaults(d.pickup),
    defaultPackage: {
      weight: Number(d.defaultPackage?.weight) || 2,
      length: Number(d.defaultPackage?.length) || 40,
      width: Number(d.defaultPackage?.width) || 30,
      height: Number(d.defaultPackage?.height) || 10,
    },
    lastTest: d.lastTest || null,
    // Where each credential came from, for the settings screen.
    sources: {
      username: str(d.username) ? "dashboard" : str(process.env.DHL_API_USERNAME) ? "env" : "",
      password: password ? "dashboard" : str(process.env.DHL_API_PASSWORD) ? "env" : "",
      accountNumber: str(d.accountNumber) ? "dashboard" : str(process.env.DHL_ACCOUNT_NUMBER) ? "env" : "",
    },
  };
}

/** The settings safe to send to the admin screen: no password, only whether one is set. */
export function publicDhlSettings(settings) {
  const { password, ...rest } = settings;
  return { ...rest, hasPassword: !!password };
}

/** The value to store in commerce.dhl.passwordEnc. */
export function encryptDhlPassword(password) {
  return password ? encrypt(String(password)) : "";
}

/**
 * One MyDHL API call. Returns the parsed JSON; throws DhlError with an admin-readable message.
 * opts: { method, path ("/shipments"), query (object), body (object), timeoutMs }
 */
export async function dhlRequest(settings, { method = "GET", path, query, body, timeoutMs = 45000 }) {
  if (!settings?.username || !settings?.password) {
    throw new DhlError("Add the DHL API username and password in Settings › Shipping › DHL Express.");
  }
  const base = DHL_BASE_URLS[settings.environment] || DHL_BASE_URLS.test;
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString()}` : "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${base}${path}${qs}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${settings.username}:${settings.password}`).toString("base64")}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
        "Message-Reference": crypto.randomUUID(),
        "Message-Reference-Date": new Date().toUTCString(),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (e) {
    throw new DhlError(e?.name === "AbortError" ? "DHL did not answer in time. Try again." : `Could not reach DHL: ${e?.message || "network error"}.`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new DhlError(dhlErrorMessage(res.status, data), { status: res.status, body: data });
  return data;
}

/**
 * Checks the settings against DHL: the credentials (address check, no account needed), then, with an account number,
 * a price quote from the shipper's city to London. Returns { ok, steps: [{ name, ok, message }], products }.
 */
export async function testDhlConnection(settings) {
  const steps = [];
  let products = [];
  try {
    await dhlRequest(settings, { path: "/address-validate", query: { type: "delivery", countryCode: "GB", postalCode: "SW1A 1AA", cityName: "London" } });
    steps.push({ name: "credentials", ok: true, message: `Username and password accepted (${settings.environment === "production" ? "Live" : "Test"} environment).` });
  } catch (e) {
    steps.push({ name: "credentials", ok: false, message: e.message });
    return { ok: false, steps, products };
  }
  if (!settings.accountNumber) {
    steps.push({ name: "account", ok: false, message: "Add your DHL account number to get prices and create shipments." });
    return { ok: false, steps, products };
  }
  if (!settings.shipper?.cityName) {
    steps.push({ name: "account", ok: false, message: "Fill in your shipping-from city to check the account with a price quote." });
    return { ok: false, steps, products };
  }
  try {
    const body = buildRateRequest({
      settings,
      receiver: { countryCode: "GB", cityName: "London", postalCode: "SW1A 1AA" },
      packages: [settings.defaultPackage],
    });
    products = readRatesResponse((await postWithLaterPickup(settings, "/rates", body)).data);
    steps.push({ name: "account", ok: true, message: products.length ? `Account ${settings.accountNumber} works: ${products.length} DHL service${products.length === 1 ? "" : "s"} available to London.` : `Account ${settings.accountNumber} accepted, but DHL offered no service to London.` });
  } catch (e) {
    steps.push({ name: "account", ok: false, message: e.message });
    return { ok: false, steps, products };
  }
  return { ok: true, steps, products };
}

export async function getDhlRates(settings, { receiver, packages, plannedDate }) {
  const body = buildRateRequest({ settings, receiver, packages, plannedDate });
  return readRatesResponse((await postWithLaterPickup(settings, "/rates", body)).data);
}

/**
 * Sends a body built by buildShipmentRequest(). Returns { response: DHL's raw response (read it with
 * readShipmentResponse), plannedShippingDateAndTime: the time actually booked (later than requested when DHL doesn't
 * collect on the requested day) }.
 */
export async function createDhlShipment(settings, request) {
  const { data, body } = await postWithLaterPickup(settings, "/shipments", request, 60000);
  return { response: data, plannedShippingDateAndTime: body.plannedShippingDateAndTime };
}

/** Books a courier pickup (body from buildPickupRequest). Returns DHL's answer: read it with readPickupResponse. */
export async function bookDhlPickup(settings, body) {
  return dhlRequest(settings, { method: "POST", path: "/pickups", body, timeoutMs: 60000 });
}

/** Changes a booked pickup (body from buildPickupUpdate). */
export async function updateDhlPickup(settings, confirmationNumber, body) {
  return dhlRequest(settings, { method: "PATCH", path: `/pickups/${encodeURIComponent(String(confirmationNumber))}`, body, timeoutMs: 60000 });
}

/** Cancels a booked pickup. DHL wants who asks and why. */
export async function cancelDhlPickup(settings, confirmationNumber, { requestorName, reason }) {
  return dhlRequest(settings, {
    method: "DELETE",
    path: `/pickups/${encodeURIComponent(String(confirmationNumber))}`,
    query: { requestorName: String(requestorName || "Store staff").slice(0, 35), reason: String(reason || "not needed").slice(0, 100) },
  });
}

export async function trackDhlShipment(settings, trackingNumber) {
  return dhlRequest(settings, {
    path: `/shipments/${encodeURIComponent(String(trackingNumber))}/tracking`,
    query: { trackingView: "all-checkpoints", levelOfDetail: "all" },
  });
}

/**
 * The customs details (Product.customs) of the products on an order, keyed by product id, for each customs line's
 * HS code. Trashed products count too: the order still ships what was bought.
 */
export async function getProductCustoms(order) {
  const ids = [...new Set((order?.items || []).map((it) => (it?.productId ? String(it.productId) : "")).filter((id) => mongoose.isValidObjectId(id)))];
  if (ids.length === 0) return {};
  await dbConnect();
  const products = await Product.find({ _id: { $in: ids } }).select("customs").lean();
  return Object.fromEntries(products.map((p) => [String(p._id), p.customs || {}]));
}

let countryIndex = null;
/** The ISO 3166-1 alpha-2 code of a country name as the checkout stores it ("United Kingdom" → "GB"); "" if unknown. */
export async function resolveCountryCode(name) {
  const raw = str(name);
  if (!raw) return "";
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  if (!countryIndex) {
    countryIndex = new Map();
    const { COUNTRIES } = await import("@/lib/countries");
    COUNTRIES.forEach((c) => countryIndex.set(c.name.toLowerCase(), c.code));
    const { Country } = await import("country-state-city");
    Country.getAllCountries().forEach((c) => countryIndex.set(c.name.toLowerCase(), c.isoCode));
  }
  return countryIndex.get(raw.toLowerCase()) || "";
}
