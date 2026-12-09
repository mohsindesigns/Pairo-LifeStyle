// Display rules of sign-up forms: which form may open on which page, for whom, how often, and
// which one wins when several could. Pure functions (no DOM, no storage): the storefront host
// gathers the visitor's context and passes it in, so every rule is testable on its own.
// Client-safe.

import { isPopupAllowedOnPath, normalizePopupPath } from "@/lib/popup-pages";
import { FLOATING_TYPES, parseUtmRule } from "./defaults";

/** Pages a sign-up form never shows on, whatever its rules say. */
const NEVER_PREFIXES = ["/checkout", "/admin", "/admin-login", "/profile", "/account", "/affiliate", "/affiliate-login"];

export function isNeverShownPath(pathname) {
  const p = normalizePopupPath(pathname || "");
  if (!p) return true;
  return NEVER_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

/** Where: every page / only these / every page except these (paths like "/blog/*"). */
export function pageAllows(form, pathname) {
  if (isNeverShownPath(pathname)) return false;
  const pages = form?.rules?.pages || {};
  return isPopupAllowedOnPath(pathname, pages.mode, pages.paths || []);
}

/** "desktop" | "tablet" | "mobile" from the viewport width. */
export function deviceFromWidth(width) {
  const w = Number(width) || 1280;
  if (w < 768) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

/** The run window (start/end dates). */
export function scheduleAllows(form, now = new Date()) {
  const r = form?.rules || {};
  const t = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (r.startAt && new Date(r.startAt).getTime() > t) return false;
  if (r.endAt && new Date(r.endAt).getTime() < t) return false;
  return true;
}

/**
 * Who. ctx: { device, returning (bool), subscribed (bool, this browser signed up before),
 * customerOptedIn (bool, signed-in customer with marketingOptIn), utm ({ utm_source: "x" }),
 * country ("GB" or "") }.
 */
export function audienceAllows(form, ctx = {}) {
  const a = form?.rules?.audience || {};
  if (a.visitors === "new" && ctx.returning) return false;
  if (a.visitors === "returning" && !ctx.returning) return false;
  // Announcements are not sign-ups: being subscribed is no reason to hide them.
  const isSignup = form?.kind !== "announcement";
  if (isSignup && a.hideSubscribed && ctx.subscribed) return false;
  if (isSignup && a.hideOptedInCustomers && ctx.customerOptedIn) return false;
  // No device ticked: nobody sees it (what the editor says under Devices).
  if (Array.isArray(a.devices) && ctx.device && !a.devices.includes(ctx.device)) return false;
  const utm = parseUtmRule(a.utm);
  if (utm) {
    const have = String(ctx.utm?.[utm.key] || "").trim().toLowerCase();
    if (have !== utm.value) return false;
  }
  const countries = Array.isArray(a.countries) ? a.countries : [];
  if (a.countryMode === "include" && countries.length) {
    if (!ctx.country || !countries.includes(String(ctx.country).toUpperCase())) return false;
  }
  if (a.countryMode === "exclude" && countries.length && ctx.country && countries.includes(String(ctx.country).toUpperCase())) return false;
  return true;
}

/** Whether the visitor context must be asked from the server (country, signed-in opt-in). */
export function needsServerContext(forms) {
  return (forms || []).some((f) => {
    const a = f?.rules?.audience || {};
    return (a.countryMode && a.countryMode !== "all" && a.countries?.length) || a.hideOptedInCustomers;
  });
}

/**
 * How often. memory: { shownThisSession (bool), lastShownAt (ms), closedAt (ms), submitted (bool) }
 * from this browser's storage for this form.
 */
export function frequencyAllows(form, memory = {}, now = Date.now()) {
  const f = form?.rules?.frequency || {};
  const DAY = 86_400_000;
  if (memory.submitted && form?.kind !== "announcement") return false;
  if (f.afterCloseDays > 0 && memory.closedAt && now - memory.closedAt < f.afterCloseDays * DAY) return false;
  if (f.mode === "always") return true;
  if (f.mode === "days") {
    if (memory.lastShownAt && now - memory.lastShownAt < Math.max(1, Number(f.everyDays) || 1) * DAY) return false;
    return true;
  }
  // once per visit
  return !memory.shownThisSession;
}

/** Every check except the trigger itself. */
export function formEligible(form, ctx = {}, memory = {}) {
  if (!form || form.status !== "live") return false;
  if (!FLOATING_TYPES.includes(form.type)) return false;
  return pageAllows(form, ctx.pathname) && scheduleAllows(form, ctx.now ? new Date(ctx.now) : new Date()) && audienceAllows(form, ctx) && frequencyAllows(form, memory, ctx.now || Date.now());
}

const savedAt = (f) => {
  const t = Date.parse(f?.updatedAt || "");
  return Number.isFinite(t) ? t : 0;
};
// Highest priority first. On a tie the most recently saved form wins, so a popup just published is
// not hidden behind an older live one with the same (default) number.
const byPriority = (a, b) =>
  (Number(b?.rules?.priority) || 0) - (Number(a?.rules?.priority) || 0) || savedAt(b) - savedAt(a) || String(a._id).localeCompare(String(b._id));

/**
 * The forms to arm on this page: at most one popup or slide-in (highest priority wins, then the most
 * recently saved; forms opened only by a #join link are armed alongside, as they never open by
 * themselves) and at most one top bar. memoryOf(form) returns that form's storage memory.
 * @returns {{ overlay: object|null, topbar: object|null, clickOnly: object[] }}
 */
export function pickFormsForPage(forms, ctx = {}, memoryOf = () => ({})) {
  const eligible = (forms || []).filter((f) => formEligible(f, ctx, memoryOf(f))).sort(byPriority);
  const overlays = eligible.filter((f) => f.type === "popup" || f.type === "slidein");
  const auto = overlays.filter((f) => f.rules?.trigger?.type !== "click");
  const clickOnly = overlays.filter((f) => f.rules?.trigger?.type === "click");
  return {
    overlay: auto[0] || null,
    topbar: eligible.find((f) => f.type === "topbar") || null,
    clickOnly,
  };
}

/** utm_* parameters of a query string. */
export function utmFromSearch(search) {
  const out = {};
  try {
    const sp = new URLSearchParams(String(search || "").replace(/^\?/, ""));
    for (const [k, v] of sp.entries()) {
      const key = k.toLowerCase();
      if (key.startsWith("utm_") && v) out[key] = String(v).slice(0, 100);
    }
  } catch {
    // malformed query: no utm
  }
  return out;
}

// ── plain-English summary ──────────────────────────────────────────────────────────────────────

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function listText(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** One sentence describing the rules, shown under the display-rules tab and on the list page. */
export function describeRules(form) {
  const r = form?.rules || {};
  const type = form?.type || "popup";
  if (type === "footer") return "Shown in the footer's newsletter column where this form is picked (Settings › General › Footer).";
  if (type === "section") return "Shown wherever it is added to a page with the page builder.";
  const label = type === "topbar" ? "Top bar" : type === "slidein" ? "Slide-in" : "Popup";
  if (Array.isArray(r.audience?.devices) && r.audience.devices.length === 0) return `${label} shows to nobody: no device is ticked under Who.`;

  const parts = [];
  const pages = r.pages || {};
  const paths = pages.paths || [];
  if (pages.mode === "include") parts.push(paths.length ? `on ${listText(paths.slice(0, 3))}${paths.length > 3 ? ` and ${paths.length - 3} more` : ""}` : "on no pages yet");
  else if (pages.mode === "exclude" && paths.length) parts.push(`on every page except ${listText(paths.slice(0, 3))}${paths.length > 3 ? ` and ${paths.length - 3} more` : ""}`);
  else parts.push("on every page");

  const t = r.trigger || {};
  const when = {
    delay: Number(t.delaySeconds) > 0 ? `after ${plural(Number(t.delaySeconds), "second")}` : "straight away",
    scroll: `after scrolling ${Number(t.scrollPercent) || 50}% of the page`,
    exit: "when they move to leave the page (desktop)",
    pageviews: `after they have viewed ${plural(Number(t.pageViews) || 2, "page")}`,
    click: "only when a link to #join is clicked",
  }[t.type || "delay"];

  const a = r.audience || {};
  const who = a.visitors === "new" ? "new visitors" : a.visitors === "returning" ? "returning visitors" : "everyone";
  const devices = Array.isArray(a.devices) && a.devices.length && a.devices.length < 3 ? ` on ${listText(a.devices)}` : "";
  const hides = [];
  if (form?.kind !== "announcement" && a.hideSubscribed) hides.push("people who already subscribed");
  if (form?.kind !== "announcement" && a.hideOptedInCustomers) hides.push("signed-in customers who opted in");
  const utm = parseUtmRule(a.utm);
  const countries = a.countryMode !== "all" && a.countries?.length ? ` ${a.countryMode === "include" ? "in" : "outside"} ${listText(a.countries.slice(0, 4))}${a.countries.length > 4 ? "…" : ""}` : "";

  const f = r.frequency || {};
  const often = f.mode === "always" ? "on every page view" : f.mode === "days" ? `at most once every ${plural(Number(f.everyDays) || 1, "day")}` : "once per visit";
  const closeWait = Number(f.afterCloseDays) > 0 ? `, and not again for ${plural(Number(f.afterCloseDays), "day")} after it is closed` : "";

  let s = `${label} shows ${parts[0]} ${when}, to ${who}${devices}${countries}${utm ? ` arriving with ${utm.key}=${utm.value}` : ""}`;
  if (hides.length) s += ` (not to ${listText(hides)})`;
  s += `, ${often}${closeWait}.`;
  return s;
}

/** "Shown on" column of the list. */
export function shownOnSummary(form) {
  const type = form?.type;
  if (type === "footer") return "Footer";
  if (type === "section") return "Page sections";
  const pages = form?.rules?.pages || {};
  const paths = pages.paths || [];
  if (pages.mode === "include") return paths.length ? `${paths.slice(0, 2).join(", ")}${paths.length > 2 ? ` +${paths.length - 2}` : ""}` : "No pages";
  if (pages.mode === "exclude" && paths.length) return `All except ${paths.slice(0, 2).join(", ")}${paths.length > 2 ? ` +${paths.length - 2}` : ""}`;
  return "All pages";
}
