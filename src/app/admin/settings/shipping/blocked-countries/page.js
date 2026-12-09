"use client";

// Settings > Shipping > Blocked countries: the countries checkout refuses (SiteConfig.commerce.blockedCountries) and the
// message shoppers see for them. Enforced on the server too (src/lib/restrictedCountries-server.js).

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { toast } from "react-hot-toast";
import { X, Save, Loader2 } from "lucide-react";
import { Page, PageHeader } from "@/components/admin/ui";
import { COUNTRIES, countryName } from "@/lib/countries";
import { can } from "@/lib/rbac";
import { RESTRICTED_COUNTRY_MESSAGE } from "@/lib/restrictedCountries";
import RequirePermission from "@/components/admin/RequirePermission";
import ShippingTaxTabs from "@/components/admin/settings/ShippingTaxTabs";

const MESSAGE_MAX = 500;

const sameCodes = (a, b) => a.length === b.length && a.every(c => b.includes(c));

// ─── Label-left form row ───────────────────────────────────────────────────────
function FRow({ label, htmlFor, hint, children }) {
  return (
    <div className="wp-frow">
      {htmlFor ? (
        <label className="wp-flabel" htmlFor={htmlFor}>{label}</label>
      ) : (
        <span className="wp-flabel">{label}</span>
      )}
      <div className="min-w-0" style={{ flex: "1 1 320px", maxWidth: 520 }}>{children}</div>
      {hint && <p className="wp-hint">{hint}</p>}
    </div>
  );
}

// ─── Country Multi-Select (searchable checklist + chips; same pattern as the shipping zones page) ───
function CountryMultiSelect({ values, onChange, disabled }) {
  const [filter, setFilter] = useState("");
  const selected = values || [];
  const q = filter.trim().toLowerCase();
  const filtered = q
    ? COUNTRIES.filter(c => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q))
    : COUNTRIES;

  const toggle = (code) => onChange(selected.includes(code) ? selected.filter(v => v !== code) : [...selected, code]);
  const remove = (code) => onChange(selected.filter(v => v !== code));

  return (
    <div>
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {selected.map(code => (
            <span key={code} className="wp-chip">
              {code} — {countryName(code)}
              {!disabled && (
                <button type="button" onClick={() => remove(code)} className="min-w-[24px] min-h-[24px] justify-center" title="Remove" aria-label={`Remove ${countryName(code) || code}`}>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="wp-muted" style={{ margin: "0 0 8px" }}>No countries are blocked: checkout accepts every country your shipping zones cover.</p>
      )}

      <input
        className="wp-input wp-full mb-1.5"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        placeholder="Search countries by name or code…"
        aria-label="Search countries"
      />

      <div className="wp-checklist" style={{ maxHeight: 240, padding: 0 }}>
        {filtered.length === 0 && (
          <div className="wp-muted px-3 py-3 text-center">No countries match &quot;{filter}&quot;</div>
        )}
        {filtered.map(c => {
          const checked = selected.includes(c.code);
          return (
            <label key={c.code} className={`wp-check px-2.5 ${checked ? "bg-[#f0f6fc]" : ""}`}>
              <input type="checkbox" checked={checked} onChange={() => toggle(c.code)} disabled={disabled} />
              <span className="wp-strong">{c.code}</span>
              <span className="wp-muted">— {c.name}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export default function BlockedCountriesPage() {
  return (
    <RequirePermission permission="settings.view">
      <BlockedCountriesSettings />
    </RequirePermission>
  );
}

function BlockedCountriesSettings() {
  const { data: session } = useSession();
  // Same rule as the API's PUT: settings.manage or settings.edit.
  const canEdit = can(session?.user, "settings.manage") || can(session?.user, "settings.edit");
  const [saved, setSaved] = useState(null); // { codes, message } as stored
  const [codes, setCodes] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/shipping/blocked-countries", { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || "Failed to load blocked countries.");
        if (cancelled) return;
        setSaved({ codes: data.codes, message: data.message });
        setCodes(data.codes);
        setMessage(data.message);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e.message);
          toast.error(e.message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const changed = Boolean(saved) && (message.trim() !== saved.message || !sameCodes(codes, saved.codes));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/shipping/blocked-countries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codes, message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to save blocked countries.");
      setSaved({ codes: data.codes, message: data.message });
      setCodes(data.codes);
      setMessage(data.message);
      toast.success(
        data.codes.length
          ? `Saved. Checkout now refuses orders from ${data.codes.length} ${data.codes.length === 1 ? "country" : "countries"}.`
          : "Saved. No countries are blocked."
      );
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page>
      <PageHeader title="Blocked countries" />
      <ShippingTaxTabs activeTab="blocked-countries" />

      <p className="wp-muted" style={{ margin: "0 0 10px", maxWidth: 900 }}>
        Shoppers who choose one of these countries can&apos;t place an order: checkout shows the message below instead of
        shipping and payment. Orders already placed are not affected.
      </p>

      {loading ? (
        <p className="wp-muted flex items-center gap-2 py-6">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Loading blocked countries…
        </p>
      ) : loadError ? (
        <div className="wp-notice wp-notice-error" role="alert"><p>{loadError}</p></div>
      ) : (
        <section className="wp-postbox" aria-labelledby="blocked-countries-title" style={{ maxWidth: 900 }}>
          <div className="wp-postbox-head"><h2 id="blocked-countries-title">Countries checkout refuses</h2></div>
          <div className="wp-inside">
            {!canEdit && (
              <p className="wp-muted" style={{ margin: "4px 0 8px" }}>You can view these settings; changing them needs the Settings edit permission.</p>
            )}
            <FRow label="Blocked countries" hint="Search by name or code, then tick each country to block.">
              <CountryMultiSelect values={codes} onChange={setCodes} disabled={!canEdit || saving} />
            </FRow>
            <FRow
              label="Message to shoppers"
              htmlFor="blocked-countries-message"
              hint={`Shown at checkout when a blocked country is chosen. Leave empty for the default message (shown greyed out). Up to ${MESSAGE_MAX} characters.`}
            >
              <textarea
                id="blocked-countries-message"
                rows={4}
                className="wp-textarea"
                value={message}
                maxLength={MESSAGE_MAX}
                placeholder={RESTRICTED_COUNTRY_MESSAGE}
                onChange={e => setMessage(e.target.value)}
                disabled={!canEdit || saving}
              />
            </FRow>
          </div>
          {canEdit && (
            <div className="wp-box-foot">
              <span className="wp-spacer" />
              <button type="button" onClick={save} disabled={saving || !changed} className="wp-btn wp-btn-primary">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Save className="w-3.5 h-3.5" aria-hidden="true" />}
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}
