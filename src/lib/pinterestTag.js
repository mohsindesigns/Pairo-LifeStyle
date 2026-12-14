/**
 * Browser side of Pinterest conversion tracking: who the shopper is (Enhanced Match) and the server copy of cart events.
 * Works only while the Pinterest tag is active (Admin › Settings › Scripts), and never for a shopper who declined cookies.
 * Customer details are hashed by our server (/api/pinterest/match); this file only ever hands hashes to Pinterest.
 */
import { CONSENT_COOKIE, COOKIE_MAX_AGE, MATCH_COOKIE, XID_COOKIE, parseMatch, validXid } from "@/lib/pinterestCookies";

const VISITOR_KEY = "pairo_vid"; // siteAnalytics' visitor id

const PAGE_VISIT_DELAY_MS = 1000;

let sentIdentity = "";
let lastContact = "";
let visitTimer = null;
let visitedPath = "";

/** A unique id per event, so Pinterest can tell the browser and server copies of one event from two events. */
export const newPinterestEventId = () => `evt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const tagActive = () => typeof window !== "undefined" && typeof window.pintrk === "function";

function readCookie(name) {
  if (typeof document === "undefined") return "";
  const row = String(document.cookie || "").split("; ").find((c) => c.startsWith(`${name}=`));
  return row ? decodeURIComponent(row.slice(name.length + 1)) : "";
}

function writeCookie(name, value, maxAge = COOKIE_MAX_AGE) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function consentChoice() {
  try { return localStorage.getItem(CONSENT_COOKIE) || ""; } catch { return ""; }
}

/** The cookie banner's choice, also kept as a cookie so the server can respect it for the events it sends. */
export function applyPinterestConsent() {
  const choice = consentChoice();
  if (!choice) return;
  if (readCookie(CONSENT_COOKIE) !== choice) writeCookie(CONSENT_COOKIE, choice);
  if (choice === "declined") {
    writeCookie(XID_COOKIE, "", 0);
    writeCookie(MATCH_COOKIE, "", 0);
    sentIdentity = "";
    lastContact = "";
  }
  // The tag's own switch: after "false" it sends nothing and drops its cookies.
  if (tagActive()) window.pintrk("setConsent", choice !== "declined");
}

/** Tells the tag who the shopper is, before an event that should carry it. Repeats only when something changed. */
function syncIdentity() {
  let xid = validXid(readCookie(XID_COOKIE));
  if (!xid) {
    let visitor = "";
    try { visitor = localStorage.getItem(VISITOR_KEY) || ""; } catch {}
    xid = validXid(visitor) || validXid(globalThis.crypto?.randomUUID?.());
    if (!xid) return;
    writeCookie(XID_COOKIE, xid);
  }
  const identity = { external_id: xid, ...parseMatch(readCookie(MATCH_COOKIE)) };
  const key = JSON.stringify(identity);
  if (key === sentIdentity) return;
  sentIdentity = key;
  window.pintrk("set", identity);
}

/** pintrk('track') with the shopper's identity set first. */
export function pinTrack(event, data) {
  if (!tagActive() || consentChoice() === "declined") return;
  try { syncIdentity(); } catch {}
  window.pintrk("track", event, data);
}

/**
 * PageVisit, which the base tag does not send (its pintrk('page') is the separate "init" event). Pinterest's verified
 * merchant program requires it. `product` is the event data of a product page.
 */
export function reportPageVisit(product = {}) {
  clearTimeout(visitTimer);
  visitedPath = window.location.pathname;
  pinTrack("pagevisit", { event_id: newPinterestEventId(), ...product });
}

/** Reports the page the shopper just opened, unless that page reports itself with its product in the meantime. */
export function schedulePageVisit() {
  clearTimeout(visitTimer);
  const path = window.location.pathname;
  visitTimer = setTimeout(() => {
    if (visitedPath !== path) reportPageVisit();
  }, PAGE_VISIT_DELAY_MS);
}

/** Someone joined the email list: remembered first, so the event carries their (hashed) email. */
export async function reportLead(contact) {
  await rememberShopper(contact);
  pinTrack("lead", { event_id: newPinterestEventId(), lead_type: "Newsletter" });
}

/** The same cart event through our server (Conversions API): it still counts when the browser blocks Pinterest. */
export function sendServerCopy(event, eventId, params) {
  if (!tagActive() || consentChoice() === "declined") return;
  fetch("/api/pinterest/event", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      event,
      eventId,
      value: params.value,
      currency: params.currency,
      path: window.location.pathname,
      items: (params.items || []).map((i) => ({ id: i.item_id, name: i.item_name, price: i.price, quantity: i.quantity })),
    }),
  }).catch(() => {});
}

/**
 * The shopper gave us contact details (checkout, sign-up form, newsletter) or signed in: remember them, hashed, for the
 * events that follow. Call with no contact to pick up a signed-in customer's account.
 */
export async function rememberShopper(contact = {}) {
  if (!tagActive() || consentChoice() === "declined") return;
  const given = Object.fromEntries(Object.entries(contact).filter(([, v]) => typeof v === "string" && v.trim()));
  const key = JSON.stringify(given);
  if (key !== "{}" && key === lastContact) return;
  lastContact = key;
  try {
    syncIdentity();
    await fetch("/api/pinterest/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      signal: AbortSignal.timeout(4000), // the event that waits for this must still go out
      body: JSON.stringify({ contact: given }),
    });
    // The answer is the cookies it set. The shopper may have declined while it was on its way.
    if (consentChoice() === "declined") applyPinterestConsent();
    else syncIdentity();
  } catch {
    lastContact = "";
  }
}
