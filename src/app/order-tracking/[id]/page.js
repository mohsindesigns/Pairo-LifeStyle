"use client";

// Order tracking, courier style: where the order is (five steps, or a cancelled / refunded
// notice), the parcel (carrier, tracking number, the carrier's tracking page), the tracking
// history, the items and totals, and the destination. Reached with the order's id only
// (checkout, the shipment email, or /track-order after the email is proved).

import { useState, useEffect, useRef } from "react";
import { ChevronLeft, MapPin } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { TRACKING_STEPS, formatTrackingNumber, trackingPosition } from "@/lib/orderTracking";
import { formatCurrency } from "@/lib/currency";
import { formatPriceFixed, isWholeCurrency } from "@/lib/money";
import "./order-tracking.css";

// "Nov 28, 2026", "Nov 28, 2:14 PM", "Thu, Dec 3". Date-only values (shipped on, estimated
// delivery) are stored at noon UTC and read in UTC so they keep their day.
const fmt = (d, opts) => (d ? new Date(d).toLocaleString("en-US", opts) : "");
const longDay = (d) => fmt(d, { month: "short", day: "numeric", year: "numeric" });
const dayTime = (d) => fmt(d, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const shortDay = (d, utc) => fmt(d, { month: "short", day: "numeric", ...(utc ? { timeZone: "UTC" } : {}) });
const weekDay = (d, utc) => fmt(d, { weekday: "short", month: "short", day: "numeric", ...(utc ? { timeZone: "UTC" } : {}) });
const timeOnly = (d) => fmt(d, { hour: "numeric", minute: "2-digit" });

const STEP_LABELS = { placed: "Order placed", confirmed: "Confirmed", packed: "Packed", shipped: "Shipped", delivered: "Delivered" };
const STATUS_LABEL = { "Out for Delivery": "Out for delivery" };

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
const CrossIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

function CopyButton({ value }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Older browsers / no permission: copy through a hidden field.
      const field = document.createElement("textarea");
      field.value = value;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      try { document.execCommand("copy"); } catch { /* nothing more to try */ }
      field.remove();
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" className="ot-copy" onClick={copy} aria-label={copied ? "Copied" : "Copy tracking number"}>
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

export default function OrderTrackingDetail() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const key = new URLSearchParams(window.location.search).get("k") || "";
        const res = await fetch(`/api/order-tracking/${encodeURIComponent(id)}?k=${encodeURIComponent(key)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.success) setOrder(data.order);
        else setError(res.status === 429 && data.error ? data.error : "Order not found.");
      } catch {
        if (!cancelled) setError("We couldn't load this order. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  if (loading) return <div className="ot"><p className="ot-state" role="status">Retrieving order details...</p></div>;
  if (!order) {
    return (
      <div className="ot">
        <div className="ot-state">
          <p className="ot-state--error" role="alert">{error || "Order not found."}</p>
          <p style={{ marginTop: 16 }}><Link href="/track-order">Track another order</Link></p>
        </div>
      </div>
    );
  }

  const status = order.status;
  const pos = trackingPosition(status);
  const progress = order.progress || { steps: [], reached: 0, endedAt: null };
  const stepAt = (i) => progress.steps?.[i] || null;
  const shipment = order.shipment || null;
  const carrier = shipment?.carrier || "";
  const estimate = shipment?.estimatedDelivery || null;
  const fin = order.financials || {};
  // The order's own currency (orders saved before currencies existed were USD). Whole-number currencies read
  // "Rs 39,200" (the store's own style) instead of Intl's "PKR 39,200.00".
  const currency = fin.currency || "USD";
  const money = (n) => (isWholeCurrency(currency) ? formatPriceFixed(Number(n) || 0, currency) : formatCurrency(Number(n) || 0, currency));
  const paid = ["Paid", "Partially Refunded", "Refunded"].includes(order.payment?.status) || Boolean(order.payment?.paidAt);
  const itemCount = (order.items || []).reduce((n, it) => n + (Number(it.quantity) || 1), 0);
  const refundedAmount = money(order.refunded?.amount || fin.total);
  const refundedAt = order.refunded?.at || progress.endedAt;

  const stepDate = (i) => {
    const s = stepAt(i);
    if (!s?.at) return "";
    return s.dateOnly ? shortDay(s.at, true) : dayTime(s.at);
  };

  // ── The headline and the line under it ──
  const onItsWay = carrier ? `On its way with ${carrier}.` : "On its way.";
  let title;
  let line = "";
  if (status === "Pending") {
    title = "Order placed";
    line = "We received your order.";
  } else if (status === "Confirmed") {
    title = "Confirmed";
    line = "We are getting your order ready and will email you when it ships.";
  } else if (status === "Processing") {
    title = "Processing";
    line = "We are preparing your order.";
  } else if (status === "Packed") {
    title = "Packed";
    line = "Your order is packed and ready to ship.";
  } else if (status === "Shipped") {
    title = "Shipped";
    line = [onItsWay, estimate ? `Estimated delivery ${weekDay(estimate, true)}.` : ""].filter(Boolean).join(" ");
  } else if (status === "Out for Delivery") {
    title = "Out for delivery";
    const date = weekDay(stepAt(4)?.at);
    line = !date ? onItsWay : carrier ? `${carrier} expects to deliver it today, ${date}.` : `Expected to be delivered today, ${date}.`;
  } else if (status === "Delivered" || status === "Completed") {
    title = stepAt(4)?.at ? `Delivered ${dayTime(stepAt(4).at)}` : "Delivered";
    line = carrier ? `Left by ${carrier} at the delivery address.` : "Left at the delivery address.";
  } else if (status === "Cancelled") {
    title = "Cancelled";
    line = "Nothing from this order will ship.";
  } else if (status === "Refunded") {
    title = "Refunded";
    line = `${refundedAmount} refunded${refundedAt ? ` on ${shortDay(refundedAt)}` : ""}.`;
  } else {
    title = STATUS_LABEL[status] || status;
  }
  const showEta = Boolean(estimate) && ["Confirmed", "Processing", "Packed", "Shipped"].includes(status);

  // ── Steps ──
  const steps = TRACKING_STEPS.map((key, i) => {
    const state = i < pos.current ? "done" : i === pos.current ? "now" : "next";
    const label = i === 4 && pos.outForDelivery ? "Out for delivery today" : STEP_LABELS[key];
    let note = "";
    if (i === 1 && state !== "next" && paid) note = "Payment received";
    if (i === 3 && state === "now" && carrier) note = `With ${carrier}`;
    const date = state === "next" ? "" : stepDate(i);
    const estimateNote = state === "next" && i === 4 && estimate ? `Estimated ${shortDay(estimate, true)}` : "";
    return { key, i, state, label, note, date, estimateNote };
  });

  // ── Tracking history: each step reached, newest first ──
  const events = [];
  for (let i = 0; i <= Math.min(progress.reached ?? 0, 4); i++) {
    const at = stepAt(i);
    if (!at?.at) continue;
    let heading = STEP_LABELS[TRACKING_STEPS[i]];
    let text = "";
    let extra = "";
    if (i === 0) text = "We received your order.";
    if (i === 1) text = paid ? "Payment received." : "Your order is confirmed.";
    if (i === 2) text = "Your order is packed and ready to ship.";
    if (i === 3) {
      text = carrier ? `Handed to ${carrier}.` : "Your order is on its way.";
      if (shipment?.trackingNumber) extra = `Tracking ${formatTrackingNumber(shipment.trackingNumber)}.`;
    }
    if (i === 4) {
      if (status === "Out for Delivery") {
        heading = "Out for delivery";
        text = carrier ? `Out for delivery with ${carrier}.` : "Your order is out for delivery.";
      } else {
        text = "Your order was delivered.";
      }
    }
    events.push({ key: `s${i}`, heading, text, extra, at: at.at, dateOnly: at.dateOnly });
  }
  if (pos.ended && progress.endedAt) {
    events.push({
      key: "end",
      heading: status,
      text: status === "Refunded" ? `${refundedAmount} refunded.` : "This order was cancelled.",
      extra: "",
      at: progress.endedAt,
      dateOnly: false,
    });
  }
  events.reverse();

  const delivered = pos.current === 5;
  const addr = order.shippingAddress || {};
  const cityLine = [[addr.city, addr.state].filter(Boolean).join(", "), addr.zip].filter(Boolean).join(" ");
  const shippingLabel = order.shippingMethod ? `Shipping (${order.shippingMethod})` : "Shipping";
  const discount = (Number(fin.discountTotal) || 0) + (Number(fin.affiliateDiscountAmount) || 0);
  const parcelTitle = order.shippingMethod || carrier || "Tracking number";

  return (
    <div className="ot">
      <div className="ot__wrap ot__stack">
        <div className="ot-head">
          <div className="ot-head__text">
            <nav className="ot-crumb" aria-label="Breadcrumb">
              <span>
                <Link href="/track-order">Track order</Link>
                <span className="ot-crumb__sep" aria-hidden="true">/</span>
                <span aria-current="page">{order.orderNumber}</span>
              </span>
              <Link href="/track-order" className="ot-crumb__another">Track another order</Link>
            </nav>
            <h1 className="ot-title">Order {order.orderNumber}</h1>
            <p className="ot-summary">
              Placed {longDay(order.createdAt)} · {itemCount === 1 ? "1 item" : `${itemCount} items`} · {money(fin.total)}
            </p>
          </div>
          <Link href="/track-order" className="ot-another">
            <i aria-hidden="true"><ChevronLeft /></i>
            Track another order
          </Link>
        </div>

        {/* Status, the five steps (or the cancelled / refunded notice) and the parcel */}
        <section className="ot-card" aria-labelledby="ot-status-h">
          <div className="ot-status">
            <div className="ot-status__text">
              <span className={`ot-pill ${delivered ? "ot-pill--done" : ""}`}>Current status</span>
              <h2 id="ot-status-h" className="ot-status__title">{title}</h2>
              {line && <p className="ot-status__line">{line}</p>}
            </div>
            {showEta && (
              <div className="ot-eta">
                <span>Estimated delivery</span>
                <b>{weekDay(estimate, true)}</b>
              </div>
            )}
          </div>

          {pos.ended ? (
            <div className="ot-notice">
              <span className="ot-notice__icon" aria-hidden="true"><CrossIcon /></span>
              <div>
                {status === "Refunded" ? (
                  <>
                    <strong>This order was refunded{refundedAt ? ` on ${shortDay(refundedAt)}` : ""}.</strong><br />
                    {refundedAmount} goes back to your original payment method. Banks usually take 5–10 business days to show it.
                  </>
                ) : (
                  <>
                    <strong>This order was cancelled{progress.endedAt ? ` on ${shortDay(progress.endedAt)}` : ""}.</strong><br />
                    If you were charged, the refund goes back to your original payment method.
                  </>
                )}
              </div>
            </div>
          ) : (
            <ol className="ot-steps" aria-label="Order progress">
              {steps.map((s) => (
                <li key={s.key} className={`ot-step ot-step--${s.state}`} aria-current={s.state === "now" ? "step" : undefined}>
                  {s.i < 4 && <span className={`ot-step__bar ${s.state === "done" ? "ot-step__bar--done" : ""}`} aria-hidden="true" />}
                  <div className="ot-step__icon" aria-hidden="true">
                    {s.state === "done" ? (
                      <span className="ot-dot ot-dot--done"><CheckIcon /></span>
                    ) : s.state === "now" ? (
                      <span className="ot-dot ot-dot--now"><span /></span>
                    ) : (
                      <span className="ot-dot ot-dot--next">{s.i + 1}</span>
                    )}
                  </div>
                  <div className="ot-step__text">
                    <span className="ot-step__label">{s.label}</span>
                    {s.date && <span className="ot-step__date">{s.date}</span>}
                    {s.note && <span className="ot-step__note">{s.note}</span>}
                    {s.estimateNote && <span className="ot-step__note">{s.estimateNote}</span>}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {shipment?.trackingNumber && !pos.ended && (
            <div className="ot-parcel">
              <div className="ot-parcel__head">
                {carrier && <span className="ot-badge">{carrier}</span>}
                <span className="ot-parcel__title">{parcelTitle}</span>
              </div>
              <div className="ot-parcel__body">
                <span className="ot-parcel__title">{parcelTitle}</span>
                <span className="ot-number">
                  Tracking number
                  <span className="ot-number__value">
                    <code>{formatTrackingNumber(shipment.trackingNumber)}</code>
                    <CopyButton value={shipment.trackingNumber} />
                  </span>
                </span>
              </div>
              {shipment.trackingUrl && (
                <a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="ot-carrier-link">
                  {carrier ? `Track on ${carrier}` : "Track your package"} <span aria-hidden="true">↗</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          )}
        </section>

        <div className="ot-grid">
          <section className="ot-history" aria-labelledby="ot-history-h">
            <h2 id="ot-history-h" className="ot-h2">Tracking history</h2>
            <p className="ot-history__note">
              {carrier && shipment?.trackingUrl && ["Shipped", "Out for Delivery"].includes(status)
                ? `Newest first. For each scan while it's with ${carrier}, use Track on ${carrier}.`
                : "Newest first."}
            </p>
            <ol className="ot-events">
              {events.map((e, idx) => (
                <li key={e.key} className={`ot-event ${idx === 0 && !delivered ? "ot-event--now" : ""}`}>
                  <div className="ot-event__when">
                    <b>{e.at ? shortDay(e.at, e.dateOnly) : ""}</b>
                    {e.at && !e.dateOnly && <span>{timeOnly(e.at)}</span>}
                  </div>
                  <div className="ot-event__mark" aria-hidden="true" />
                  <div className="ot-event__text">
                    <b>{e.heading}</b>
                    <p>{e.text}{e.extra && <span className="ot-event__extra"> {e.extra}</span>}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <div className="ot-side">
            <section className="ot-items" aria-labelledby="ot-items-h">
              <h2 id="ot-items-h" className="ot-h2">Items in this order</h2>
              <ul>
                {(order.items || []).map((item, i) => (
                  <li key={i} className="ot-item">
                    <div className="ot-item__photo">
                      {item.image && <img src={item.image} alt="" loading="lazy" decoding="async" />}
                    </div>
                    <div className="ot-item__text">
                      <div className="ot-item__name">{item.name}</div>
                      <div className="ot-item__meta">
                        {[
                          item.selectedVariant?.title && item.selectedVariant.title !== "Standard" ? item.selectedVariant.title : "",
                          item.madeToMeasure?.enabled ? "Made to measure" : "",
                          `Qty ${item.quantity ?? 1}`,
                        ].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <span className="ot-item__price">{money((Number(item.priceAtPurchase) || 0) * (Number(item.quantity) || 1))}</span>
                  </li>
                ))}
              </ul>
              <div className="ot-totals">
                <div><span>Subtotal</span><b>{money(fin.subtotal)}</b></div>
                {discount > 0 && <div><span>Discount</span><b>-{money(discount)}</b></div>}
                <div>
                  <span>{shippingLabel}</span>
                  {Number(fin.shippingCost) > 0 ? <b>{money(fin.shippingCost)}</b> : <b className="ot-free">Free</b>}
                </div>
                {Number(fin.tax) > 0 && <div><span>Tax</span><b>{money(fin.tax)}</b></div>}
              </div>
              <div className="ot-total"><span>Total</span><b>{money(fin.total)}</b></div>
              <span className="ot-totals-line">
                Subtotal {money(fin.subtotal)} · Shipping {Number(fin.shippingCost) > 0 ? money(fin.shippingCost) : "Free"}
                {Number(fin.tax) > 0 ? ` · Tax ${money(fin.tax)}` : ""}
              </span>
            </section>

            <section className="ot-dest" aria-labelledby="ot-dest-h">
              <span id="ot-dest-h" className="ot-dest__label"><MapPin aria-hidden="true" />Destination</span>
              <p className="ot-dest__addr ot-dest__addr--full">
                {[addr.fullName, addr.street, cityLine, addr.country].filter(Boolean).map((l, i) => <span key={i}>{i > 0 && <br />}{l}</span>)}
              </p>
              <p className="ot-dest__addr ot-dest__addr--short">
                {[addr.fullName, addr.street].filter(Boolean).join(" · ")}<br />
                {[cityLine, addr.country].filter(Boolean).join(", ")}
              </p>
            </section>
          </div>
        </div>

        <p className="ot-help">
          Questions about your order? <Link href="/contact">Contact us</Link> with your order number.
        </p>
      </div>
    </div>
  );
}
