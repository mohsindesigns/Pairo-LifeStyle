// Client-side helpers shared by the campaign screens (list, wizard, report).
import { SOURCES } from "@/lib/marketing/sources";

export const STEPS = [
  { id: "details", label: "Details" },
  { id: "audience", label: "Audience" },
  { id: "content", label: "Content" },
  { id: "review", label: "Review & send" },
];

export const EDITABLE_FIELDS = ["name", "subject", "preheader", "fromName", "fromEmail", "replyTo", "blocks", "design", "templateId", "audience", "utm"];

export const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export const SUBJECT_TAGS = [
  { tag: "{{first_name|there}}", label: "First name, or “there”" },
  { tag: "{{first_name}}", label: "First name" },
  { tag: "{{last_name}}", label: "Last name" },
  { tag: "{{full_name}}", label: "Full name" },
  { tag: "{{store_name}}", label: "Store name" },
  { tag: "{{year}}", label: "Current year" },
];

export const EMPTY_AUDIENCE = Object.freeze({
  everyone: false, categories: [], lists: [], segments: [], tags: [],
  excludeLists: [], excludeSegments: [], excludeTags: [], consentMode: "opted_in",
});

export function normalizeAudience(a) {
  const src = a && typeof a === "object" ? a : {};
  const arr = (v) => (Array.isArray(v) ? v.map(String) : []);
  return {
    everyone: src.everyone === true,
    categories: arr(src.categories), lists: arr(src.lists), segments: arr(src.segments), tags: arr(src.tags),
    excludeLists: arr(src.excludeLists), excludeSegments: arr(src.excludeSegments), excludeTags: arr(src.excludeTags),
    consentMode: src.consentMode === "all_eligible" ? "all_eligible" : "opted_in",
  };
}

export function hasSelection(a) {
  return Boolean(a?.everyone) || ["categories", "lists", "segments", "tags"].some((k) => a?.[k]?.length > 0);
}

/** The editable subset of a campaign document, with safe defaults. */
export function toDraft(c) {
  return {
    name: c?.name || "",
    subject: c?.subject || "",
    preheader: c?.preheader || "",
    fromName: c?.fromName || "",
    fromEmail: c?.fromEmail || "",
    replyTo: c?.replyTo || "",
    blocks: Array.isArray(c?.blocks) ? c.blocks : [],
    design: c?.design && typeof c.design === "object" ? c.design : {},
    templateId: c?.templateId || null,
    audience: normalizeAudience(c?.audience),
    utm: { enabled: c?.utm?.enabled !== false, source: c?.utm?.source || "", medium: c?.utm?.medium || "", campaign: c?.utm?.campaign || "" },
  };
}

export function hasContent(blocks) {
  return Array.isArray(blocks) && blocks.some((b) => b && b.type && b.type !== "footer");
}

export function slugify(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 80);
}

/** API rates are percentages (0..100). → "12.3%" */
export function pct(v, digits = 1) {
  const n = Number(v);
  if (v === null || v === undefined || !Number.isFinite(n)) return "–";
  return `${n.toFixed(digits).replace(/\.0+$/, "")}%`;
}

export function timeZoneInfo(date = new Date()) {
  let tz = "UTC";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* default */ }
  let offset = "";
  try {
    offset = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(date).find((p) => p.type === "timeZoneName")?.value || "";
  } catch { /* older engines */ }
  return { tz, offset };
}

/** Date → value for <input type="datetime-local"> in the viewer's local time. */
export function toLocalInput(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatWhen(d) {
  if (!d) return "–";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "–";
  return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function sourceLabel(type) {
  return SOURCES[type]?.label || type;
}

/** One-line human description of an audience, using the option names when known. */
export function describeAudience(a, options) {
  const aud = normalizeAudience(a);
  const nameOf = (id, kind) => (options?.[kind] || []).find((x) => x._id === id)?.name || "(deleted)";
  const parts = [];
  if (aud.everyone) parts.push("All contacts");
  if (aud.categories.length) parts.push(`Categories: ${aud.categories.map(sourceLabel).join(", ")}`);
  if (aud.lists.length) parts.push(`Lists: ${aud.lists.map((id) => nameOf(id, "lists")).join(", ")}`);
  if (aud.segments.length) parts.push(`Segments: ${aud.segments.map((id) => nameOf(id, "segments")).join(", ")}`);
  if (aud.tags.length) parts.push(`Tags: ${aud.tags.join(", ")}`);
  const ex = [
    ...aud.excludeLists.map((id) => nameOf(id, "lists")),
    ...aud.excludeSegments.map((id) => nameOf(id, "segments")),
    ...aud.excludeTags.map((t) => `#${t}`),
  ];
  return {
    include: parts.length ? parts.join(" · ") : "Nobody selected yet",
    exclude: ex.length ? `Excluding ${ex.join(", ")}` : "",
    consent: aud.consentMode === "all_eligible" ? "Subscribed + never opted in" : "Subscribed only",
  };
}

/** Wrap rendered email HTML so links in a preview iframe open in a new tab. */
export function previewDoc(html) {
  const s = String(html || "");
  const base = '<base target="_blank">';
  if (/<head[^>]*>/i.test(s)) return s.replace(/<head([^>]*)>/i, `<head$1>${base}`);
  return `<!doctype html><html><head><meta charset="utf-8">${base}</head><body>${s}</body></html>`;
}
