"use client";

// Settings › Shipping › DHL Express. Loads and saves /api/admin/shipping/dhl. "Test connection" asks
// /api/admin/shipping/dhl/test to check the SAVED settings against DHL, so it saves unsaved edits first.

import { useState, useEffect, useCallback } from "react";
import { toast } from "react-hot-toast";
import { Save, Loader2, PlugZap } from "lucide-react";
import { Page, PageHeader, Notice } from "@/components/admin/ui";
import RequirePermission from "@/components/admin/RequirePermission";
import ShippingTaxTabs from "@/components/admin/settings/ShippingTaxTabs";
import DhlUndertakingSettings from "@/components/admin/settings/DhlUndertakingSettings";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import OffsiteLink from "@/components/ui/OffsiteLink";
import { COUNTRIES } from "@/lib/countries";
import { DHL_PRODUCTS, DHL_INCOTERMS, DHL_REGISTRATION_TYPES, MAX_REGISTRATION_NUMBERS, taxNumberError, taxNumberIssuer } from "@/lib/dhl/payload";
import { PICKUP_LOCATION_TYPES, pickupDefaults, pickupFormError } from "@/lib/dhl/pickup";
import TimePicker from "@/components/ui/TimePicker";
import Link from "next/link";

// ─── Shared WordPress input styles (kept identical to the shipping/tax pages) ─
const inp = "wp-input wp-full";
const sel = "wp-select wp-full";
const lbl = "wp-label";

const GREEN = "#008a20";
const RED = "#b32d2e";

// The environment variable each credential falls back to when the field here is empty (src/lib/dhl/client.js).
const ENV_VARS = { username: "DHL_API_USERNAME", password: "DHL_API_PASSWORD", accountNumber: "DHL_ACCOUNT_NUMBER" };

const PARCEL_FIELDS = [
  // [key, label, step, min]
  ["weight", "Weight (kg)", "any", "0.001"],
  ["length", "Length (cm)", "1", "1"],
  ["width", "Width (cm)", "1", "1"],
  ["height", "Height (cm)", "1", "1"],
];

// ─── Label-left form row ───────────────────────────────────────────────────────
function FRow({ label, htmlFor, hint: hintText, children }) {
  return (
    <div className="wp-frow">
      {htmlFor ? (
        <label className="wp-flabel" htmlFor={htmlFor}>{label}</label>
      ) : (
        <span className="wp-flabel">{label}</span>
      )}
      <div className="min-w-0" style={{ flex: "1 1 320px", maxWidth: 520 }}>{children}</div>
      {hintText && <p className="wp-hint">{hintText}</p>}
    </div>
  );
}

