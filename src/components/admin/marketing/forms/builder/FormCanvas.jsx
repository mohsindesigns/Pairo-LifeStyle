"use client";

// The sign-up form builder's canvas: the storefront's own renderer (BlocksForm) drawn straight into
// the page on a stage that looks like where the form shows (a dimmed page behind a popup, the top
// of a page for a top bar…), under the shared canvas shell (selection overlay, drop line, scaling).

import { useMemo } from "react";
import CanvasShell, { DomSurface } from "@/components/admin/marketing/builder/CanvasShell";
import BlocksForm, { hexToRgba } from "@/components/signup-forms/BlocksForm";
import { normalizeFormDesign } from "@/lib/signupForms/blocks";

const IDLE = { status: "idle", error: "", result: {}, submit: () => {}, reset: () => {} };

function frameWidthFor(type, device, design) {
  if (device === "mobile") return 375;
  if (type === "topbar") return 1200;
  if (type === "footer") return 380;
  if (type === "section") return Math.max(640, Math.min(1100, design.maxWidth + 80));
  if (type === "slidein") return Math.max(420, design.maxWidth + 80);
  return Math.max(560, design.maxWidth + 96);
}

export default function FormCanvas({ form, state, design: rawDesign, blocks, device, ...shell }) {
  const design = useMemo(() => normalizeFormDesign(rawDesign), [rawDesign]);
  const type = form.type || "popup";
  const frameWidth = frameWidthFor(type, device, design);
  const preview = useMemo(
    () => ({ ...form, contentMode: "blocks", blocks: { design: rawDesign, form: state === "form" ? blocks : [], success: state === "success" ? blocks : [] } }),
    [form, rawDesign, state, blocks]
  );
  const closable = ["popup", "slidein", "topbar"].includes(type);
  const stage =
    type === "popup"
      ? { background: `linear-gradient(${hexToRgba(design.backdropColor, design.backdropOpacity / 100)}, ${hexToRgba(design.backdropColor, design.backdropOpacity / 100)}), #eceff1`, padding: device === "mobile" ? "40px 12px" : "48px 40px", minHeight: device === "mobile" ? 640 : 520, display: "flex", alignItems: "center" }
      : type === "topbar"
        ? { background: "#f4f5f6", paddingBottom: 160 }
        : type === "slidein"
          ? { background: "#f4f5f6", padding: device === "mobile" ? "200px 12px 12px" : "120px 24px 24px", display: "flex", justifyContent: "flex-end" }
          : type === "footer"
            ? { background: "#000", padding: 24 }
            : { background: "#ffffff", padding: "40px 24px" };

  return (
    <CanvasShell
      {...shell}
      blocks={blocks}
      device={device}
      frameWidth={frameWidth}
      flow={type === "topbar" ? "row" : "column"}
      minHeight={type === "topbar" ? 120 : 200}
      ariaLabel="Form preview. Click a block to edit it; Alt+Arrow keys move the selected block."
      renderSurface={(s) => (
        <DomSurface {...s} label="Form preview">
          <div style={stage}>
            <div style={{ width: "100%", maxWidth: type === "slidein" ? design.maxWidth : undefined }}>
              <BlocksForm form={preview} placement={type} sub={IDLE} onClose={closable ? () => {} : undefined} editing={{ state }} />
            </div>
          </div>
        </DomSurface>
      )}
    />
  );
}
