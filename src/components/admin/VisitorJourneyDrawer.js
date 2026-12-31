"use client";

// The visitor-journey drawer: who the visitor is, whether they converted (placed an order) and,
// if not, the step they stopped at; then every visit, page and action that led there. Opened from
// Analytics › Visitors (by visitor id) and from Orders › Abandoned Carts (by cart id). Ported from
// the Imperium store's approved "Abandoned cart visitor journey" design.

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, LogOut, User, X } from "lucide-react";
import { Notice, formatMoney } from "@/components/admin/ui";
import { useStoreCurrency } from "@/lib/useStoreCurrency";
import { JOURNEY_STEPS, journeyProgress, progressSentence, leftSiteLine, errorWords, cartScopedEvents } from "@/lib/journeyStage";
import { PreviewLink } from "@/components/ui/preview-panel";

// Explicit colours: inside the admin the Tailwind white/gray tokens follow the storefront theme.
const WP = {
  muted: "text-[#50575e]",
  btnPrimary: "inline-flex items-center justify-center gap-1.5 min-h-[30px] px-3 rounded-[3px] border border-[#2271b1] bg-[#2271b1] text-[#fff] text-[13px] leading-none cursor-pointer hover:bg-[#135e96] hover:border-[#135e96]",
};

const fmtDuration = (ms) => {
  const total = Math.round((ms || 0) / 1000);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m ${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};
const fmtWhen = (d) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "—");

// "firstName" → "first name", "shipping_zip" → "shipping zip".
const fieldWords = (name) => String(name || "field").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
// Radio groups the checkout already reports as choices.
const SKIP_FIELDS = /^(paymentMethod|shippingMethod)$/i;

const cartName = (cart) =>
  cart?.shippingAddress?.fullName?.trim()
  || `${cart?.contact?.firstName || ""} ${cart?.contact?.lastName || ""}`.trim()
  || "";

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const ROW = {
  info: "bg-[#f0f6fc] text-[#1d2327]",
  good: "bg-[#edfaef] text-[#264d17]",
  bad: "bg-[#fcf0f1] text-[#8a2424]",
  plain: "bg-[#f6f7f7] text-[#1d2327]",
};

/** One activity row's look and words. Returns null for events the drawer does not list. */
function describe(e, { money, cart }) {
  const items = (e.items || []).map((i) => `${i.item_name || "Product"}${i.item_variant ? ` (${i.item_variant})` : ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`).join(", ");
  const val = e.value ? money(e.value) : "";
  const join = (...parts) => parts.filter(Boolean).join(" · ");
  switch (e.name) {
    case "add_to_cart": return { tone: "good", strong: "Added to cart", rest: join(items, val), time: true };
    case "begin_checkout": return { tone: "good", strong: "Started checkout", rest: val, time: true };
    case "add_shipping_info": {
      const place = [cart?.shippingAddress?.city, cart?.shippingAddress?.state].filter(Boolean).join(", ");
      return { tone: "good", strong: "Entered shipping", rest: join(place, e.shipping_tier), time: true };
    }
    case "add_payment_info": return { tone: "good", strong: "Pressed Pay", rest: join(e.payment_type, val), time: true };
    case "purchase": return { tone: "good", strong: "Placed order", rest: val, time: true };
    case "checkout_error": return { tone: "bad", strong: e.label, rest: e.message ? `“${e.message}”` : "", time: true };
    case "checkout_choice": {
      const group = /^payment method$/i.test(e.label || "") ? "payment" : String(e.label || "option").toLowerCase();
      return { tone: "info", lead: `Chose ${group}: `, strong: e.variant, time: true };
    }
    case "option_select": return { tone: "info", lead: `Selected “${e.variant}”` };
    case "click": return { tone: "info", lead: `Clicked “${e.label || "element"}”`, detail: e.href ? `Destination: ${e.href}` : e.section ? `In section: ${e.section}` : "" };
    case "section_view": return { tone: "info", lead: `Viewed section “${e.label || "section"}”`, detail: `On screen for ${fmtDuration(e.durationMs)}` };
    case "search": return { tone: "info", lead: `Searched for “${e.search_term}”` };
    case "fields": return { tone: "plain", lead: `${e.filled ? "Filled in" : "Left empty"}: ${e.fields.join(", ")}` };
    default: return { tone: "plain", lead: String(e.name || "event").replace(/_/g, " ") };
  }
}