// ─── WordPress Style Toggle (switch) ───────────────────────────────────────────
function Toggle({ on, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={`inline-flex items-center min-h-[40px] bg-transparent border-0 p-0 ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <span className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${on ? "bg-[#2271b1]" : "bg-[#8c8f94]"}`}>
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            on ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}

/**
 * The editable form for the settings the API returns. A credential set on the server (environment variable) stays
 * empty here, so saving the form never copies it into the database: an empty field keeps using the server's value.
 */
function toForm(s = {}) {
  const sh = s.shipper || {};
  const pk = s.defaultPackage || {};
  const fromServer = (key) => s.sources?.[key] === "env";
  const num = (v, fallback) => (v === null || v === undefined || v === "" ? fallback : String(v));
  return {
    enabled: s.enabled === true,
    environment: s.environment === "production" ? "production" : "test",
    username: fromServer("username") ? "" : s.username || "",
    password: "", // only a NEW password the admin types: the saved one never reaches the browser
    accountNumber: fromServer("accountNumber") ? "" : s.accountNumber || "",
    productCodeInternational: s.productCodeInternational || "P",
    productCodeDomestic: s.productCodeDomestic || "N",
    incoterm: s.incoterm || "DAP",
    contentsDescription: s.contentsDescription || "",
    hsCode: s.hsCode || "",
    manufacturerCountry: s.manufacturerCountry || "PK",
    shipper: {
      companyName: sh.companyName || "",
      fullName: sh.fullName || "",
      phone: sh.phone || "",
      email: sh.email || "",
      addressLine1: sh.addressLine1 || "",
      addressLine2: sh.addressLine2 || "",
      cityName: sh.cityName || "",
      postalCode: sh.postalCode || "",
      countryCode: sh.countryCode || "PK",
      registrationNumbers: (Array.isArray(sh.registrationNumbers) ? sh.registrationNumbers : []).map((r) => ({
        typeCode: r.typeCode || "VAT",
        number: r.number || "",
        issuerCountryCode: r.issuerCountryCode || sh.countryCode || "PK",
      })),
    },
    pickup: pickupDefaults(s.pickup),
    defaultPackage: {
      weight: num(pk.weight, "2"),
      length: num(pk.length, "40"),
      width: num(pk.width, "30"),
      height: num(pk.height, "10"),
    },
  };
}

/** The PUT body: parcel sizes as numbers, and the password only when the admin typed a new one (empty = keep). */
function toPayload(form) {
  const { password, defaultPackage, ...rest } = form;
  const newPassword = password.trim();
  return {
    ...rest,
    defaultPackage: {
      weight: Number(defaultPackage.weight),
      length: Number(defaultPackage.length),
      width: Number(defaultPackage.width),
      height: Number(defaultPackage.height),
    },
    ...(newPassword ? { password: newPassword } : {}),
  };
}

/** What stops the form being saved, as one sentence ("" when it can be saved). */
function formProblem(form) {
  const p = form.defaultPackage;
  const weight = Number(p.weight);
  if (!(weight >= 0.001) || weight > 1000) return "Default parcel: enter a weight between 0.001 and 1000 kg.";
  if (["length", "width", "height"].some((k) => !(Number(p[k]) >= 1) || Number(p[k]) > 1000)) {
    return "Default parcel: enter a length, width and height between 1 and 1000 cm.";
  }
  const email = form.shipper.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid shipping-from email.";
  if (!email && !form.shipper.phone.trim()) return "Enter a shipping-from email: DHL contacts you there about a shipment.";
  const pickupProblem = pickupFormError(form.pickup);
  if (pickupProblem) return `Courier pickup: ${pickupProblem}`;
  for (const [i, r] of form.shipper.registrationNumbers.entries()) {
    const problem = taxNumberError(r.number, `Tax number ${i + 1}`);
    if (problem) return problem;
  }
  return "";
}

/** DHL_PRODUCTS, plus the services the last test found on the account, plus a chosen code that is in neither. */
function serviceOptions(testedProducts, chosenCodes) {
  const list = DHL_PRODUCTS.map((p) => ({ code: p.code, label: `${p.code}: ${p.label}` }));
  const add = (code, label) => {
    if (code && !list.some((o) => o.code === code)) list.push({ code, label });
  };
  (testedProducts || []).forEach((p) => add(p?.productCode, `${p?.productCode}: ${p?.productName || "DHL service"}`));
  chosenCodes.forEach((code) => add(code, `${code}: saved service code`));
  return list;
}

const incotermOptions = (code) =>
  code && !DHL_INCOTERMS.some((o) => o.code === code) ? [...DHL_INCOTERMS, { code, label: code }] : DHL_INCOTERMS;

const countryOptions = (code) =>
  code && !COUNTRIES.some((c) => c.code === code) ? [...COUNTRIES, { code, name: code }] : COUNTRIES;

function formatDateTime(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function formatPrice(price, currency) {
  if (typeof price !== "number" || !Number.isFinite(price)) return "—";
  const amount = price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${amount} ${currency}` : amount;
}

// ─── Main DHL Express Settings Page ───────────────────────────────────────────
/** The saved DHL settings (no password), or an error with a message for the page. */
async function fetchDhlSettings() {
  const res = await fetch("/api/admin/shipping/dhl", { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.settings) throw new Error(data.error || "Could not load the DHL Express settings.");
  return data.settings;
}

export default function DhlExpressSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // The settings as the server last returned them (hasPassword, sources, lastTest and the values in use).
  const [settings, setSettings] = useState({});
  const [form, setForm] = useState(() => toForm());
  // The form as last loaded or saved: the page has unsaved changes when `form` differs from it.
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removingPassword, setRemovingPassword] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const dirty = saved !== null && JSON.stringify(form) !== JSON.stringify(saved);
  const busy = saving || testing || removingPassword;

  const applySettings = useCallback((s) => {
    const next = toForm(s);
    setSettings(s);
    setForm(next);
    setSaved(next);
  }, []);

  // State is only set in the promise callbacks (react-hooks/set-state-in-effect); `isActive` drops a late answer
  // after the page has unmounted.
  const load = useCallback((isActive = () => true) => fetchDhlSettings()
    .then((s) => {
      if (!isActive()) return;
      applySettings(s);
      setLoadError("");
    })
    .catch((e) => {
      if (isActive()) setLoadError(e.message || "Could not load the DHL Express settings.");
    })
    .finally(() => {
      if (isActive()) setLoading(false);
    }), [applySettings]);

  useEffect(() => {
    let active = true;
    load(() => active);
    return () => { active = false; };
  }, [load]);

  const retryLoad = () => {
    setLoading(true);
    setLoadError("");
    load();
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setShipper = (k, v) => setForm((f) => ({ ...f, shipper: { ...f.shipper, [k]: v } }));
  // Tax numbers (VAT, EORI...): one row each, with its type, number and the country that issued it.
  const setTaxRows = (update) => setForm((f) => ({ ...f, shipper: { ...f.shipper, registrationNumbers: update(f.shipper.registrationNumbers) } }));
  const setTaxRow = (i, patch) => setTaxRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const removeTaxRow = (i) => setTaxRows((rows) => rows.filter((_, j) => j !== i));
  const addTaxRow = () => setTaxRows((rows) => [...rows, { typeCode: rows.length ? "EOR" : "VAT", number: "", issuerCountryCode: form.shipper.countryCode || "PK" }]);
  const setPickup = (k, v) => setForm((f) => ({ ...f, pickup: { ...f.pickup, [k]: v } }));
  const setParcel = (k, v) => setForm((f) => ({ ...f, defaultPackage: { ...f.defaultPackage, [k]: v } }));

  /** Saves the form. Returns true when it was saved. */
  const save = async () => {
    const problem = formProblem(form);
    if (problem) {
      toast.error(problem);
      return false;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/shipping/dhl", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(form)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Could not save the DHL Express settings (HTTP ${res.status}).`);
      if (data.settings) applySettings(data.settings);
      else await load();
      toast.success("DHL Express settings saved.");
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the DHL Express settings.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const removePassword = async () => {
    const ok = await confirmDialog({
      title: "Remove the saved DHL password?",
      message: "DHL Express can't create shipments or track parcels until you enter the password again (unless one is set on the server).",
      confirmLabel: "Remove password",
      danger: true,
    });
    if (!ok || !saved) return;
    setRemovingPassword(true);
    try {
      // Only the password changes: the rest is sent as last saved, so other edits on screen stay unsaved.
      const res = await fetch("/api/admin/shipping/dhl", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...toPayload(saved), clearPassword: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Could not remove the password (HTTP ${res.status}).`);
      const next = data.settings ? toForm(data.settings) : saved;
      const hadEdits = JSON.stringify(form) !== JSON.stringify(saved);
      setSettings(data.settings || { ...settings, hasPassword: false });
      setSaved(next);
      setForm((f) => (hadEdits ? { ...f, password: "" } : next));
      toast.success("Saved DHL password removed.");
    } catch (e) {
      toast.error(e.message || "Could not remove the password.");
    } finally {
      setRemovingPassword(false);
    }
  };

  const runTest = async () => {
    // The test checks the saved settings, so unsaved edits are saved first.
    if (dirty && !(await save())) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/admin/shipping/dhl/test", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!Array.isArray(data.steps)) throw new Error(data.error || `The connection test could not run (HTTP ${res.status}).`);
      const result = { ok: data.ok === true, steps: data.steps, products: Array.isArray(data.products) ? data.products : [] };
      setTestResult(result);
      setSettings((s) => ({
        ...s,
        lastTest: data.lastTest || { at: new Date().toISOString(), ok: result.ok, message: result.steps[result.steps.length - 1]?.message || "" },
      }));
      if (result.ok) toast.success("DHL Express is connected.");
      else toast.error("The DHL connection test found a problem: see Connection test.");
      requestAnimationFrame(() => document.getElementById("dhl-test")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      toast.error(e.message || "The connection test could not run.");
    } finally {
      setTesting(false);
    }
  };

  const fromServer = (key) => settings.sources?.[key] === "env";
  const envNote = (key) =>
    fromServer(key) ? `Set on the server (${ENV_VARS[key]} environment variable); a value saved here takes priority.` : "";
  const hints = (...parts) => parts.filter(Boolean).join(" ");
  const serverValue = (key) => (fromServer(key) && settings[key] ? `Using the server value: ${settings[key]}` : "");

  const services = serviceOptions(testResult?.products, [form.productCodeInternational, form.productCodeDomestic]);
  const lastTest = settings.lastTest;

  return (
    <RequirePermission permission="settings.view">
    <Page>
      <PageHeader title="DHL Express" />
      <ShippingTaxTabs activeTab="dhl" />

      {loading ? (
        <p className="wp-muted flex items-center gap-2 py-6">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Loading DHL Express settings…
        </p>
      ) : loadError ? (
        <Notice type="error">
          {loadError}{" "}
          <button type="button" onClick={retryLoad} className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}>
            Try again
          </button>
        </Notice>
      ) : (
        <>
          {/* DHL's developer portal refuses to be framed, so the preview panel can't show it: it opens in a new tab. */}
          <p className="wp-muted" style={{ margin: "0 0 10px", maxWidth: 900 }}>
            Ship orders with DHL Express from the order page: create the shipment, print the label (and the customs
            invoice for orders going abroad) and track the parcel. You need MyDHL API keys and a DHL Express account
            number from DHL (see the{" "}
            <OffsiteLink href="https://developer.dhl.com/api-reference/dhl-express-mydhl-api" className="wp-link">
              MyDHL API on DHL&apos;s developer portal
            </OffsiteLink>
            ).
          </p>

          {/* ── 1. Connection ─────────────────────── */}
          <section className="wp-postbox" aria-labelledby="dhl-connection-title">
            <div className="wp-postbox-head"><h2 id="dhl-connection-title">Connection</h2></div>
            <div className="wp-inside">
              <FRow label="Enable DHL Express" hint="Shows the DHL Express box on every order so you can create the shipment, print the label and track it.">
                <div className="flex items-center gap-3">
                  <Toggle on={form.enabled} onChange={() => setForm((f) => ({ ...f, enabled: !f.enabled }))} label="Enable DHL Express" />
                  <span className={form.enabled ? "wp-strong" : "wp-muted"}>{form.enabled ? "Active" : "Inactive"}</span>
                </div>
              </FRow>

              <FRow label="Environment" htmlFor="dhl-environment">
                <ThemedSelect id="dhl-environment" className={sel} value={form.environment} onChange={(e) => set("environment", e.target.value)}>
                  <option value="test">Test (sandbox: sample labels, no real shipments)</option>
                  <option value="production">Live (real shipments, billed to your account)</option>
                </ThemedSelect>
              </FRow>

              {form.environment === "test" && (
                <div style={{ paddingTop: 10 }}>
                  <Notice type="warning">
                    <strong className="wp-strong">Test mode.</strong> Labels made in Test are samples: DHL won&apos;t
                    collect or deliver those parcels and nothing is billed. Once DHL sends your live API keys, enter them
                    below and switch to Live.
                  </Notice>
                </div>
              )}

              <FRow
                label="API username"
                htmlFor="dhl-username"
                hint={hints("The MyDHL API key DHL gave you. Test and Live have different keys.", envNote("username"))}
              >
                <input
                  id="dhl-username"
                  className={inp}
                  value={form.username}
                  onChange={(e) => set("username", e.target.value)}
                  placeholder={serverValue("username")}
                  autoComplete="off"
                  spellCheck={false}
                />
              </FRow>

              <FRow
                label="API password"
                htmlFor="dhl-password"
                hint={hints("The MyDHL API secret that comes with the key. It is stored encrypted and never shown again.", envNote("password"))}
              >
                <input
                  id="dhl-password"
                  type="password"
                  autoComplete="new-password"
                  className={inp}
                  value={form.password}
                  onChange={(e) => set("password", e.target.value)}
                  placeholder={settings.hasPassword ? (fromServer("password") ? "Set on the server: leave empty to use it" : "Saved: leave empty to keep it") : ""}
                />
                {settings.hasPassword && !fromServer("password") && (
                  <button
                    type="button"
                    onClick={removePassword}
                    disabled={busy}
                    className="wp-link wp-small"
                    style={{ display: "inline-block", marginTop: 4, background: "none", border: 0, padding: 0, color: RED, cursor: busy ? "default" : "pointer" }}
                  >
                    {removingPassword ? "Removing…" : "Remove saved password"}
                  </button>
                )}
              </FRow>

              <FRow
                label="DHL account number"
                htmlFor="dhl-account"
                hint={hints("The 9-digit DHL Express account the shipments are billed to (on your DHL invoice or in MyDHL+).", envNote("accountNumber"))}
              >
                <input
                  id="dhl-account"
                  className={inp}
                  style={{ maxWidth: 320 }}
                  inputMode="numeric"
                  value={form.accountNumber}
                  onChange={(e) => set("accountNumber", e.target.value)}
                  placeholder={serverValue("accountNumber")}
                  autoComplete="off"
                  spellCheck={false}
                />
              </FRow>
            </div>
          </section>

          {/* ── 2. Shipping from ─────────────────────── */}
          <section className="wp-postbox" aria-labelledby="dhl-shipper-title">
            <div className="wp-postbox-head"><h2 id="dhl-shipper-title">Shipping from</h2></div>
            <div className="wp-inside">
              <p className="wp-muted" style={{ margin: "0 0 4px" }}>
                The sender printed on every label and customs invoice. DHL needs at least the company name, email,
                address line 1 and city.
              </p>
              <FRow label="Company name" htmlFor="dhl-company">
                <input id="dhl-company" className={inp} maxLength={100} value={form.shipper.companyName} onChange={(e) => setShipper("companyName", e.target.value)} />
              </FRow>
              <FRow label="Contact name" htmlFor="dhl-contact" hint="The person DHL can ask about a shipment.">
                <input id="dhl-contact" className={inp} maxLength={255} value={form.shipper.fullName} onChange={(e) => setShipper("fullName", e.target.value)} />
              </FRow>
              <FRow label="Email" htmlFor="dhl-email" hint="DHL contacts you here about a shipment.">
                <input id="dhl-email" type="email" className={inp} maxLength={70} value={form.shipper.email} onChange={(e) => setShipper("email", e.target.value)} />
              </FRow>
              <FRow label="Phone (optional)" htmlFor="dhl-phone" hint="Printed on the label and customs invoice, so customers see it. Leave it empty to keep your number private: DHL then gets 0000000000 in its place, with your email.">
                <input id="dhl-phone" type="tel" className={inp} maxLength={70} value={form.shipper.phone} onChange={(e) => setShipper("phone", e.target.value)} placeholder="Leave empty to keep it off labels" />
              </FRow>
              <FRow label="Address line 1" htmlFor="dhl-address1" hint="DHL allows 45 characters per line: continue on line 2.">
                <input id="dhl-address1" className={inp} maxLength={45} value={form.shipper.addressLine1} onChange={(e) => setShipper("addressLine1", e.target.value)} />
              </FRow>
              <FRow label="Address line 2" htmlFor="dhl-address2" hint="Optional. Also up to 45 characters.">
                <input id="dhl-address2" className={inp} maxLength={45} value={form.shipper.addressLine2} onChange={(e) => setShipper("addressLine2", e.target.value)} />
              </FRow>
              <FRow label="City" htmlFor="dhl-city">
                <input id="dhl-city" className={inp} maxLength={45} value={form.shipper.cityName} onChange={(e) => setShipper("cityName", e.target.value)} />
              </FRow>
              <FRow label="Postal code" htmlFor="dhl-postcode">
                <input id="dhl-postcode" className={inp} style={{ maxWidth: 200 }} maxLength={12} value={form.shipper.postalCode} onChange={(e) => setShipper("postalCode", e.target.value)} />
              </FRow>
              <FRow label="Country" htmlFor="dhl-country">
                <ThemedSelect id="dhl-country" className={sel} value={form.shipper.countryCode} onChange={(e) => setShipper("countryCode", e.target.value)}>
                  {countryOptions(form.shipper.countryCode).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Tax numbers (optional)" hint="Your VAT, EORI, IOSS or other tax registration numbers. Each is sent to DHL with every shipment and printed on the customs invoice. Leave the list empty if you have none.">
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {form.shipper.registrationNumbers.map((r, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2" role="group" aria-label={`Tax number ${i + 1}`}>
                      <ThemedSelect aria-label={`Tax number ${i + 1} type`} className={sel} style={{ maxWidth: 250 }} value={r.typeCode} onChange={(e) => setTaxRow(i, { typeCode: e.target.value })}>
                        {DHL_REGISTRATION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
                      </ThemedSelect>
                      <input
                        aria-label={`Tax number ${i + 1}`}
                        className={inp}
                        style={{ maxWidth: 200 }}
                        maxLength={60}
                        value={r.number}
                        onChange={(e) => setTaxRow(i, { number: e.target.value })}
                        onBlur={() => r.number && setTaxRow(i, { issuerCountryCode: r.issuerCountryCode || taxNumberIssuer(r.number, form.shipper.countryCode) })}
                        placeholder="Number"
                        spellCheck={false}
                        autoComplete="off"
                      />
                      <ThemedSelect aria-label={`Tax number ${i + 1} issuing country`} className={sel} style={{ maxWidth: 200 }} value={r.issuerCountryCode} onChange={(e) => setTaxRow(i, { issuerCountryCode: e.target.value })}>
                        {countryOptions(r.issuerCountryCode).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                      </ThemedSelect>
                      <button type="button" className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer", color: "#b32d2e" }} onClick={() => removeTaxRow(i)}>
                        Remove
                      </button>
                    </div>
                  ))}
                  {form.shipper.registrationNumbers.length < MAX_REGISTRATION_NUMBERS && (
                    <button type="button" className="wp-btn" style={{ alignSelf: "flex-start" }} onClick={addTaxRow}>
                      + Add a tax number
                    </button>
                  )}
                </div>
              </FRow>
            </div>
          </section>

          {/* ── 3. Shipment defaults ─────────────────────── */}
          <section className="wp-postbox" aria-labelledby="dhl-defaults-title">
            <div className="wp-postbox-head"><h2 id="dhl-defaults-title">Shipment defaults</h2></div>
            <div className="wp-inside">
              <FRow label="International service" htmlFor="dhl-product-intl" hint="Used for orders going to another country. Test connection lists the services your account offers.">
                <ThemedSelect id="dhl-product-intl" className={sel} value={form.productCodeInternational} onChange={(e) => set("productCodeInternational", e.target.value)}>
                  {services.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Domestic service" htmlFor="dhl-product-domestic" hint="Used when the customer is in the country you ship from.">
                <ThemedSelect id="dhl-product-domestic" className={sel} value={form.productCodeDomestic} onChange={(e) => set("productCodeDomestic", e.target.value)}>
                  {services.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Incoterm" htmlFor="dhl-incoterm" hint="Who pays the import duties and taxes on orders going abroad.">
                <ThemedSelect id="dhl-incoterm" className={sel} value={form.incoterm} onChange={(e) => set("incoterm", e.target.value)}>
                  {incotermOptions(form.incoterm).map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Contents description" htmlFor="dhl-contents" hint="Printed on the label and the customs invoice, e.g. Leather jackets.">
                <input id="dhl-contents" className={inp} maxLength={70} value={form.contentsDescription} onChange={(e) => set("contentsDescription", e.target.value)} />
              </FRow>
              <FRow label="Default HS code" htmlFor="dhl-hs" hint="For products without an HS code of their own (set one in the product's Customs tab). E.g. 4203.10 for leather clothing; leave empty if unsure.">
                <input id="dhl-hs" className={inp} style={{ maxWidth: 200 }} value={form.hsCode} onChange={(e) => set("hsCode", e.target.value)} placeholder="e.g. 4203.10" spellCheck={false} />
              </FRow>
              <FRow label="Country of manufacture" htmlFor="dhl-made-in" hint="Where the goods were made, for the customs invoice. A product can set its own in its Customs tab.">
                <ThemedSelect id="dhl-made-in" className={sel} value={form.manufacturerCountry} onChange={(e) => set("manufacturerCountry", e.target.value)}>
                  {countryOptions(form.manufacturerCountry).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Default parcel" hint="Pre-fills the parcel when you create a shipment (you can change it there) and is used for the test price quote.">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PARCEL_FIELDS.map(([key, label, step, min]) => (
                    <label key={key} className="block">
                      <span className={lbl}>{label}</span>
                      <input
                        type="number"
                        min={min}
                        max="1000"
                        step={step}
                        className={inp}
                        value={form.defaultPackage[key]}
                        onChange={(e) => setParcel(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
              </FRow>
            </div>
          </section>

          {/* ── 3b. Courier pickup ─────────────────────── */}
          <section className="wp-postbox" aria-labelledby="dhl-pickup-title">
            <div className="wp-postbox-head"><h2 id="dhl-pickup-title">Courier pickup</h2></div>
            <div className="wp-inside">
              <p className="wp-muted" style={{ marginTop: 0 }}>
                Pre-fills a DHL courier pickup: the &ldquo;Book a DHL courier&rdquo; tickbox when you make a label, the order&rsquo;s
                DHL box, and <Link href="/admin/orders/dhl-pickups">Orders › DHL Pickups</Link>, where one pickup collects all
                of the day&rsquo;s labels. You can change these for each pickup.
              </p>
              <FRow label="Parcels ready at" htmlFor="dhl-pickup-ready" hint="The earliest time the courier can come. Booked today after this time, the courier is asked for as soon as possible.">
                <TimePicker id="dhl-pickup-ready" value={form.pickup.readyTime} onChange={(e) => setPickup("readyTime", e.target.value)} />
              </FRow>
              <FRow label="Closing time" htmlFor="dhl-pickup-close" hint="The latest time the courier can collect.">
                <TimePicker id="dhl-pickup-close" value={form.pickup.closeTime} onChange={(e) => setPickup("closeTime", e.target.value)} />
              </FRow>
              <FRow label="Collect from" htmlFor="dhl-pickup-location" hint="Where at the shipping-from address, e.g. Reception or Front desk.">
                <input id="dhl-pickup-location" className={inp} maxLength={80} value={form.pickup.location} onChange={(e) => setPickup("location", e.target.value)} />
              </FRow>
              <FRow label="Location type" htmlFor="dhl-pickup-type">
                <ThemedSelect id="dhl-pickup-type" className={sel} value={form.pickup.locationType} onChange={(e) => setPickup("locationType", e.target.value)}>
                  {PICKUP_LOCATION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
                </ThemedSelect>
              </FRow>
              <FRow label="Note for the courier" htmlFor="dhl-pickup-note" hint="Optional, up to 80 characters, e.g. Ring the bell at gate 2.">
                <input id="dhl-pickup-note" className={inp} maxLength={80} value={form.pickup.instructions} onChange={(e) => setPickup("instructions", e.target.value)} />
              </FRow>
            </div>
          </section>

          {/* ── 3c. Undertaking letter (saved on its own) ─────────────────────── */}
          <DhlUndertakingSettings />

          {/* ── 4. Connection test ─────────────────────── */}
          <section id="dhl-test" className="wp-postbox" aria-labelledby="dhl-test-title" style={{ scrollMarginTop: 56 }}>
            <div className="wp-postbox-head"><h2 id="dhl-test-title">Connection test</h2></div>
            <div className="wp-inside" aria-live="polite">
              {testing ? (
                <p className="wp-muted flex items-center gap-2" style={{ margin: 0 }}>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Asking DHL…
                </p>
              ) : (
                <>
                  {lastTest && (lastTest.at || lastTest.message) ? (
                    <p style={{ margin: 0 }}>
                      Last checked{lastTest.at ? ` ${formatDateTime(lastTest.at)}` : ""}:{" "}
                      <strong style={{ color: lastTest.ok ? GREEN : RED }}>{lastTest.ok ? "OK" : "Failed"}</strong>
                      {!testResult && lastTest.message ? ` — ${lastTest.message}` : ""}
                    </p>
                  ) : (
                    <p className="wp-muted" style={{ margin: 0 }}>
                      Not checked yet. Test connection checks your API keys with DHL and, with an account number and a
                      city above, asks DHL for a price to London.
                    </p>
                  )}

                  {testResult && (
                    <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
                      {testResult.steps.map((step, i) => (
                        <li key={`${step?.name || "step"}-${i}`} style={{ color: step?.ok ? GREEN : RED, margin: "2px 0" }}>
                          <span aria-hidden="true" style={{ display: "inline-block", width: 18, fontWeight: 600 }}>{step?.ok ? "✓" : "✗"}</span>
                          <span className="sr-only">{step?.ok ? "Passed: " : "Failed: "}</span>
                          {step?.message}
                        </li>
                      ))}
                    </ul>
                  )}

                  {testResult && testResult.products.length > 0 && (
                    <>
                      <p style={{ margin: "12px 0 6px" }}>
                        DHL&apos;s price for your default parcel ({saved?.defaultPackage.weight} kg)
                        {saved?.shipper.cityName ? ` from ${saved.shipper.cityName}` : ""} to London, UK:
                      </p>
                      <div className="wp-table-box">
                        <table className="wp-list-table">
                          <thead>
                            <tr>
                              <th scope="col">Service</th>
                              <th scope="col" className="wp-hide-sm">Code</th>
                              <th scope="col">Price</th>
                              <th scope="col">Estimated delivery</th>
                              <th scope="col" className="wp-hide-sm">Transit days</th>
                            </tr>
                          </thead>
                          <tbody>
                            {testResult.products.map((p, i) => (
                              <tr key={`${p?.productCode || "product"}-${i}`}>
                                <td>
                                  <span className="wp-strong">{p?.productName || p?.productCode || "DHL service"}</span>
                                  <div className="wp-mobile-meta">
                                    Code {p?.productCode || "—"}
                                    {p?.transitDays != null ? ` · ${p.transitDays} transit day${Number(p.transitDays) === 1 ? "" : "s"}` : ""}
                                  </div>
                                </td>
                                <td className="wp-hide-sm">{p?.productCode || "—"}</td>
                                <td>{formatPrice(p?.price, p?.currency)}</td>
                                <td>{formatDateTime(p?.estimatedDelivery) || "—"}</td>
                                <td className="wp-hide-sm">{p?.transitDays ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Save bar — sticks to the bottom of the viewport while scrolling */}
          <div className="wp-box-foot sticky bottom-0 z-30 mt-5" style={{ border: "1px solid #c3c4c7", boxShadow: "0 -1px 3px rgba(0,0,0,0.06)" }}>
            <button type="button" onClick={save} disabled={!dirty || busy} className="wp-btn wp-btn-primary">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" onClick={runTest} disabled={busy} className="wp-btn">
              {testing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <PlugZap className="w-4 h-4" aria-hidden="true" />}
              {testing ? "Testing…" : "Test connection"}
            </button>
            <span className={dirty ? "wp-strong wp-small" : "wp-muted wp-small"}>
              {dirty ? "You have unsaved changes. Test connection saves them first." : "All changes saved."}
            </span>
          </div>
        </>
      )}
    </Page>
    </RequirePermission>
  );
}
