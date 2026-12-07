"use client";

// Global look of the email: accent, backgrounds, font and corner radius.

import { RotateCcw } from "lucide-react";
import { DEFAULT_DESIGN, FONT_OPTIONS, normalizeDesign } from "./blocks";
import { EbField, ColorField, RangeField, Callout } from "./controls";
import { Palette } from "lucide-react";
import Select from "@/components/ui/Select";

export default function DesignPanel({ design, brand, onChange }) {
  const d = normalizeDesign(design, brand);
  const set = (key, value) => onChange({ ...(design || {}), [key]: value }, `design:${key}`);
  return (
    <div className="eb-props" style={{ paddingTop: 14 }}>
      <ColorField label="Accent colour" value={d.accent} onChange={(v) => set("accent", v)} fallback={DEFAULT_DESIGN.accent} hint="Buttons, links, eyebrows and highlights." />
      <ColorField label="Page background" value={d.background} onChange={(v) => set("background", v)} fallback={DEFAULT_DESIGN.background} hint="Around the email card." />
      <ColorField label="Content background" value={d.contentBackground} onChange={(v) => set("contentBackground", v)} fallback={DEFAULT_DESIGN.contentBackground} hint="The email card itself." />
      <EbField label="Font" hint="Apple Mail and iOS show Plus Jakarta Sans; Gmail and Outlook fall back to Arial.">
        <Select className="eb-select" value={d.font} onChange={(e) => set("font", e.target.value)}>
          {FONT_OPTIONS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </EbField>
      <RangeField label="Corner radius" value={d.radius} min={0} max={24} onChange={(v) => set("radius", v)} hint="Card, buttons, images and panels." />
      <button type="button" className="eb-btn eb-btn--block" onClick={() => onChange({ ...DEFAULT_DESIGN, accent: brand?.accent || DEFAULT_DESIGN.accent, background: brand?.background || DEFAULT_DESIGN.background })}>
        <RotateCcw aria-hidden="true" /> Reset to the PAIRO brand
      </button>
      <Callout icon={Palette}>Text colours are fixed (navy ink on light surfaces) so every email stays readable, including in dark mode.</Callout>
    </div>
  );
}
