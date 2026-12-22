"use client";

// Edit order screen: the "DHL Express" box. Before a shipment: parcels, ship date, service and declared customs value,
// DHL's prices for them, and "Create shipment" (MyDHL API, through /api/admin/orders/<id>/dhl). After: the tracking
// number, the label and customs invoice (view, print and download inside the app), DHL tracking, and a way to discard
// a label that was never used. The DHL account and shipper details are in Settings › Shipping › DHL Express.

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { Postbox } from "@/components/admin/ui";
import ThemedSelect from "@/components/ui/ThemedSelect";
import DatePicker from "@/components/ui/DatePicker";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { downloadUrl, openPreview, printUrl } from "@/components/ui/preview-panel";
import OffsiteLink from "@/components/ui/OffsiteLink";
import { toast } from "react-hot-toast";
import HsCodePicker, { useHsCodes } from "@/components/admin/HsCodePicker";
import { hsCodeText, hsCodeError } from "@/lib/customs";
import DhlPickupFields, { pickupFormFrom, pickupWhen, pickupProgress } from "@/components/admin/orders/DhlPickupFields";

const MAX_PARCELS = 10;
const DIMS = ["length", "width", "height"];
const SETTINGS_HREF = "/admin/settings/shipping/dhl";
const RED = "#b32d2e";
const GREEN = "#1f7a4d";
const MONO = "Menlo, Consolas, monospace";
const LINK_BTN = { background: "none", border: 0, padding: 0, cursor: "pointer" };
const ROW_FLEX = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" };

const dhlUrl = (orderId, path = "") => `/api/admin/orders/${orderId}/dhl${path}`;

