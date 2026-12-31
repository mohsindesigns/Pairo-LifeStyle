"use client";

import { useState } from "react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import SaleCountdownBar from "@/components/layout/SaleCountdownBar";
import ColorPicker from "@/components/ui/ColorPicker";
import { useMoney } from "@/lib/useStoreCurrency";

// "Countdown banner" tab of the coupon editor. The settings are saved on the coupon (Discount.countdown) and drawn on
// the storefront by src/components/layout/SaleCountdownBar.js, above the menu, counting down to the expiry date.

export const EMPTY_COUNTDOWN = {
  enabled: false,
  template: "split",
  headline: "",
  ctaText: "",
  ctaLink: "",
  placement: "all",
  showWithinHours: 0,
  sticky: true,
  dismissible: true,
  barColor: "",
  accentColor: "",
};

const DEFAULT_BAR = "#2B1A12";
const DEFAULT_ACCENT = "#E9CFA3";

const TEMPLATES = [
  { key: "split", name: "Split bar", desc: "Gold offer block, sale progress and big timer cards. Most eye-catching." },
  { key: "ticker", name: "Ticker", desc: "Sale text scrolls across a thin strip, timer on the right." },
  { key: "minimal", name: "Minimal", desc: "One quiet line of text with the time left." },
];

// "2026-12-31" → that day's end in the browser's time zone (the server saves the same end-of-day).
function endOfDay(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

export default function CountdownSettings({ formData, setFormData }) {
  const { currency, price } = useMoney();
  const cd = { ...EMPTY_COUNTDOWN, ...(formData.countdown || {}) };
  const set = (patch) => setFormData({ ...formData, countdown: { ...cd, ...patch } });

  // Fixed when the editor opens: enough to judge "is the expiry in the future" and to place the preview's end date.
  const [openedAt] = useState(() => Date.now());
  const end = endOfDay(formData.endDate);
  const endOk = end && end.getTime() > openedAt;
  const value = Number(formData.value) || 0;
  const off = formData.type === "fixed" ? (currency === "USD" ? `$${value.toFixed(0)}` : price(Math.round(value))) : `${value}%`;
  const saleName = (formData.autoApply && formData.autoApplyLabel?.trim()) || "Sale";

  // The preview needs a future end date even while the form has none, so it shows 3 days ahead.
  const previewEnd = endOk ? end : new Date(openedAt + 3 * 86400000);
  const start = formData.startDate ? new Date(`${formData.startDate}T00:00:00`) : null;
  const preview = {
    id: "preview",
    version: 0,
    off,
    saleName,
    code: formData.autoApply ? null : (formData.code || "CODE").toUpperCase(),
    endDate: previewEnd.toISOString(),
    startDate: start && start < previewEnd ? start.toISOString() : null,
    ...cd,
  };

  const colorField = (key, label, fallback) => (
    <div className="wp-frow">
      <label htmlFor={`countdown-${key}`} className="wp-flabel">{label}</label>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ColorPicker
          id={`countdown-${key}`}
          value={cd[key] || fallback}
          onChange={(e) => set({ [key]: e.target.value })}
          style={{ width: 44, height: 32, padding: 0, border: "1px solid var(--wp-border)", borderRadius: 3, background: "#fff" }}
        />
        <code>{cd[key] || (key === "barColor" ? "site main colour" : fallback)}</code>
        {cd[key] && (
          <button type="button" className="wp-link-btn" onClick={() => set({ [key]: "" })} style={{ background: "none", border: 0, color: "var(--wp-accent)", cursor: "pointer", textDecoration: "underline" }}>
            Use default
          </button>
        )}
      </span>
    </div>
  );

  return (
    <>
      <div className="wp-frow">
        <span className="wp-flabel">Countdown banner</span>
        <label className="wp-check" style={{ flex: 1, minWidth: 0 }}>
          <input type="checkbox" checked={cd.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <span>Show a countdown banner at the top of the site for this coupon</span>
        </label>
        <span className="wp-hint">
          It counts down to the coupon expiry date (end of that day) and shows only while the coupon is active and
          inside its dates. It replaces the black announcement strip while it shows.
          {!formData.autoApply && " This coupon needs a code, so the banner tells shoppers the code."}
        </span>
        {cd.enabled && !endOk && (
          <span className="wp-hint" role="alert" style={{ color: "var(--wp-danger)" }}>
            Set a coupon expiry date in the future on the General tab: the banner counts down to it.
          </span>
        )}
      </div>

      {cd.enabled && (
        <>
          <div className="wp-frow" role="group" aria-labelledby="countdown-template-label">
            <span id="countdown-template-label" className="wp-flabel">Template</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, flex: 1, minWidth: 0 }}>
              {TEMPLATES.map((t) => {
                const on = cd.template === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ template: t.key })}
                    style={{
                      textAlign: "left", cursor: "pointer", background: "#fff", borderRadius: 4, padding: "10px 12px",
                      border: on ? "2px solid var(--wp-accent)" : "1px solid var(--wp-border)",
                      color: "var(--wp-text)", font: "inherit",
                    }}
                  >
                    <strong>{t.name}</strong>
                    <span style={{ display: "block", color: "var(--wp-muted)", fontSize: 13, marginTop: 2 }}>{t.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="wp-frow">
            <label htmlFor="countdown-headline" className="wp-flabel">Headline</label>
            <input
              id="countdown-headline"
              type="text"
              maxLength={80}
              className="wp-input"
              placeholder={cd.template === "split" ? saleName : `${saleName}: ${off} off everything`}
              value={cd.headline}
              onChange={(e) => set({ headline: e.target.value })}
            />
            <span className="wp-hint">Leave blank to use the sale name.</span>
          </div>

          <div className="wp-frow">
            <label htmlFor="countdown-cta" className="wp-flabel">Button label</label>
            <input id="countdown-cta" type="text" maxLength={30} className="wp-input" placeholder="Shop the sale" value={cd.ctaText} onChange={(e) => set({ ctaText: e.target.value })} />
          </div>

          <div className="wp-frow">
            <label htmlFor="countdown-link" className="wp-flabel">Button link</label>
            <input id="countdown-link" type="text" maxLength={300} className="wp-input" placeholder="/shop" value={cd.ctaLink} onChange={(e) => set({ ctaLink: e.target.value })} />
            <span className="wp-hint">A page on this site, like /shop or /men. Leave blank for /shop.</span>
          </div>

          <div className="wp-frow">
            <label htmlFor="countdown-placement" className="wp-flabel">Where it shows</label>
            <ThemedSelect id="countdown-placement" className="wp-select" value={cd.placement} onChange={(e) => set({ placement: e.target.value })}>
              <option value="all">Every page</option>
              <option value="no-checkout">Every page except cart and checkout</option>
              <option value="home">Homepage only</option>
            </ThemedSelect>
          </div>

          <div className="wp-frow">
            <label htmlFor="countdown-window" className="wp-flabel">Start showing it</label>
            <ThemedSelect id="countdown-window" className="wp-select" value={String(cd.showWithinHours || 0)} onChange={(e) => set({ showWithinHours: Number(e.target.value) })}>
              <option value="0">For the whole sale</option>
              <option value="168">In the last 7 days</option>
              <option value="72">In the last 3 days</option>
              <option value="48">In the last 48 hours</option>
              <option value="24">In the last 24 hours</option>
            </ThemedSelect>
          </div>

          <div className="wp-frow">
            <span className="wp-flabel">Behaviour</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
            <label className="wp-check">
              <input type="checkbox" checked={cd.sticky} onChange={(e) => set({ sticky: e.target.checked })} />
              <span>Stay at the top while scrolling</span>
            </label>
            <label className="wp-check">
              <input type="checkbox" checked={cd.dismissible} onChange={(e) => set({ dismissible: e.target.checked })} />
              <span>Let shoppers close it (it comes back when they reload the page or visit again; meanwhile a small &ldquo;{off} off · time left&rdquo; button in the corner reopens it)</span>
            </label>
            </div>
          </div>

          {colorField("barColor", "Bar colour", DEFAULT_BAR)}
          {colorField("accentColor", "Accent colour", DEFAULT_ACCENT)}

          <div className="wp-frow">
            <span className="wp-flabel">Preview</span>
            <div style={{ flex: 1, minWidth: 0, border: "1px solid var(--wp-border)", borderRadius: 4, overflow: "hidden", background: "#fff" }}>
              <SaleCountdownBar preview={preview} />
            </div>
            {!endOk && <span className="wp-hint">Shown with an end date 3 days from now until you set the expiry date.</span>}
          </div>
        </>
      )}
    </>
  );
}
