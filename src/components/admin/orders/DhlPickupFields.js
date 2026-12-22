"use client";

// The courier pickup form of the order's DHL box and Orders › DHL Pickups: day, ready time, closing time and where the
// courier collects. Values: { date "YYYY-MM-DD", readyTime "HH:mm", closeTime "HH:mm", location, locationType, instructions }.

import DatePicker from "@/components/ui/DatePicker";
import TimePicker from "@/components/ui/TimePicker";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { PICKUP_LOCATION_TYPES } from "@/lib/dhl/pickup";

const field = { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 };
const label = { fontSize: 12, fontWeight: 600, color: "#1d2327" };

/** The pickup form's starting values: the settings' defaults on `date`. */
export function pickupFormFrom(defaults = {}, date = "") {
  return {
    date,
    readyTime: defaults.readyTime || "10:00",
    closeTime: defaults.closeTime || "18:00",
    location: defaults.location || "Reception",
    locationType: defaults.locationType || "business",
    instructions: defaults.instructions || "",
  };
}

/** "Thu 18 Dec, 10:00–18:00 at Reception" */
export function pickupWhen(p) {
  if (!p) return "";
  const day = p.date ? new Date(`${p.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "";
  return `${day}${p.readyTime ? `, ${p.readyTime}–${p.closeTime || "?"}` : ""}${p.location ? ` at ${p.location}` : ""}`;
}

/**
 * Where a pickup stands, from DHL's scans of its labels: { collected, locked, warning, note }. "locked": DHL already has
 * parcels of it, so it can't be changed or cancelled. orderId: only that order's label counts for the note.
 */
export function pickupProgress(p, orderId = "") {
  const list = p?.shipments || [];
  const missing = list.filter((s) => !s.collectedAt);
  const locked = p?.status === "collected" || list.some((s) => s.collectedAt);
  const mine = orderId ? list.find((s) => s.orderId === String(orderId)) : null;
  const scan = orderId ? mine?.scan || "" : list.length === 1 ? list[0].scan || "" : "";
  let warning = "";
  if (p?.status !== "cancelled" && p?.missedAt && missing.length) {
    const names = missing.map((s) => `#${s.orderNumber || s.trackingNumber}`).join(", ");
    warning = locked
      ? `No DHL scan yet for ${names}. Check that the courier took every parcel; you can book another pickup for what is left.`
      : `Not collected? The window closed at ${p.closeTime} and DHL has not scanned ${list.length === 1 ? "the parcel" : "any of the parcels"}. Check whether the courier came, then change the pickup or cancel it and book a new one.`;
  }
  let note = "";
  if (scan) note = `DHL: ${scan}`;
  else if (locked && list.length > 1) note = `${list.length - missing.length} of ${list.length} labels scanned by DHL`;
  return { collected: p?.status === "collected", locked, warning, note };
}

export default function DhlPickupFields({ idPrefix, value, onChange, today, disabled = false }) {
  const set = (key, v) => onChange({ ...value, [key]: v });
  const id = (k) => `${idPrefix}-${k}`;
  return (
    <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <div style={field}>
          <label htmlFor={id("date")} style={label}>Pickup day</label>
          <DatePicker id={id("date")} className="wp-input" required min={today || undefined} value={value.date} onChange={(e) => set("date", e.target.value)} />
        </div>
        <div style={field}>
          <label htmlFor={id("ready")} style={label}>Ready from</label>
          <TimePicker id={id("ready")} className="wp-input" value={value.readyTime} onChange={(e) => set("readyTime", e.target.value)} />
        </div>
        <div style={field}>
          <label htmlFor={id("close")} style={label}>We close at</label>
          <TimePicker id={id("close")} className="wp-input" value={value.closeTime} onChange={(e) => set("closeTime", e.target.value)} />
        </div>
        <div style={field}>
          <label htmlFor={id("location")} style={label}>Collect from</label>
          <input id={id("location")} className="wp-input" maxLength={80} value={value.location} onChange={(e) => set("location", e.target.value)} placeholder="e.g. Reception" />
        </div>
        <div style={field}>
          <label htmlFor={id("type")} style={label}>Place</label>
          <ThemedSelect id={id("type")} className="wp-select" value={value.locationType} onChange={(e) => set("locationType", e.target.value)}>
            {PICKUP_LOCATION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </ThemedSelect>
        </div>
      </div>
      <div style={{ ...field, marginTop: 10 }}>
        <label htmlFor={id("note")} style={label}>Note for the courier (optional)</label>
        <input id={id("note")} className="wp-input" maxLength={80} value={value.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="e.g. Ring the bell at the side door" />
      </div>
    </fieldset>
  );
}
