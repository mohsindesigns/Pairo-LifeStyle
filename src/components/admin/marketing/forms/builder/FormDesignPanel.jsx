"use client";

// Design of a drag & drop sign-up form: the frame around the blocks. The form type (popup,
// slide-in, top bar, footer column, page section) comes from the Content tab; popups and
// slide-ins also get a layout with a panel image. Reads the clean values, writes the raw ones.

import { useState } from "react";
import { ImagePlus, Info, X } from "lucide-react";
import MediaPickerModal from "@/components/admin/MediaPickerModal";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { Callout, ColorField, EbField, RangeField, Segmented } from "@/components/admin/marketing/builder/controls";
import { FORM_DESIGN_DEFAULTS, FORM_FONTS, IMAGE_LAYOUTS, LAYOUTS, normalizeFormDesign } from "@/lib/signupForms/blocks";

const D = FORM_DESIGN_DEFAULTS;

function Section({ title, children }) {
  return (
    <>
      <span className="eb-section-label" style={{ marginTop: 6 }}>{title}</span>
      {children}
    </>
  );
}

export default function FormDesignPanel({ design, onChange, formType = "popup" }) {
  const d = normalizeFormDesign(design);
  const raw = design || {};
  const set = (key, value) => onChange({ ...raw, [key]: value }, `design:${key}`);
  // Colours show what is being typed (a half-typed hex is not a colour yet).
  const col = (key) => (typeof raw[key] === "string" ? raw[key] : d[key]);
  const [picker, setPicker] = useState(false);
  const framed = formType === "popup" || formType === "slidein";
  const closable = ["popup", "slidein", "topbar"].includes(formType);
  const withImage = framed && IMAGE_LAYOUTS.includes(d.layout);
  const side = d.layout === "image-left" || d.layout === "image-right";

  return (
    <div className="eb-props" style={{ paddingTop: 14 }}>
      {framed ? (
        <Section title="Layout">
          <EbField label="Image" htmlFor="pf-design-layout">
            <ThemedSelect id="pf-design-layout" className="eb-select" value={d.layout} onChange={(e) => set("layout", e.target.value)}>
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </ThemedSelect>
          </EbField>
          {withImage && (
            <>
              <EbField label="Panel image" hint="From the Media Library. On phones a side image moves to the top.">
                {d.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.image} alt="" style={{ width: "100%", maxHeight: 140, objectFit: "cover", display: "block" }} />
                ) : null}
                <div className="eb-row">
                  <button type="button" className="eb-btn eb-grow" onClick={() => setPicker(true)}>
                    <ImagePlus aria-hidden="true" /> {d.image ? "Replace image" : "Choose from media"}
                  </button>
                  {d.image && (
                    <button type="button" className="eb-iconbtn" title="Remove image" aria-label="Remove image" onClick={() => set("image", "")}>
                      <X aria-hidden="true" />
                    </button>
                  )}
                </div>
              </EbField>
              <EbField label="Alt text" htmlFor="pf-design-alt" hint="Leave empty when the photo is only decoration.">
                <input id="pf-design-alt" className="eb-input" value={raw.imageAlt ?? ""} maxLength={200} onChange={(e) => set("imageAlt", e.target.value)} />
              </EbField>
              <EbField label="Focus" htmlFor="pf-design-focus" hint="Which part of the photo stays in view when it is cropped.">
                <ThemedSelect id="pf-design-focus" className="eb-select" value={d.imageFocus} onChange={(e) => set("imageFocus", e.target.value)}>
                  <option value="center">Centre</option>
                  <option value="top">Top</option>
                  <option value="bottom">Bottom</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </ThemedSelect>
              </EbField>
              {side && <RangeField label="Image panel width" value={d.imageRatio} min={25} max={65} unit="%" onChange={(v) => set("imageRatio", v)} />}
              {d.layout === "background" && (
                <>
                  <ColorField label="Overlay colour" value={col("overlayColor")} onChange={(v) => set("overlayColor", v)} fallback={D.overlayColor} hint="Laid over the photo so the text stays readable." />
                  <RangeField label="Overlay strength" value={d.overlayOpacity} min={0} max={95} unit="%" onChange={(v) => set("overlayOpacity", v)} />
                </>
              )}
            </>
          )}
        </Section>
      ) : (
        <Callout icon={Info}>
          {formType === "topbar" ? "A top bar shows its blocks in one line across the page." : formType === "footer" ? "A footer column sits in the site footer's newsletter column." : "A page section sits in a page, placed with the page builder."} Panel images are for popups and slide-ins.
        </Callout>
      )}

      <Section title="Size and spacing">
        {formType !== "footer" && (
          <RangeField
            label={formType === "topbar" ? "Content width" : "Maximum width"}
            value={d.maxWidth}
            min={formType === "slidein" ? 260 : 300}
            max={formType === "slidein" ? 520 : 1200}
            step={10}
            onChange={(v) => set("maxWidth", v)}
          />
        )}
        <RangeField label="Padding" value={d.padding} min={0} max={96} step={2} onChange={(v) => set("padding", v)} />
        <RangeField label="Space between blocks" value={d.gap} min={0} max={48} onChange={(v) => set("gap", v)} />
        {framed && <RangeField label="Corner radius" value={d.radius} min={0} max={60} onChange={(v) => set("radius", v)} />}
        {framed && (
          <EbField label="Content">
            <Segmented
              label="Vertical position of the content"
              value={d.valign}
              onChange={(v) => set("valign", v)}
              options={[
                { value: "center", label: "Centred" },
                { value: "top", label: "Top" },
              ]}
            />
          </EbField>
        )}
      </Section>

      <Section title="Colours">
        <ColorField label="Background" value={col("background")} onChange={(v) => set("background", v)} fallback={D.background} />
        <ColorField label="Text" value={col("textColor")} onChange={(v) => set("textColor", v)} fallback={D.textColor} />
        <ColorField label="Buttons" value={col("buttonColor")} onChange={(v) => set("buttonColor", v)} fallback={D.buttonColor} />
        <ColorField label="Button text" value={col("buttonTextColor")} onChange={(v) => set("buttonTextColor", v)} fallback={D.buttonTextColor} />
        {formType === "popup" && (
          <>
            <ColorField label="Page dimming" value={col("backdropColor")} onChange={(v) => set("backdropColor", v)} fallback={D.backdropColor} hint="Covers the page behind the popup." />
            <RangeField label="Dimming strength" value={d.backdropOpacity} min={0} max={95} unit="%" onChange={(v) => set("backdropOpacity", v)} />
          </>
        )}
      </Section>

      <Section title="Fields and buttons">
        <ColorField label="Field background" value={col("inputBackground")} onChange={(v) => set("inputBackground", v)} fallback={D.inputBackground} />
        <ColorField label="Field border" value={col("inputBorder")} onChange={(v) => set("inputBorder", v)} fallback={D.inputBorder} />
        <ColorField label="Field text" value={col("inputText")} onChange={(v) => set("inputText", v)} fallback={D.inputText} />
        <RangeField label="Field height" value={d.inputHeight} min={32} max={72} onChange={(v) => set("inputHeight", v)} />
        <RangeField label="Field corner radius" value={d.inputRadius} min={0} max={60} onChange={(v) => set("inputRadius", v)} />
        <RangeField label="Button corner radius" value={d.buttonRadius} min={0} max={60} onChange={(v) => set("buttonRadius", v)} />
      </Section>

      <Section title="Text">
        <EbField label="Font" htmlFor="pf-design-font">
          <ThemedSelect id="pf-design-font" className="eb-select" value={d.font} onChange={(e) => set("font", e.target.value)}>
            {FORM_FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </ThemedSelect>
        </EbField>
      </Section>

      {closable && (
        <Section title="Close button">
          {formType !== "topbar" && (
            <>
              <EbField label="Style">
                <Segmented
                  label="Close button style"
                  value={d.closeStyle}
                  onChange={(v) => set("closeStyle", v)}
                  options={[
                    { value: "plain", label: "Plain ×" },
                    { value: "circle", label: "Circle" },
                    { value: "square", label: "Square" },
                  ]}
                />
              </EbField>
              <EbField label="Position">
                <Segmented
                  label="Close button position"
                  value={d.closePosition}
                  onChange={(v) => set("closePosition", v)}
                  options={[
                    { value: "inside", label: "Inside corner" },
                    { value: "outside", label: "Outside corner" },
                  ]}
                />
              </EbField>
            </>
          )}
          <ColorField label="Colour" value={col("closeColor")} onChange={(v) => set("closeColor", v)} allowEmpty emptyLabel="Automatic" fallback={d.textColor} />
          <p className="eb-hint">Esc and a click outside a popup also close it.</p>
        </Section>
      )}

      <MediaPickerModal
        open={picker}
        onClose={() => setPicker(false)}
        title="Choose the panel image"
        onSelect={(item) => {
          const it = Array.isArray(item) ? item[0] : item;
          if (!it?.url) return;
          onChange({ ...raw, image: it.url, ...(raw.imageAlt ? {} : { imageAlt: it.altText || "" }) }, "design:image");
        }}
      />
    </div>
  );
}