/** One call to the order's DHL API (every error comes back as JSON { error }). */
async function callDhl(orderId, { method = "GET", path = "", body } = {}) {
  const res = await fetch(dhlUrl(orderId, path), {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && !!data.success, data };
}

// ─── formatting ─────────────────────────────────────────────────────────────────────────────────

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// DHL gives delivery estimates and scan times in the local time of the place, without a zone
// ("2026-12-10 14:30:00"): those are shown as written, not moved into the admin's time zone.
const ZONELESS = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;
const WHEN = { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" };
const ETA = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

function formatWhen(value, opts = WHEN) {
  if (!value) return "";
  const s = String(value);
  const m = ZONELESS.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toLocaleString("en-US", { ...opts, timeZone: "UTC" });
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString("en-US", opts);
}

/** "Sat, Dec 12, 2026". A bare YYYY-MM-DD is that calendar day wherever the admin is. */
function formatDay(value) {
  if (!value) return "";
  const s = String(value);
  const dateOnly = DATE_ONLY.test(s);
  const d = new Date(dateOnly ? `${s}T12:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", ...(dateOnly ? { timeZone: "UTC" } : {}) });
}

function money(amount, currency) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)}${currency ? ` ${currency}` : ""}`;
  }
}

const kg = (n) => `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 3 })} kg`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const serviceName = (code, label) => (label && label !== code ? `${label} · ${code}` : code || "");

// ─── parcels ────────────────────────────────────────────────────────────────────────────────────

const asInput = (v) => (v === null || v === undefined ? "" : String(v));
const toParcelInput = (p) => ({ weight: asInput(p?.weight), length: asInput(p?.length), width: asInput(p?.width), height: asInput(p?.height) });

/** The parcel rows as numbers for the API, or the first thing to fix. */
function readParcels(rows) {
  const packages = [];
  for (const [i, row] of rows.entries()) {
    const weight = Number(row.weight);
    const [length, width, height] = DIMS.map((k) => Number(row[k]));
    if (!(weight > 0)) return { error: `Parcel ${i + 1}: enter the weight in kg.` };
    if (!(length > 0 && width > 0 && height > 0)) return { error: `Parcel ${i + 1}: enter the length, width and height in cm.` };
    packages.push({ weight, length, width, height });
  }
  return { packages };
}

function parcelText(p) {
  const weight = Number(p?.weight) > 0 ? kg(p.weight) : "weight not recorded";
  const dims = DIMS.map((k) => Number(p?.[k]));
  return dims.every((d) => d > 0) ? `${weight} (${dims.join(" × ")} cm)` : weight;
}

// ─── small parts ────────────────────────────────────────────────────────────────────────────────

function Row({ label, htmlFor, children }) {
  return (
    <div className="wp-ship-row">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="wp-ship-label">{label}</label>
      ) : (
        <span className="wp-ship-label">{label}</span>
      )}
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function Badge({ children }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "1px 7px",
        border: "1px solid #dba617",
        borderRadius: 3,
        background: "#fcf3d6",
        color: "#614200",
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: "0.04em",
        lineHeight: "18px",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

function ErrorText({ children }) {
  return children ? <p role="alert" style={{ margin: 0, color: RED }}>{children}</p> : null;
}

function DhlOff() {
  return (
    <p className="wp-muted" style={{ margin: 0 }}>
      DHL Express is off.{" "}
      <Link href={SETTINGS_HREF} className="wp-link">Set it up in Settings › Shipping › DHL Express</Link>
    </p>
  );
}

function Problems({ problems }) {
  return (
    <div role="status" style={{ padding: "8px 12px", background: "#fcf9e8", borderLeft: "4px solid #dba617" }}>
      <p style={{ margin: 0, fontWeight: 600, color: "#1d2327" }}>Fix these before creating a DHL shipment:</p>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, listStyle: "disc" }}>
        {problems.map((p, i) => (
          <li key={i} style={{ margin: "2px 0" }}>{p}</li>
        ))}
      </ul>
      <p style={{ margin: "8px 0 0" }}>
        <Link href={SETTINGS_HREF} className="wp-link">Open the DHL Express settings</Link>
      </p>
    </div>
  );
}

const HS_SOURCE = { product: "from the product", store: "store default" };

/**
 * The customs invoice's lines before the label is made: each item's customs description (else its name) and HS code,
 * and where the code comes from (the product's Customs tab or the store default), so a wrong one is caught while it can
 * still be changed. Staff who can edit change both here: they are saved to the product, so later orders have them too.
 */
function CustomsLines({ lines: initialLines, canEdit }) {
  const [lines, setLines] = useState(() => (Array.isArray(initialLines) ? initialLines : []));
  const [editing, setEditing] = useState(null); // { index, productId, name, value (HS code), description }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hsCodes = useHsCodes(!!editing);
  if (lines.length === 0) return null;
  const missing = lines.filter((l) => !l.hsCode).length;
  const editable = (l) => canEdit && !!l.productId;

  const startEdit = (l, index) => {
    setError("");
    setEditing({ index, productId: l.productId, name: l.name, value: l.hsSource === "product" ? l.hsCode : "", description: l.description || "" });
  };

  const save = async () => {
    const problem = hsCodeError(editing.value);
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/products/${editing.productId}/hs-code`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hsCode: editing.value, description: editing.description }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || "The customs details could not be saved.");
      // Every line of this product now goes out with the saved details (no code: the store default, if there is one).
      const own = hsCodeText(data.hsCode);
      const store = hsCodeText(hsCodes.storeDefault);
      setLines((list) => list.map((l) => (l.productId === editing.productId
        ? { ...l, description: data.description || "", hsCode: own || store, hsSource: own ? "product" : store ? "store" : "" }
        : l)));
      toast.success("Customs details saved to the product");
      hsCodes.reload();
      setEditing(null);
    } catch {
      setError("The customs details could not be saved. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Row label="Customs lines">
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
        {lines.map((l, i) => (
          <li key={i}>
            <div style={{ ...ROW_FLEX, gap: "2px 10px" }}>
              <span style={{ minWidth: 0 }}>
                {l.quantity} ×{" "}
                {l.productId ? <Link href={`/admin/products/${l.productId}`} className="wp-link">{l.name}</Link> : l.name}
              </span>
              <span style={{ fontFamily: MONO, color: l.hsCode ? undefined : RED }}>{l.hsCode ? `HS ${l.hsCode}` : "No HS code"}</span>
              <span className="wp-muted">
                {[HS_SOURCE[l.hsSource], l.description ? `declared as “${l.description}”` : "declared by its product name", l.manufacturerCountry ? `made in ${l.manufacturerCountry}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {editable(l) && editing?.index !== i && (
                <button type="button" className="wp-link" style={LINK_BTN} onClick={() => startEdit(l, i)}>
                  Change description / HS code
                </button>
              )}
            </div>
            {editing?.index === i && (
              <div style={{ margin: "6px 0 4px", padding: "8px 10px", border: "1px solid #dcdcde", background: "#f6f7f7", maxWidth: 460 }}>
                <label htmlFor={`dhl-desc-${i}`} className="wp-flabel" style={{ display: "block", marginBottom: 4 }}>
                  Customs description for {editing.name}
                </label>
                <input
                  id={`dhl-desc-${i}`}
                  className="wp-input"
                  maxLength={200}
                  placeholder="e.g. Men's leather jacket"
                  aria-describedby={`dhl-desc-${i}-hint`}
                  value={editing.description}
                  onChange={(e) => { const description = e.target.value; setEditing((s) => ({ ...s, description })); }}
                />
                <p id={`dhl-desc-${i}-hint`} className="wp-muted" style={{ margin: "6px 0 10px" }}>
                  The name DHL prints for this item on the customs invoice. Empty uses the product name.
                </p>
                <label htmlFor={`dhl-hs-${i}`} className="wp-flabel" style={{ display: "block", marginBottom: 4 }}>
                  HS code
                </label>
                <HsCodePicker
                  id={`dhl-hs-${i}`}
                  inputId={`dhl-hs-${i}-manual`}
                  hintId={`dhl-hs-${i}-hint`}
                  value={editing.value}
                  onChange={(value) => setEditing((e) => ({ ...e, value }))}
                  hsCodes={hsCodes}
                />
                <p id={`dhl-hs-${i}-hint`} className="wp-muted" style={{ margin: "6px 0 0" }}>
                  Both are saved to the product, so its later orders have them too.
                </p>
                {error && <ErrorText>{error}</ErrorText>}
                <div style={{ ...ROW_FLEX, marginTop: 8 }}>
                  <button type="button" className="wp-btn wp-btn-primary" disabled={saving} onClick={save}>
                    {saving ? "Saving…" : "Save to product"}
                  </button>
                  <button type="button" className="wp-btn" disabled={saving} onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {missing > 0 && (
        <p style={{ margin: "8px 0 0", color: "#614200" }}>
          {missing === lines.length ? "None of these lines has an HS code" : `${plural(missing, "line")} ${missing === 1 ? "has" : "have"} no HS code`}
          , so the customs invoice goes out without one.{" "}
          {canEdit ? "Use “Change description / HS code” on the line" : "Add it in the product’s Customs tab"}, or set a store default in{" "}
          <Link href={SETTINGS_HREF} className="wp-link">Settings › Shipping › DHL Express</Link>.
        </p>
      )}
    </Row>
  );
}

// ─── the box ────────────────────────────────────────────────────────────────────────────────────

export default function DhlShipmentBox({ order, canEdit, onSaved, onNotice }) {
  const orderId = order._id;
  const savedNumber = order.dhl?.shipmentTrackingNumber || "";
  const [reloads, setReloads] = useState(0);
  const loadKey = `${orderId}|${savedNumber}|${reloads}`;
  const [result, setResult] = useState({ key: "", orderId: null, data: null, error: "" });

  useEffect(() => {
    let cancelled = false;
    callDhl(orderId)
      .then(({ ok, data }) => {
        if (cancelled) return;
        setResult({ key: loadKey, orderId, data: ok ? data : null, error: ok ? "" : data.error || "The DHL details could not be loaded." });
      })
      .catch(() => {
        if (!cancelled) setResult({ key: loadKey, orderId, data: null, error: "The DHL details could not be loaded. Check the connection and try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, loadKey]);

  // While a reload is on its way, the last answer for this order stays on screen (never another order's).
  const info = result.orderId === orderId ? result.data : null;
  const shipment = info?.shipment || null;

  // A shipment just created (or discarded: null) shows at once; then the box reloads what the server holds.
  const showShipment = (next) => {
    setResult((r) => (r.data ? { ...r, data: { ...r.data, shipment: next } } : r));
    setReloads((n) => n + 1);
  };

  let body;
  if (!info) {
    body =
      result.key === loadKey && result.error ? (
        <div style={ROW_FLEX}>
          <ErrorText>{result.error}</ErrorText>
          <button type="button" className="wp-btn" onClick={() => setReloads((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <p className="wp-muted" style={{ margin: 0 }}>Loading DHL…</p>
      );
  } else if (shipment) {
    body = (
      <ShipmentView
        key={shipment.shipmentTrackingNumber || "shipment"}
        orderId={orderId}
        info={info}
        shipment={shipment}
        canEdit={canEdit}
        onPickupChanged={() => setReloads((n) => n + 1)}
        onDiscarded={() => showShipment(null)}
        onSaved={onSaved}
        onNotice={onNotice}
      />
    );
  } else if (!info.enabled) {
    body = <DhlOff />;
  } else if (Array.isArray(info.problems) && info.problems.length > 0) {
    body = <Problems problems={info.problems} />;
  } else {
    body = (
      <CreateForm
        // Re-created with fresh defaults after every load.
        key={result.key}
        orderId={orderId}
        info={info}
        canEdit={canEdit}
        onCreated={showShipment}
        onSaved={onSaved}
        onNotice={onNotice}
      />
    );
  }

  return (
    <Postbox title="DHL Express" id="dhl-shipment" aside={info?.enabled && info.environment === "test" ? <Badge>TEST MODE</Badge> : null}>
      {body}
    </Postbox>
  );
}

// ─── no shipment yet: the form ──────────────────────────────────────────────────────────────────

function CreateForm({ orderId, info, canEdit, onCreated, onSaved, onNotice }) {
  const defaults = info.defaults || {};
  const products = Array.isArray(info.products) ? info.products : [];
  const domestic = !!info.domestic;
  const currency = defaults.currency || "";
  const [parcels, setParcels] = useState(() =>
    (Array.isArray(defaults.packages) && defaults.packages.length > 0 ? defaults.packages : [{}]).slice(0, MAX_PARCELS).map(toParcelInput)
  );
  const [plannedDate, setPlannedDate] = useState(defaults.plannedDate || "");
  // Book the DHL courier together with the label (times and place from Settings › Shipping › DHL Express).
  const [withPickup, setWithPickup] = useState(false);
  const [productCode, setProductCode] = useState(defaults.productCode || products[0]?.code || "");
  const [declaredValue, setDeclaredValue] = useState(asInput(defaults.declaredValue));
  const [rates, setRates] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  // DHL's prices are for these parcels on this date: changing either clears them.
  const changeParcels = (next) => {
    setParcels(next);
    setRates(null);
  };
  const setParcelField = (index, key, value) => changeParcels(parcels.map((p, i) => (i === index ? { ...p, [key]: value } : p)));
  const addParcel = () => changeParcels([...parcels, { ...parcels[parcels.length - 1] }]);
  const removeParcel = (index) => changeParcels(parcels.filter((_, i) => i !== index));

  // The account's services, plus a service picked from DHL's prices that isn't among them.
  const extra =
    productCode && !products.some((p) => p.code === productCode)
      ? [{ code: productCode, label: (rates || []).find((r) => r.productCode === productCode)?.productName || productCode }]
      : [];
  const services = [...products.map((p) => ({ code: p.code, label: p.label || p.code })), ...extra];

  const getPrices = async () => {
    setError("");
    const { packages, error: problem } = readParcels(parcels);
    if (problem) return setError(problem);
    setBusy("rates");
    try {
      const { ok, data } = await callDhl(orderId, { method: "POST", body: { action: "rates", packages, plannedDate } });
      if (!ok) return setError(data.error || "DHL's prices could not be fetched.");
      setRates(Array.isArray(data.rates) ? data.rates : []);
    } catch {
      setError("DHL's prices could not be fetched. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const create = async () => {
    setError("");
    const { packages, error: problem } = readParcels(parcels);
    if (problem) return setError(problem);
    const value = declaredValue.trim() === "" ? undefined : Number(declaredValue);
    if (!domestic && value !== undefined && !(value > 0)) return setError("Enter a declared customs value above 0.");
    const n = packages.length;
    const confirmed = await confirmDialog({
      title: "Create DHL shipment?",
      message:
        info.environment === "production"
          ? `DHL will create a real shipment with ${plural(n, "parcel")} and bill your DHL account once ${n === 1 ? "it is" : "they are"} collected.`
          : "Test mode: DHL makes a sample label only. No parcel is booked.",
      confirmLabel: "Create shipment",
    });
    if (!confirmed) return;
    setBusy("create");
    try {
      const { ok, data } = await callDhl(orderId, {
        method: "POST",
        body: { action: "create", packages, plannedDate, declaredValue: domestic ? undefined : value, productCode: productCode || undefined, pickup: withPickup },
      });
      if (!ok) return setError(data.error || "The DHL shipment could not be created.");
      onCreated(data.shipment || null);
      onSaved?.(data.order);
      // DHL doesn't collect on the chosen day (after today's cut-off, a Sunday): the server booked the next day it does.
      const moved = data.pickupMoved && data.pickupDate
        ? ` DHL wasn't collecting on the chosen day, so the pickup date is ${new Date(`${data.pickupDate}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}.`
        : "";
      const pickupText = data.pickup ? ` Courier pickup ${data.pickup.confirmationNumber} booked: ${pickupWhen(data.pickup)}.` : "";
      onNotice?.({
        type: data.pickupWarning ? "warning" : "success",
        text: (data.testMode
          ? "Test DHL label created (sample only)."
          : `DHL shipment ${data.shipment?.shipmentTrackingNumber || ""} created. Print the label, then use Shipment tracking to email the customer.`) + moved + pickupText + (data.pickupWarning ? ` ${data.pickupWarning}` : ""),
      });
    } catch {
      setError("The DHL shipment could not be created. Please try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <fieldset disabled={!canEdit} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <Row label="Parcels">
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {parcels.map((p, i) => {
            const n = i + 1;
            return (
              <div key={i} role="group" aria-label={`Parcel ${n}`} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {parcels.length > 1 && <span className="wp-muted" style={{ minWidth: 62 }}>Parcel {n}</span>}
                <input
                  type="number"
                  className="wp-input"
                  min="0.1"
                  step="0.1"
                  inputMode="decimal"
                  value={p.weight}
                  onChange={(e) => setParcelField(i, "weight", e.target.value)}
                  aria-label={`Parcel ${n} weight in kg`}
                  placeholder="kg"
                  style={{ width: 84 }}
                />
                <span className="wp-muted">kg</span>
                {DIMS.map((key, d) => (
                  <Fragment key={key}>
                    {d > 0 && <span className="wp-muted" aria-hidden="true">×</span>}
                    <input
                      type="number"
                      className="wp-input"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      value={p[key]}
                      onChange={(e) => setParcelField(i, key, e.target.value)}
                      aria-label={`Parcel ${n} ${key} in cm`}
                      placeholder={key[0].toUpperCase()}
                      style={{ width: 66 }}
                    />
                  </Fragment>
                ))}
                <span className="wp-muted">cm</span>
                {canEdit && parcels.length > 1 && (
                  <button
                    type="button"
                    className="wp-link"
                    style={{ ...LINK_BTN, color: RED, marginLeft: 4 }}
                    onClick={() => removeParcel(i)}
                    aria-label={`Remove parcel ${n}`}
                  >
                    Remove
                  </button>
                )}
              </div>
            );
          })}
          {canEdit && parcels.length < MAX_PARCELS && (
            <button type="button" className="wp-link" style={{ ...LINK_BTN, alignSelf: "flex-start" }} onClick={addParcel}>
              + Add parcel
            </button>
          )}
        </div>
        <p className="wp-muted wp-ship-hint">Weight in kg and length × width × height in cm, as packed (up to {MAX_PARCELS} parcels).</p>
      </Row>

      <Row label="Ship date" htmlFor="dhl-ship-date">
        <DatePicker
          id="dhl-ship-date"
          className="wp-input"
          required
          value={plannedDate}
          onChange={(e) => {
            setPlannedDate(e.target.value);
            setRates(null);
          }}
          style={{ width: 170 }}
        />
        <p className="wp-muted wp-ship-hint">The day the parcel is handed to DHL.</p>
      </Row>

      <Row label="Service" htmlFor="dhl-service">
        <div style={ROW_FLEX}>
          <ThemedSelect
            id="dhl-service"
            className="wp-select"
            value={productCode}
            onChange={(e) => setProductCode(e.target.value)}
            placeholder="Choose a service"
            style={{ width: 300, maxWidth: "100%" }}
          >
            {services.map((s) => (
              <option key={s.code} value={s.code}>{serviceName(s.code, s.label)}</option>
            ))}
          </ThemedSelect>
          <span className="wp-muted">
            {domestic ? "Domestic" : "International"}
            {info.receiverCountryCode ? ` (to ${info.receiverCountryCode})` : ""}
          </span>
        </div>
      </Row>

      {!domestic && (
        <Row label="Declared customs value" htmlFor="dhl-declared-value">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              id="dhl-declared-value"
              type="number"
              className="wp-input"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={declaredValue}
              onChange={(e) => setDeclaredValue(e.target.value)}
              style={{ width: 140 }}
            />
            {currency && <span className="wp-muted">{currency}</span>}
          </div>
          <p className="wp-muted wp-ship-hint">What the customer paid for the items, after discounts. DHL prints it on the customs invoice.</p>
        </Row>
      )}

      {!domestic && <CustomsLines lines={info.customs} canEdit={canEdit} />}

      <Row label="Courier pickup">
        <label className="wp-check" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <input type="checkbox" checked={withPickup} onChange={(e) => setWithPickup(e.target.checked)} />
          <span>Book a DHL courier to collect this parcel</span>
        </label>
        <p className="wp-muted wp-ship-hint">
          {withPickup
            ? `On the ship date, ready from ${info.pickupDefaults?.readyTime || "10:00"}, closing ${info.pickupDefaults?.closeTime || "18:00"}, at ${info.pickupDefaults?.location || "Reception"}. `
            : "Leave it off if DHL already collects daily, or to book one pickup for the day's labels in Orders › DHL Pickups. "}
          <Link href={SETTINGS_HREF} className="wp-link">Change the pickup defaults</Link>
        </p>
      </Row>

      <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
        {rates && <RatesTable rates={rates} selected={productCode} onUse={setProductCode} />}
        <ErrorText>{error}</ErrorText>
        <div style={ROW_FLEX}>
          <button type="button" className="wp-btn" onClick={getPrices} disabled={!!busy}>
            {busy === "rates" ? "Getting prices…" : "Get DHL prices"}
          </button>
          <button type="button" className="wp-btn wp-btn-primary" onClick={create} disabled={!!busy}>
            {busy === "create" ? "Creating…" : "Create shipment"}
          </button>
          {info.environment === "test" && <span className="wp-muted">Test mode: DHL makes a sample label only.</span>}
        </div>
      </div>
    </fieldset>
  );
}

function RatesTable({ rates, selected, onUse }) {
  if (rates.length === 0) {
    return <p className="wp-muted" style={{ margin: 0 }}>DHL offered no services for these parcels on this date.</p>;
  }
  return (
    <div style={{ overflowX: "auto", border: "1px solid #dcdcde" }}>
      <table className="wp-list-table">
        <caption className="sr-only">DHL prices</caption>
        <thead>
          <tr>
            <th scope="col">Service</th>
            <th scope="col" className="wp-num">Price</th>
            <th scope="col">Estimated delivery</th>
            <th scope="col" className="wp-num">Transit days</th>
            <th scope="col"><span className="sr-only">Choose</span></th>
          </tr>
        </thead>
        <tbody>
          {rates.map((r, i) => {
            const isSelected = !!r.productCode && r.productCode === selected;
            return (
              <tr key={r.productCode || i} className={isSelected ? "is-selected" : undefined}>
                <td>
                  <span className="wp-strong">{r.productName || r.productCode}</span>
                  {r.productName && r.productName !== r.productCode && <span className="wp-muted"> · {r.productCode}</span>}
                </td>
                <td className="wp-num" style={{ whiteSpace: "nowrap" }}>{money(r.price, r.currency)}</td>
                <td>{formatWhen(r.estimatedDelivery, ETA) || "—"}</td>
                <td className="wp-num">{r.transitDays ?? "—"}</td>
                <td style={{ textAlign: "right" }}>
                  {isSelected ? (
                    <span className="wp-muted">Selected</span>
                  ) : (
                    <button type="button" className="wp-btn" onClick={() => onUse(r.productCode)} disabled={!r.productCode}>
                      Use
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── courier pickup of a created label ──────────────────────────────────────────────────────────

const PICKUP_KIND = { label: "booked with the label", order: "for this label", day: "shared with the day's labels" };

/** The label's courier pickup: what is booked (book / change / cancel) or was collected, or nothing yet (book one). */
function PickupRow({ orderId, info, canEdit, onChanged, onNotice }) {
  const pickup = info.pickup || null;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const progress = pickupProgress(pickup, orderId);
  const others = pickup ? Math.max(0, (pickup.shipments || []).length - 1) : 0;

  const open = () => {
    setError("");
    setForm(pickup
      ? { date: pickup.date, readyTime: pickup.readyTime, closeTime: pickup.closeTime, location: pickup.location, locationType: pickup.locationType || "business", instructions: pickup.instructions || "" }
      : pickupFormFrom(info.pickupDefaults, info.today || ""));
    setEditing(true);
  };

  const save = async () => {
    setError("");
    setBusy("save");
    try {
      const { ok, data } = await callDhl(orderId, { method: "POST", body: { action: pickup ? "pickup-change" : "pickup-book", ...form } });
      if (!ok) return setError(data.error || "DHL could not book the pickup.");
      setEditing(false);
      onNotice?.({ type: "success", text: `DHL pickup ${data.pickup?.confirmationNumber || ""} ${pickup ? "changed" : "booked"}: ${pickupWhen(data.pickup)}.` });
      onChanged?.();
    } catch {
      setError("DHL could not be reached. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const cancel = async () => {
    setError("");
    const confirmed = await confirmDialog({
      title: "Cancel the DHL pickup?",
      message: others
        ? `This pickup also collects ${plural(others, "other label")}: the courier won't come for any of them. Book a new pickup for the ones still to go.`
        : "The courier won't come for this parcel. You can book a new pickup later.",
      confirmLabel: "Cancel pickup",
      danger: true,
    });
    if (!confirmed) return;
    setBusy("cancel");
    try {
      const { ok, data } = await callDhl(orderId, { method: "POST", body: { action: "pickup-cancel", reason: "Not needed" } });
      if (!ok) return setError(data.error || "DHL could not cancel the pickup.");
      onNotice?.({ type: "success", text: `DHL pickup ${pickup.confirmationNumber} cancelled.` });
      onChanged?.();
    } catch {
      setError("DHL could not be reached. Please try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <Row label="Courier pickup">
      {pickup ? (
        <div>
          <div style={ROW_FLEX}>
            <strong>{pickupWhen(pickup)}</strong>
            <span className="wp-muted" style={{ fontFamily: MONO }}>#{pickup.confirmationNumber}</span>
            {pickup.environment !== "production" && <Badge>TEST: no courier comes</Badge>}
            {progress.locked && <strong style={{ color: GREEN }}>Collected</strong>}
          </div>
          {progress.note && <p style={{ margin: "2px 0 0" }}>{progress.note}</p>}
          {progress.warning && <p role="alert" style={{ margin: "4px 0 0", color: RED, fontWeight: 600 }}>{progress.warning}</p>}
          <p className="wp-muted" style={{ margin: "2px 0 0" }}>
            {PICKUP_KIND[pickup.kind] || ""}
            {others ? ` (${plural(others, "other label")} in the same pickup)` : ""}
            {pickup.instructions ? ` · note: ${pickup.instructions}` : ""}
          </p>
          {(pickup.warnings || []).map((w, i) => <p key={i} style={{ margin: "2px 0 0", color: "#614200" }}>{w}</p>)}
        </div>
      ) : (
        <span className="wp-muted">No courier pickup booked.</span>
      )}
      {editing && form && (
        <div style={{ margin: "8px 0 0", padding: "10px 12px", border: "1px solid #dcdcde", background: "#f6f7f7" }}>
          <DhlPickupFields idPrefix="dhl-order-pickup" value={form} onChange={setForm} today={info.today} disabled={busy === "save"} />
          {pickup && others > 0 && <p className="wp-muted" style={{ margin: "8px 0 0" }}>The change applies to all {others + 1} labels of this pickup.</p>}
          <div style={{ ...ROW_FLEX, marginTop: 10 }}>
            <button type="button" className="wp-btn wp-btn-primary" onClick={save} disabled={busy === "save"}>
              {busy === "save" ? "Asking DHL…" : pickup ? "Save pickup" : "Book pickup"}
            </button>
            <button type="button" className="wp-btn" onClick={() => setEditing(false)} disabled={busy === "save"}>Close</button>
          </div>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {canEdit && !editing && (
        <div style={{ ...ROW_FLEX, marginTop: 6 }}>
          {!progress.locked && <button type="button" className="wp-btn" onClick={open}>{pickup ? "Change pickup" : "Book pickup"}</button>}
          {pickup && !progress.locked && (
            <button type="button" className="wp-link" style={{ ...LINK_BTN, color: RED }} onClick={cancel} disabled={busy === "cancel"}>
              {busy === "cancel" ? "Cancelling…" : "Cancel pickup"}
            </button>
          )}
          <Link href="/admin/orders/dhl-pickups" className="wp-link">All pickups</Link>
        </div>
      )}
    </Row>
  );
}

// ─── shipment created ───────────────────────────────────────────────────────────────────────────

function ShipmentView({ orderId, info, shipment, canEdit, onPickupChanged, onDiscarded, onSaved, onNotice }) {
  const number = shipment.shipmentTrackingNumber || "";
  const real = shipment.environment === "production";
  const docs = Array.isArray(shipment.documents) ? shipment.documents : [];
  const hasLabel = docs.length === 0 || docs.some((d) => d.typeCode === "label");
  const hasInvoice = docs.some((d) => d.typeCode === "invoice");
  const parcels = Array.isArray(shipment.packages) ? shipment.packages : [];
  const totalWeight = parcels.reduce((sum, p) => sum + (Number(p?.weight) || 0), 0);
  const product = (Array.isArray(info.products) ? info.products : []).find((p) => p.code === shipment.productCode);
  const [copied, setCopied] = useState(false);
  const [tracking, setTracking] = useState(null);
  const [trackError, setTrackError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const copy = () => {
    navigator.clipboard?.writeText(number).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  const refreshTracking = async () => {
    setTrackError("");
    setBusy("track");
    try {
      const { ok, data } = await callDhl(orderId, { path: "/track" });
      if (!ok) return setTrackError(data.error || "DHL tracking could not be loaded.");
      setTracking(data.tracking || { events: [] });
      if (data.pickupUpdated) onPickupChanged?.();
    } catch {
      setTrackError("DHL tracking could not be loaded. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const discard = async () => {
    setError("");
    const confirmed = await confirmDialog({
      title: "Discard this DHL shipment?",
      message: "Only do this if the parcel was never handed to DHL: an unused label simply expires and isn't billed. The label and invoice are deleted from this order.",
      confirmLabel: "Discard",
      danger: true,
    });
    if (!confirmed) return;
    setBusy("discard");
    try {
      const { ok, data } = await callDhl(orderId, { method: "DELETE" });
      if (!ok) return setError(data.error || "The DHL shipment could not be discarded.");
      onDiscarded();
      onSaved?.(data.order);
      onNotice?.(data.warning ? { type: "warning", text: data.warning } : { type: "success", text: "DHL shipment discarded." });
    } catch {
      setError("The DHL shipment could not be discarded. Please try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div>
      <Row label="Tracking number">
        <div style={ROW_FLEX}>
          <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 600, color: "#1d2327", wordBreak: "break-all" }}>{number || "—"}</span>
          {number && (
            <button type="button" className="wp-link" style={LINK_BTN} onClick={copy}>
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          )}
          {!real && <Badge>TEST LABEL: not a real shipment</Badge>}
        </div>
      </Row>

      <Row label="Service">{shipment.productCode ? serviceName(shipment.productCode, product?.label) : "—"}</Row>

      <Row label="Parcels">
        {parcels.length > 0 ? (
          <>
            {plural(parcels.length, "parcel")}
            {parcels.length > 1 && totalWeight > 0 ? `, ${kg(totalWeight)} in all` : ""}
            <ul style={{ listStyle: "none", margin: "2px 0 0", padding: 0 }}>
              {parcels.map((p, i) => (
                <li key={p?.trackingNumber || i} className="wp-muted" style={{ fontSize: 12 }}>
                  {parcels.length > 1 ? `Parcel ${i + 1}: ` : ""}
                  {parcelText(p)}
                </li>
              ))}
            </ul>
          </>
        ) : (
          "—"
        )}
      </Row>

      {shipment.estimatedDelivery && <Row label="Estimated delivery">{formatDay(shipment.estimatedDelivery)}</Row>}

      <Row label="Created">
        {formatWhen(shipment.createdAt) || "—"}
        {shipment.createdBy?.name ? ` by ${shipment.createdBy.name}` : ""}
      </Row>

      {hasLabel && (
        <Row label="Label">
          <DocumentActions orderId={orderId} type="label" title="DHL label" number={number} primary />
        </Row>
      )}
      {hasInvoice && (
        <Row label="Customs invoice">
          <DocumentActions orderId={orderId} type="invoice" title="DHL customs invoice" number={number} />
        </Row>
      )}

      <PickupRow orderId={orderId} info={info} canEdit={canEdit && info.enabled} onChanged={onPickupChanged} onNotice={onNotice} />

      <Row label="Tracking">
        <div style={ROW_FLEX}>
          <button type="button" className="wp-btn" onClick={refreshTracking} disabled={busy === "track"}>
            {busy === "track" ? "Checking DHL…" : "Refresh tracking"}
          </button>
          {/* dhl.com refuses to be shown inside a frame (X-Frame-Options), so its tracking page opens in a new tab. */}
          {real && shipment.trackingUrl && (
            <OffsiteLink href={shipment.trackingUrl} className="wp-link">Track on dhl.com</OffsiteLink>
          )}
        </div>
        {trackError && <p role="alert" style={{ margin: "6px 0 0", color: RED }}>{trackError}</p>}
        {tracking ? (
          <TrackingResult tracking={tracking} />
        ) : (
          shipment.lastStatus && (
            <p className="wp-muted" style={{ margin: "6px 0 0" }}>
              Last status: {shipment.lastStatus}
              {shipment.lastTrackedAt ? ` (checked ${formatWhen(shipment.lastTrackedAt)})` : ""}
            </p>
          )
        )}
      </Row>

      <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
        <ErrorText>{error}</ErrorText>
        {canEdit && (
          <button type="button" className="wp-link" style={{ ...LINK_BTN, color: RED }} onClick={discard} disabled={busy === "discard"}>
            {busy === "discard" ? "Discarding…" : "Discard shipment"}
          </button>
        )}
        {!info.enabled && <DhlOff />}
      </div>
    </div>
  );
}

/** View (preview panel), print (hidden iframe) and download one of the shipment's PDFs, served by our own API. */
function DocumentActions({ orderId, type, title, number, primary = false }) {
  const url = dhlUrl(orderId, `/document?type=${type}`);
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="wp-btn" onClick={() => openPreview({ url, title })}>
        View {type}
      </button>
      <button type="button" className={primary ? "wp-btn wp-btn-primary" : "wp-btn"} onClick={() => printUrl(url)}>
        Print {type}
      </button>
      <button type="button" className="wp-btn" onClick={() => downloadUrl(url, `DHL-${type}-${number || orderId}.pdf`)} aria-label={`Download ${type}`}>
        Download
      </button>
    </div>
  );
}

function TrackingResult({ tracking }) {
  const list = Array.isArray(tracking.events) ? tracking.events : [];
  // Newest first: the API sends them that way; sorted again when each event says when it happened.
  const events = list.every((e) => Number.isFinite(e?.timestamp)) ? [...list].sort((a, b) => b.timestamp - a.timestamp) : list;
  return (
    <div style={{ marginTop: 8 }}>
      <p style={{ margin: 0 }}>
        <span className="wp-strong" style={tracking.delivered ? { color: GREEN } : undefined}>{tracking.status || "No scans yet"}</span>
        {!tracking.delivered && tracking.estimatedDelivery && (
          <span className="wp-muted"> · Estimated delivery {formatDay(tracking.estimatedDelivery)}</span>
        )}
      </p>
      {events.length > 0 ? (
        <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0, maxHeight: 260, overflowY: "auto" }}>
          {events.map((e, i) => (
            <li key={i} style={{ padding: "5px 0", borderTop: "1px solid #f0f0f1", fontSize: 13 }}>
              <span className="wp-muted" style={{ whiteSpace: "nowrap" }}>{formatWhen(e.at) || "—"}</span>
              {" — "}
              {e.description || e.code || "Scan"}
              {e.location ? <span className="wp-muted"> — {e.location}</span> : null}
              {e.signedBy ? <span className="wp-muted"> (signed by {e.signedBy})</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="wp-muted" style={{ margin: "4px 0 0" }}>DHL has no scans for this shipment yet.</p>
      )}
    </div>
  );
}
