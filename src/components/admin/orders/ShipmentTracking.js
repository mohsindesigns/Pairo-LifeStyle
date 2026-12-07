"use client";

// Edit order screen: the "Shipment tracking" box (carrier, tracking number and link, dates, set to
// Shipped + email the customer) and the "Customer sees" box, a small copy of the five steps the
// customer sees on /order-tracking/<id>.

import { useState } from "react";
import { Postbox } from "@/components/admin/ui";
import {
  SHIPMENT_CARRIER_KEYS,
  carrierChoice,
  carrierTrackingUrl,
  dateToInput,
  normalizeTrackingNumber,
  trackingPosition,
} from "@/lib/orderTracking";

// Dates are typed US style (MM/DD/YYYY, as the rest of the admin shows them) whatever the
// browser's language, and sent to the server as YYYY-MM-DD.
const pad = (n) => String(n).padStart(2, "0");
const todayUs = () => {
  const d = new Date();
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
};
const isoToUs = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : "");
/** "11/29/2026" (or 11-29-2026, 11/29/26) as "2026-11-29"; "" when empty, null when not a date. */
function usToIso(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(y, Number(m[1]) - 1, Number(m[2])));
  if (d.getUTCMonth() !== Number(m[1]) - 1 || d.getUTCDate() !== Number(m[2])) return null;
  return `${y}-${pad(m[1])}-${pad(m[2])}`;
}

