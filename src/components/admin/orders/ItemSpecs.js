"use client";

import { FileText } from "lucide-react";
import { PreviewLink } from "@/components/ui/preview-panel";
import { ARTWORK_SLOTS } from "@/lib/customizationOptions";
import { M2M_FIELD_LABELS, M2M_LATER_NOTE } from "@/lib/madeToMeasureFields";

// The Edit order screen's details for a Customize Product line and a Made to Measure line: every option is listed,
// with "None" for the ones the shopper left empty, and uploaded artwork is shown as pictures.

const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif|svg)(\?|#|$)/i;
const isImage = (art) => IMAGE_FILE.test(art?.name || "") || IMAGE_FILE.test(art?.url || "");
const fileExt = (art) => (String(art?.name || art?.url || "").match(/\.([a-z0-9]+)(\?|#|$)/i)?.[1] || "file").toUpperCase();

const None = () => <span className="wp-spec-none">None</span>;
const chosen = (v) => v && v !== "None";
const withNote = (v, note) => (chosen(v) ? <>{v}{note ? <span className="wp-spec-note"> · {note}</span> : null}</> : <None />);

function SpecGroup({ title, rows }) {
  return (
    <div className="wp-spec-group">
      <div className="wp-spec-title">{title}</div>
      <dl className="wp-spec-grid">
        {rows.map(([label, value]) => (
          <div key={label} className="wp-spec-row">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ArtworkTile({ label, art }) {
  if (!art?.url) {
    return (
      <div className="wp-art-tile">
        <div className="wp-art-thumb is-empty">None</div>
        <div className="wp-art-label">{label}</div>
      </div>
    );
  }
  const name = art.name || "Artwork";
  return (
    <div className="wp-art-tile">
      <PreviewLink href={art.url} title={`${label}: ${name}`} filename={art.name || undefined} className="wp-art-thumb" aria-label={`Open ${label} artwork (${name})`}>
        {isImage(art) ? (
          <img src={art.url} alt={`${label} artwork`} loading="lazy" />
        ) : (
          <span className="wp-art-file"><FileText className="w-5 h-5" aria-hidden="true" />{fileExt(art)}</span>
        )}
      </PreviewLink>
      <div className="wp-art-label">{label}</div>
      <div className="wp-art-name" title={name}>{name}</div>
      {art.note && <div className="wp-art-name" title={art.note}>{art.note}</div>}
    </div>
  );
}

/** The six artwork spots as picture tiles ("None" for empty ones), or one "None" line when `compactWhenEmpty` and nothing was uploaded. */
function ArtworkGroup({ artwork, compactWhenEmpty = false }) {
  const uploaded = ARTWORK_SLOTS.filter((s) => artwork?.[s.key]?.url).length;
  if (!uploaded && compactWhenEmpty) {
    return <SpecGroup title="Artwork / logos" rows={[["Uploaded", <None key="none" />]]} />;
  }
  return (
    <div className="wp-spec-group">
      <div className="wp-spec-title">Artwork / logos <span className="wp-spec-count">{uploaded} of {ARTWORK_SLOTS.length} uploaded</span></div>
      <div className="wp-art-grid">
        {ARTWORK_SLOTS.map((slot) => <ArtworkTile key={slot.key} label={slot.label} art={artwork?.[slot.key]} />)}
      </div>
    </div>
  );
}

export function CustomizationSpecs({ customization: c, details }) {
  const fur = c.fur || {};
  const furChosen = chosen(fur.type);
  return (
    <div className="wp-spec">
      <div className="wp-spec-head">
        <span className="wp-pill wp-pill-sm wp-st-packed">Custom design</span>
      </div>
      <div className="wp-spec-cols">
        <SpecGroup
          title="Materials"
          rows={[
            ["Leather color", withNote(c.leatherColor, c.leatherColorNote)],
            ["Leather type", withNote(c.leatherType, c.leatherTypeNote)],
            ["Inner lining", withNote(c.innerLining, c.innerLiningNote)],
            ["Hardware", withNote(c.hardwareColor, c.hardwareColorNote)],
          ]}
        />
        <SpecGroup
          title="Fur"
          rows={[
            ["Fur type", withNote(fur.type, fur.typeNote)],
            ["Color", furChosen && fur.color ? fur.color : <None />],
            ["Placement", furChosen && fur.placement?.length ? fur.placement.join(", ") : <None />],
            ["Density", furChosen && fur.density ? fur.density : <None />],
            ["Removable", furChosen && fur.removable === true ? "Yes" : furChosen && fur.removable === false ? "No" : <None />],
          ]}
        />
      </div>
      <ArtworkGroup artwork={c.artwork} />
      {details !== undefined && (
        <div className="wp-spec-group">
          <div className="wp-spec-title">Customization details</div>
          <div className="wp-spec-notes">{details ? details : <None />}</div>
        </div>
      )}
    </div>
  );
}

export function MadeToMeasureSpecs({ madeToMeasure: m2m }) {
  const unit = m2m.unit === "cm" ? "cm" : "in";
  const later = m2m.measurementsLater || String(m2m.notes || "").startsWith(M2M_LATER_NOTE);
  const notes = String(m2m.notes || "").replace(M2M_LATER_NOTE, "").trim();
  const rows = M2M_FIELD_LABELS.map((f) => {
    const v = String(m2m.measurements?.[f.key] ?? "").trim();
    const u = f.weight ? (unit === "cm" ? "kg" : "lb") : unit;
    return [f.label, v ? `${v} ${u}` : <None />];
  });
  const half = Math.ceil(rows.length / 2);
  return (
    <div className="wp-spec">
      <div className="wp-spec-head">
        <span className="wp-pill wp-pill-sm wp-st-confirmed">Made to measure</span>
        <span className="wp-spec-count">Unit: {m2m.unit === "cm" ? "centimetres" : "inches"}</span>
        {later && <span className="wp-pill wp-pill-sm wp-st-pending">Measurements to follow</span>}
      </div>
      <div className="wp-spec-cols">
        <SpecGroup title="Measurements" rows={rows.slice(0, half)} />
        <SpecGroup title={"\u00a0"} rows={rows.slice(half)} />
      </div>
      <ArtworkGroup artwork={m2m.artwork} compactWhenEmpty />
      <div className="wp-spec-group">
        <div className="wp-spec-title">Fitting notes</div>
        <div className="wp-spec-notes">{notes || <None />}</div>
      </div>
    </div>
  );
}