/** A page's actions, in order, with consecutive form fields folded into one "Filled in: …" row. */
function pageRows(events) {
  const rows = [];
  for (const e of events) {
    if (e.name === "field_interaction") {
      if (SKIP_FIELDS.test(e.fieldName || "")) continue;
      const prev = rows[rows.length - 1];
      const word = fieldWords(e.fieldName);
      if (prev?.name === "fields" && prev.filled === !!e.filled) {
        if (!prev.fields.includes(word)) prev.fields.push(word);
      } else {
        rows.push({ name: "fields", filled: !!e.filled, fields: [word], createdAt: e.createdAt });
      }
      continue;
    }
    rows.push(e);
  }
  return rows;
}

function ActivityRow({ row, ctx }) {
  const d = describe(row, ctx);
  if (!d) return null;
  return (
    <div className={`px-2 py-1.5 flex justify-between gap-2 ${ROW[d.tone]}`}>
      <span className="min-w-0 break-words">
        {d.lead}
        {d.strong && <b>{d.strong}</b>}
        {d.rest ? <> · {d.rest}</> : null}
        {d.detail && <span className="block text-[12px] opacity-80">{d.detail}</span>}
      </span>
      {d.time && <span className="shrink-0 [font-variant-numeric:tabular-nums]">{fmtTime(row.createdAt)}</span>}
    </div>
  );
}

function PageStep({ pv, n, highlight, ctx }) {
  const rows = pageRows(pv.activity || []);
  const label = (pv.pageType || "page").replace(/^./, (c) => c.toUpperCase());
  return (
    <div className={`border p-2.5 sm:px-3 ${highlight ? "border-[#dba617] bg-[#fffdf5]" : "border-[#dcdcde]"}`}>
      <div className="flex justify-between gap-2">
        <span className="min-w-0 break-words">
          <span className={`${WP.muted} max-sm:hidden`}>Step {n} </span>
          <span className="sm:hidden font-semibold">{n} · </span>
          <b>{label}</b>{" "}
          <PreviewLink href={pv.path} title={label || "Visited page"} className="text-[#2271b1] hover:text-[#135e96] break-all">{pv.path}</PreviewLink>
        </span>
        <span className={`${WP.muted} shrink-0 text-[12px] sm:text-[13px]`}>{fmtTime(pv.enteredAt)}</span>
      </div>
      <div className={`${WP.muted} text-[12px] mt-0.5`}>
        Time on page {fmtDuration(pv.engagedMs)}
        {Math.round(pv.maxScrollPct || 0) > 0 && <> · Scroll depth {Math.round(pv.maxScrollPct)}%</>}
      </div>
      {rows.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1">
          {rows.map((r, i) => <ActivityRow key={i} row={r} ctx={ctx} />)}
        </div>
      )}
    </div>
  );
}

/** One visit's pages. Checkout errors from the cart are slotted into the page they happened on. */
function VisitSteps({ entry, errors, highlightLast, ctx }) {
  const views = entry.pageViews.map((pv, i, all) => {
    const from = new Date(pv.enteredAt).getTime();
    // The last page runs to the end of the visit (plus a minute for a reply that came late).
    const end = entry.session.lastSeenAt ? new Date(entry.session.lastSeenAt).getTime() + 60000 : Infinity;
    const to = i + 1 < all.length ? new Date(all[i + 1].enteredAt).getTime() : end;
    const mine = errors.filter((e) => { const t = new Date(e.at).getTime(); return t >= from && t < to; })
      .map((e) => ({ name: "checkout_error", label: e.reason ? errorWords(e.reason).replace(/^./, (c) => c.toUpperCase()) : "Error", message: e.message, createdAt: e.at }));
    const activity = [...(pv.activity || []), ...mine].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return { ...pv, activity };
  });
  if (views.length === 0) return <p className={`m-0 ${WP.muted}`}>No pages were recorded for this visit.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      {views.map((pv, i) => (
        <PageStep key={pv._id || i} pv={pv} n={i + 1} highlight={highlightLast && i === views.length - 1} ctx={ctx} />
      ))}
      {entry.unassigned?.length > 0 && (
        <div className="border border-[#dcdcde] p-2.5 sm:px-3">
          <div className={`${WP.muted} text-[12px] mb-1`}>Other events on this visit</div>
          <div className="flex flex-col gap-1">
            {pageRows(entry.unassigned).map((r, i) => <ActivityRow key={i} row={r} ctx={ctx} />)}
          </div>
        </div>
      )}
    </div>
  );
}