function estimateExample(value) {
  const iso = usToIso(value);
  const d = iso ? new Date(`${iso}T12:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime())) return "Thu, Dec 3";
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

const SHIPPED = ["Shipped", "Out for Delivery", "Delivered"];
const BEFORE_PACKED = ["Pending", "Confirmed", "Processing"];

function Row({ label, htmlFor, children }) {
  return (
    <div className="wp-ship-row">
      <label htmlFor={htmlFor} className="wp-ship-label">{label}</label>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

export function ShipmentTrackingBox({ order, canEdit, onSaved, onNotice }) {
  const saved = order.tracking || {};
  const savedChoice = carrierChoice(saved.carrier);
  const ended = ["Cancelled", "Refunded"].includes(order.status);
  const email = order.customer?.email || "";
  const [carrier, setCarrier] = useState(savedChoice || "USPS");
  const [carrierName, setCarrierName] = useState(savedChoice === "Other" ? saved.carrier || "" : "");
  const [number, setNumber] = useState(saved.number || "");
  const [otherUrl, setOtherUrl] = useState(savedChoice === "Other" ? saved.url || "" : "");
  const [shippedOn, setShippedOn] = useState(isoToUs(dateToInput(saved.shippedAt)) || todayUs());
  const [estimate, setEstimate] = useState(isoToUs(dateToInput(saved.estimatedDelivery)));
  const [notify, setNotify] = useState(order.status === "Packed" && !!email);
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");

  const isOther = carrier === "Other";
  const autoUrl = carrierTrackingUrl(carrier, number);
  const notifyAllowed = !ended && !!email && (order.status === "Packed" || SHIPPED.includes(order.status));

  const post = async (body) => {
    const res = await fetch(`/api/admin/orders/${order._id}/shipment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success, data };
  };

  const save = async () => {
    setError("");
    if (!normalizeTrackingNumber(number)) return setError("Enter the tracking number.");
    const shippedIso = usToIso(shippedOn);
    const estimateIso = usToIso(estimate);
    if (shippedIso === null) return setError("Enter the shipped date as MM/DD/YYYY.");
    if (estimateIso === null) return setError("Enter the estimated delivery as MM/DD/YYYY, or leave it empty.");
    const wantsEmail = notify && notifyAllowed;
    setSaving(true);
    try {
      const { ok, data } = await post({
        carrier,
        carrierName: isOther ? carrierName : "",
        trackingNumber: number,
        trackingUrl: isOther ? otherUrl : "",
        shippedOn: shippedIso,
        estimatedDelivery: estimateIso,
        notify: wantsEmail,
      });
      if (!ok) return setError(data.error || "The tracking details could not be saved.");
      onSaved?.(data.order);
      setNotify(false);
      const parts = ["Tracking details saved."];
      if (data.statusChanged) parts.push("Order status set to Shipped.");
      if (wantsEmail && data.emailed) parts.push(`The customer was emailed at ${email}.`);
      if (wantsEmail && !data.emailed) {
        onNotice?.({ type: "warning", text: `${parts.join(" ")} The email could not be sent${data.emailError ? `: ${data.emailError}` : "."}` });
        return;
      }
      onNotice?.({ type: "success", text: parts.join(" ") });
    } catch {
      setError("The tracking details could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const resend = async () => {
    setError("");
    setResending(true);
    try {
      const { ok, data } = await post({ resendEmail: true });
      if (!ok) return setError(data.error || "The email could not be sent.");
      onSaved?.(data.order);
      onNotice?.(data.emailed
        ? { type: "success", text: `Tracking email sent again to ${email}.` }
        : { type: "warning", text: `The email could not be sent${data.emailError ? `: ${data.emailError}` : "."}` });
    } catch {
      setError("The email could not be sent. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const notifyLabel = order.status === "Packed"
    ? "Set order status to Shipped and email the customer the tracking details"
    : "Email the customer the tracking details";
  const notifyHint = ended
    ? `Not available: the order is ${order.status.toLowerCase()}.`
    : !email
      ? "There is no email address on this order."
      : BEFORE_PACKED.includes(order.status)
        ? "Available once the order is Packed: orders move one step at a time, so it is marked Shipped from Packed."
        : "";

  return (
    <Postbox title="Shipment tracking" id="shipment-tracking">
      <fieldset disabled={!canEdit} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <Row label="Carrier" htmlFor="ship-carrier">
          <select id="ship-carrier" className="wp-select" value={carrier} onChange={(e) => setCarrier(e.target.value)} style={{ width: 220, maxWidth: "100%" }}>
            {SHIPMENT_CARRIER_KEYS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Row>
        {isOther && (
          <Row label="Carrier name" htmlFor="ship-carrier-name">
            <input id="ship-carrier-name" className="wp-input" value={carrierName} onChange={(e) => setCarrierName(e.target.value)} maxLength={60} placeholder="e.g. TCS, Aramex" style={{ width: 260, maxWidth: "100%" }} />
            <p className="wp-muted wp-ship-hint">The name the customer sees. Leave it empty to show no carrier name.</p>
          </Row>
        )}
        <Row label="Tracking number" htmlFor="ship-number">
          <input id="ship-number" className="wp-input" value={number} onChange={(e) => setNumber(e.target.value)} autoComplete="off" spellCheck={false} maxLength={60} style={{ width: 300, maxWidth: "100%", fontFamily: "Menlo, Consolas, monospace" }} />
          <p className="wp-muted wp-ship-hint">Spaces are ignored. The customer sees it on the tracking page and in the email.</p>
        </Row>
        <Row label="Tracking link" htmlFor="ship-link">
          {isOther ? (
            <input id="ship-link" className="wp-input" type="url" inputMode="url" placeholder="https://" value={otherUrl} onChange={(e) => setOtherUrl(e.target.value)} style={{ width: "100%" }} />
          ) : (
            <input id="ship-link" className="wp-input" readOnly value={autoUrl} style={{ width: "100%", background: "#f6f7f7", color: "#50575e" }} />
          )}
          <p className="wp-muted wp-ship-hint">
            {isOther ? "Paste the carrier's tracking page for this parcel (https:// only). Leave it empty for no link." : "Filled in automatically for USPS, UPS, FedEx and DHL. Choose Other to type your own carrier and link."}
          </p>
        </Row>
        <Row label="Shipped on" htmlFor="ship-date">
          <input id="ship-date" className="wp-input" value={shippedOn} onChange={(e) => setShippedOn(e.target.value)} placeholder="MM/DD/YYYY" inputMode="numeric" autoComplete="off" style={{ width: 170 }} />
        </Row>
        <Row label="Estimated delivery" htmlFor="ship-estimate">
          <input id="ship-estimate" className="wp-input" value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="MM/DD/YYYY" inputMode="numeric" autoComplete="off" style={{ width: 170 }} />
          <p className="wp-muted wp-ship-hint">Optional. Shown as &ldquo;Estimated delivery {estimateExample(estimate)}&rdquo;.</p>
        </Row>

        <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
            <input type="checkbox" checked={notify && notifyAllowed} disabled={!notifyAllowed} onChange={(e) => setNotify(e.target.checked)} style={{ marginTop: 3 }} />
            <span>
              {notifyLabel}
              {notifyHint && <span className="wp-muted" style={{ display: "block", fontSize: 12 }}>{notifyHint}</span>}
            </span>
          </label>
          {error && <p role="alert" style={{ margin: 0, color: "#b32d2e" }}>{error}</p>}
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button type="button" onClick={save} disabled={saving} className="wp-btn wp-btn-primary">
              {saving ? "Saving..." : "Save tracking"}
            </button>
            {notify && notifyAllowed && <span className="wp-muted" style={{ wordBreak: "break-all" }}>The email goes to {email}.</span>}
            {!notify && saved.number && SHIPPED.includes(order.status) && email && (
              <button type="button" className="wp-link" onClick={resend} disabled={resending} style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}>
                {resending ? "Sending..." : saved.emailedAt ? "Email the tracking details again" : "Email the customer the tracking details"}
              </button>
            )}
            {!notify && saved.emailedAt && (
              <span className="wp-muted">
                Customer last emailed {new Date(saved.emailedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.
              </span>
            )}
          </div>
          {saved.number && saved.updatedAt && (
            <p className="wp-muted" style={{ margin: 0, fontSize: 12 }}>
              Last changed {new Date(saved.updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}. Tracking sent by the CRM shows here too.
            </p>
          )}
        </div>
      </fieldset>
    </Postbox>
  );
}

const STEP_NAMES = ["Order placed", "Confirmed", "Packed", "Shipped", "Delivered"];
const GREEN = "#1f7a4d";
const ACCENT = "#B98A4E";

const Check = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

/** A small copy of the customer's five steps for an order status. */
export function MiniStepper({ status }) {
  const pos = trackingPosition(status);
  if (pos.ended) {
    return <p style={{ margin: 0, padding: "6px 8px", background: "#fbeeee", border: "1px solid #e6b8b8", color: "#5c1d14", fontSize: 12 }}>A notice that the order is {status.toLowerCase()}, no steps.</p>;
  }
  return (
    <ol aria-label={`Steps the customer sees at status ${status}`} style={{ listStyle: "none", margin: "0 -6px", padding: 0, display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
      {STEP_NAMES.map((name, i) => {
        const done = i < pos.current;
        const current = i === pos.current;
        const label = current && pos.outForDelivery ? "Out for delivery" : name;
        return (
          <li key={name} aria-current={current ? "step" : undefined} style={{ position: "relative", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
            {i < 4 && <span aria-hidden="true" style={{ position: "absolute", top: 9, left: "calc(50% + 11px)", right: "calc(-50% + 11px)", borderTop: done ? `2px solid ${GREEN}` : "2px dashed #cfc6b8" }} />}
            {done ? (
              <span style={{ width: 18, height: 18, borderRadius: "50%", background: GREEN, display: "flex", alignItems: "center", justifyContent: "center" }}><Check /></span>
            ) : current ? (
              <span style={{ width: 18, height: 18, borderRadius: "50%", border: `2px solid ${ACCENT}`, boxSizing: "border-box", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: ACCENT }} /></span>
            ) : (
              <span style={{ width: 18, height: 18, borderRadius: "50%", border: "2px solid #cfc6b8", boxSizing: "border-box", background: "#fff" }} />
            )}
            <span style={{ fontSize: 10, lineHeight: 1.25, textAlign: "center", fontWeight: 600, color: done ? "#1d2327" : current ? "#8a5f2a" : "#8a919c" }}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** "Customer sees": the steps now, and after Save tracking when that sets the order to Shipped. */
export function CustomerSeesBox({ order }) {
  const willShip = order.status === "Packed";
  const path = order.trackingPath || `/order-tracking/${order._id}`;
  const [copied, setCopied] = useState(false);
  return (
    <Postbox title="Customer sees">
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span className="wp-muted">Now (status <strong style={{ color: "#1d2327" }}>{order.status}</strong>):</span>
        <MiniStepper status={order.status} />
        {willShip && (
          <>
            <span className="wp-muted" style={{ borderTop: "1px solid #f0f0f1", paddingTop: 10 }}>After Save tracking with the email option (status <strong style={{ color: "#1d2327" }}>Shipped</strong>):</span>
            <MiniStepper status="Shipped" />
          </>
        )}
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", color: "#a7aaad" }}>
          <a href={path} target="_blank" rel="noopener noreferrer" className="wp-link">
            View tracking page ↗<span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}> (opens in a new tab)</span>
          </a>
          <span aria-hidden="true">|</span>
          <button
            type="button"
            className="wp-link"
            style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}
            onClick={() => {
              navigator.clipboard?.writeText(`${window.location.origin}${path}`).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }).catch(() => {});
            }}
          >
            <span aria-live="polite">{copied ? "Copied" : "Copy customer link"}</span>
          </button>
        </span>
      </div>
    </Postbox>
  );
}