function SessionPill({ converted, notConvertedText }) {
  if (converted) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-px rounded-[3px] bg-[#edfaef] text-[#00611a] text-[12px] font-semibold">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />Converted
      </span>
    );
  }
  return <span className="px-2 py-px rounded-[3px] bg-[#fcf9e8] text-[#6e4f00] text-[12px] font-semibold">{notConvertedText}</span>;
}

const sessionLine = (session, pages) =>
  [
    `Source: ${session.source || "direct"}${session.medium ? ` / ${session.medium}` : ""}`,
    session.device ? session.device.replace(/^./, (c) => c.toUpperCase()) : null,
    session.browser || null,
    `${pages} ${pages === 1 ? "page" : "pages"}`,
    fmtDuration(session.activeMs),
  ].filter(Boolean).join(" · ");

/**
 * Props: visitorId or cartId (one of them), onClose, and optionally onOpenCart(cartId) (the carts
 * page shows the cart in place; elsewhere "Open the abandoned cart" links to it), currency.
 */
export default function VisitorJourneyDrawer({ visitorId, cartId, onClose, onOpenCart, currency: currencyProp }) {
  // Live carts and visits are in the store currency (callers may pass it in).
  const storeCurrency = useStoreCurrency();
  const currency = currencyProp || storeCurrency;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openEarlier, setOpenEarlier] = useState({});

  useEffect(() => {
    let cancelled = false;
    const url = cartId
      ? `/api/admin/abandoned-carts/${encodeURIComponent(cartId)}/journey`
      : `/api/admin/site-analytics/visitor?visitorId=${encodeURIComponent(visitorId)}`;
    Promise.resolve().then(() => { if (!cancelled) setLoading(true); });
    fetch(url)
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setData(d.success ? d : null); })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [visitorId, cartId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const money = (n) => formatMoney(Number(n) || 0, currency);
  const cart = data?.cart || null;
  const sessions = useMemo(() => data?.sessions || [], [data]); // newest first

  const progress = useMemo(() => {
    const events = [...sessions].reverse()
      .flatMap((s) => [...s.pageViews.flatMap((p) => p.activity || []), ...(s.unassigned || [])])
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    // Opened for a cart: only that cart's checkout attempt counts, and "converted" means the cart
    // itself became an order. An order this browser placed on another visit does not count.
    // Only a placed order converts. (Site Analytics' own conversion count also counts adding to cart, so it is not used.)
    if (cart) return journeyProgress(cartScopedEvents(events, cart, sessions.map((s) => s.session)), cart);
    return journeyProgress(events, null);
  }, [sessions, cart]);

  const converted = progress.ordered;
  const stopShort = JOURNEY_STEPS[progress.index].short;
  const name = cartName(cart) || data?.user?.name || "Guest Visitor";
  const email = cart?.contact?.email || data?.user?.email || "";
  const id = data?.visitorId || visitorId || "";
  const subline = [email, data?.user ? "Customer" : "Guest", id ? `Visitor ID ${id.slice(0, 8)}…` : null].filter(Boolean).join(" · ");
  const firstName = name.split(/\s+/)[0];

  const totalViews = sessions.reduce((n, s) => n + s.pageViews.length, 0);
  const totalMs = sessions.reduce((n, s) => n + (s.session.activeMs || 0), 0);
  const showProgress = Boolean(cart) || converted || progress.index >= 1;
  const latest = sessions[0];
  const earlier = sessions.slice(1);
  const lastPage = latest?.pageViews?.[latest.pageViews.length - 1];
  const exitPath = latest?.session?.exitPath || lastPage?.path || "";
  const errors = cart?.checkoutErrors || [];
  const ctx = { money, cart };
  const sentence = progressSentence(progress, { orderNumber: cart?.orderId?.orderNumber });
  const sessionConverted = (s) => [...s.pageViews.flatMap((p) => p.activity || []), ...(s.unassigned || [])].some((e) => e.name === "purchase");

  const barColor = (i) => {
    if (converted) return "bg-[#00a32a]";
    if (i < progress.index) return "bg-[#2271b1]";
    if (i === progress.index) return progress.error ? "bg-[#d63638]" : "bg-[#dba617]";
    return "bg-[#dcdcde]";
  };
  const stopTone = progress.error ? "text-[#8a2424]" : "text-[#6e4f00]";
  const stepState = (i) => (converted || i < progress.index ? "done" : i === progress.index ? "stop" : "todo");

  const openCart = cart && (onOpenCart
    ? <button type="button" onClick={() => onOpenCart(cart._id)} className="bg-transparent border-0 p-0 text-[#2271b1] hover:text-[#135e96] cursor-pointer max-sm:min-h-[44px] text-left">Open the abandoned cart</button>
    : <Link href={`/admin/abandoned-carts?cart=${cart._id}`} className="text-[#2271b1] hover:text-[#135e96] max-sm:min-h-[44px] max-sm:inline-flex max-sm:items-center">Open the abandoned cart</Link>);

  return (
    <div className="fixed inset-0 z-[99999] overflow-hidden bg-black/70 flex justify-end" role="dialog" aria-modal="true" aria-label="Visitor journey">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-full sm:max-w-2xl h-screen max-h-screen bg-[#fff] border-l border-[#c3c4c7] flex flex-col z-10 overflow-hidden text-[14px] sm:text-[13px] text-[#1d2327]">

        {/* Header */}
        <div className="flex items-center gap-2.5 pl-3.5 sm:pl-4 border-b border-[#dcdcde] shrink-0 min-h-[50px]">
          <div className="hidden sm:flex w-8 h-8 bg-[#dcdcde] text-[#50575e] items-center justify-center text-[13px] shrink-0">
            {name !== "Guest Visitor" ? initials(name) : <User className="w-4 h-4" aria-hidden="true" />}
          </div>
          <div className="flex-1 min-w-0 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="m-0 text-[18px] font-normal truncate max-w-full">{name}</h2>
              {!loading && data && (converted ? (
                <span className="inline-flex items-center gap-1 px-2 py-px rounded-[3px] bg-[#edfaef] text-[#00611a] text-[12px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />Converted
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-px rounded-[3px] bg-[#fcf9e8] text-[#6e4f00] text-[12px] font-semibold">
                  <AlertCircle className="w-3 h-3 max-sm:hidden" aria-hidden="true" />Not converted
                </span>
              ))}
            </div>
            {subline && <p className={`m-0 mt-0.5 text-[12px] ${WP.muted} break-all`}>{subline}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            className="w-12 h-12 sm:w-[50px] sm:h-[50px] flex items-center justify-center border-0 sm:border-l sm:border-[#dcdcde] bg-transparent text-[#50575e] hover:text-[#2271b1] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0">
          {loading && <p className={`m-0 p-4 ${WP.muted}`}>Loading the journey…</p>}
          {!loading && !data && <div className="p-4"><Notice type="error">The journey could not be loaded.</Notice></div>}

          {!loading && data && (
            <>
              {/* Totals */}
              <div className={`grid ${cart ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} border-b border-[#dcdcde]`}>
                {[
                  ["Sessions", sessions.length],
                  ["Page views", totalViews],
                  ["Total time", fmtDuration(totalMs)],
                  ...(cart ? [["Cart", money(cart.cartTotal || cart.cartSubtotal)]] : []),
                ].map(([k, v], i) => (
                  <div key={k} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 border-[#f0f0f1] ${i % 2 === 0 || !cart ? "border-r" : ""} ${cart && i < 2 ? "max-sm:border-b" : ""} sm:border-r sm:last:border-r-0`}>
                    <div className={`${WP.muted} text-[12px]`}>{k}</div>
                    <div className="text-[17px] sm:text-[18px]">{v}</div>
                  </div>
                ))}
              </div>

              {/* Where they stopped */}
              {showProgress && (
                <div className="px-3.5 sm:px-4 py-3 sm:py-3.5 bg-[#f6f7f7] border-b border-[#dcdcde]">
                  <div className="flex flex-wrap justify-between items-baseline gap-1.5">
                    <h3 className="m-0 text-[15px] sm:text-[14px] font-semibold">{converted ? "Ordered" : `Stopped at: ${JOURNEY_STEPS[progress.index].long}`}</h3>
                    {latest && <span className={`${WP.muted} text-[12px] max-sm:hidden`}>Last seen {fmtWhen(latest.session.lastSeenAt)}{exitPath ? ` on ${exitPath}` : ""}</span>}
                  </div>
                  <p className="m-0 mt-1 mb-2.5 text-[#3c434a]">
                    {sentence.map((part, i) => (part.bold ? <b key={i}>{part.text}</b> : <Fragment key={i}>{part.text}</Fragment>))}
                  </p>

                  {/* The steps: a row of bars on wide screens, a list on phones */}
                  <ol className="hidden sm:grid grid-cols-6 gap-1 list-none m-0 p-0">
                    {JOURNEY_STEPS.map((s, i) => {
                      const st = stepState(i);
                      return (
                        <li key={s.key} className="flex flex-col gap-1">
                          <span className={`h-1.5 ${barColor(i)}`} />
                          <span className={`text-[12px] ${st === "stop" ? `font-semibold ${stopTone}` : st === "todo" ? WP.muted : ""}`}>
                            {st === "done" ? "✓" : st === "stop" ? "●" : "○"} {s.long}
                          </span>
                          <span className={`text-[11px] ${st === "stop" ? stopTone : WP.muted}`}>
                            {st === "stop" ? "stopped here" : st === "done" && progress.times[i] ? fmtTime(progress.times[i]) : "—"}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  <ol className="sm:hidden flex flex-col gap-1.5 list-none m-0 p-0">
                    {JOURNEY_STEPS.map((s, i) => {
                      const st = stepState(i);
                      return (
                        <li key={s.key} className={`flex items-center gap-2 ${st === "stop" ? `font-semibold ${stopTone}` : st === "todo" ? WP.muted : ""}`}>
                          <span className={`w-2.5 h-2.5 shrink-0 ${barColor(i)}`} />
                          <span className="flex-1">{s.long}</span>
                          <span className={`text-[12px] ${st === "done" ? WP.muted : ""}`}>
                            {st === "stop" ? "stopped here" : st === "done" && progress.times[i] ? fmtTime(progress.times[i]) : "—"}
                          </span>
                        </li>
                      );
                    })}
                  </ol>

                  {cart?.journeyLinkedBy && (
                    <p className={`m-0 mt-2.5 text-[12px] ${WP.muted}`}>
                      This cart was saved before carts recorded the shopper&apos;s visits. The journey was linked to it afterwards by{" "}
                      {cart.journeyLinkedBy === "email" ? "the signed-in account's email" : "the time of checkout and the shopper's device and browser"}.
                    </p>
                  )}

                  {(cart || email) && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0 mt-3 text-[12px] max-sm:text-[14px]">
                      {openCart}
                      {cart && email && <span className="text-[#a7aaad] max-sm:hidden">|</span>}
                      {email && <a href={`mailto:${email}`} className="text-[#2271b1] hover:text-[#135e96] max-sm:hidden">Email {firstName === "Guest" ? "the visitor" : firstName}</a>}
                    </div>
                  )}
                </div>
              )}

              <div className="px-3.5 sm:px-4 py-3 sm:py-3.5 flex flex-col gap-3">
                {/* No journey to show */}
                {sessions.length === 0 && (
                  <div className={`p-3 bg-[#f6f7f7] border border-[#dcdcde] ${WP.muted}`}>
                    <b className="text-[#1d2327]">No journey recorded.</b>{" "}
                    {cart && !cart.visitorId
                      ? cart.journey === "none"
                        ? "The shopper declined analytics cookies, so their visits were not tracked."
                        : "This cart is from before journeys were linked to carts."
                      : "No visits were recorded for this visitor."}
                  </div>
                )}

                {/* Latest visit */}
                {latest && (
                  <div className="border border-[#c3c4c7] border-l-4 border-l-[#2271b1]">
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-[#dcdcde]">
                      <span className="bg-[#dcdcde] px-2 py-px text-[12px]">Latest visit</span>
                      <b>{fmtWhen(latest.session.startedAt)}</b>
                      <span className="sm:ml-auto">
                        <SessionPill
                          converted={sessionConverted(latest)}
                          notConvertedText={converted ? "No order this visit" : `Not converted · stopped at ${stopShort}`}
                        />
                      </span>
                      {latest.session.bounced && <span className="bg-[#f8dda7] text-[#573b00] px-2 py-px rounded-[3px] text-[12px]">Bounced</span>}
                      <div className={`w-full ${WP.muted} text-[12px]`}>{sessionLine(latest.session, latest.pageViews.length)}</div>
                    </div>
                    <div className="p-3 flex flex-col gap-2.5">
                      <VisitSteps entry={latest} errors={errors} highlightLast={!converted} ctx={ctx} />
                      {!converted && (
                        <div className="flex items-center gap-2 px-3 py-2.5 bg-[#fcf9e8] border border-dashed border-[#dba617] text-[#6e4f00]">
                          <LogOut className="w-4 h-4 shrink-0 max-sm:hidden" aria-hidden="true" />
                          <span><b>Left the site here</b> · {fmtTime(latest.session.lastSeenAt)} {leftSiteLine(progress, exitPath)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Earlier visits */}
                {latest && earlier.length === 0 && (
                  <div className={`border border-[#c3c4c7] px-3 py-2.5 ${WP.muted}`}>
                    <b className="text-[#1d2327]">Earlier visits</b> · none for this visitor
                  </div>
                )}
                {earlier.length > 0 && (
                  <div className="border border-[#c3c4c7]">
                    <div className="px-3 py-2.5 border-b border-[#dcdcde]"><b>Earlier visits</b> <span className={WP.muted}>· {earlier.length}</span></div>
                    {earlier.map((entry, i) => {
                      const sid = entry.session.sessionId;
                      const open = !!openEarlier[sid];
                      return (
                        <div key={sid} className={i < earlier.length - 1 ? "border-b border-[#f0f0f1]" : ""}>
                          <button
                            type="button"
                            onClick={() => setOpenEarlier((o) => ({ ...o, [sid]: !o[sid] }))}
                            aria-expanded={open}
                            className="w-full text-left bg-[#fff] hover:bg-[#f6f7f7] border-0 px-3 py-2.5 cursor-pointer flex flex-wrap items-center gap-2 min-h-[44px]"
                          >
                            {open ? <ChevronUp className="w-4 h-4 text-[#2271b1]" aria-hidden="true" /> : <ChevronDown className="w-4 h-4 text-[#8c8f94]" aria-hidden="true" />}
                            <span className={WP.muted}>Visit #{sessions.length - 1 - i}</span>
                            <b>{fmtWhen(entry.session.startedAt)}</b>
                            {sessionConverted(entry) && <span className="sm:ml-auto"><SessionPill converted /></span>}
                            <span className={`w-full ${WP.muted} text-[12px] pl-6`}>{sessionLine(entry.session, entry.pageViews.length)}</span>
                          </button>
                          {open && (
                            <div className="px-3 pb-3">
                              <VisitSteps entry={entry} errors={errors} highlightLast={false} ctx={ctx} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="px-3.5 sm:px-4 py-2.5 border-t border-[#dcdcde] bg-[#f6f7f7] flex justify-end shrink-0">
          <button type="button" onClick={onClose} className={`${WP.btnPrimary} max-sm:w-full max-sm:min-h-[44px] max-sm:justify-center`}>Close</button>
        </div>
      </div>
    </div>
  );
}
