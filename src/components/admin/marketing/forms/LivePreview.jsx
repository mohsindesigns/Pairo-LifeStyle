"use client";

// Right-hand live preview of the form being edited: the storefront's own component in preview mode
// (nothing is submitted, links do not navigate), at desktop or mobile width, in its form /
// thank-you / error state.

import SignupFormView from "@/components/signup-forms/SignupFormView";
import { normalizeFormDesign } from "@/lib/signupForms/blocks";

/** The width the shop gives a popup or slide-in (SignupFormsHost), on a desktop screen. */
function frameMaxWidth(form, mode) {
  if (form.type === "popup" && mode !== "blocks") return mode === "visual" && form.visual?.image && form.visual?.imagePosition === "left" ? 780 : 460;
  if (form.type === "slidein") return mode === "blocks" ? normalizeFormDesign(form.blocks?.design).maxWidth : 380;
  return undefined;
}

function Seg({ label, value, onChange, options }) {
  return (
    <span className="mk-seg" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" className="mk-seg-btn" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </span>
  );
}

export default function LivePreview({ form, device, onDevice, state, onState }) {
  const announcement = form.kind === "announcement";
  // Announcements always show the visual builder's layout, whatever editor the form was last in.
  const mode = announcement ? "visual" : form.contentMode || "visual";
  const closable = ["popup", "slidein", "topbar"].includes(form.type);
  const frame = ["mkfo-frame", device === "mobile" && "mkfo-frame--mobile", form.type === "footer" && "mkfo-frame--footer"].filter(Boolean).join(" ");
  const maxWidth = device === "mobile" ? undefined : frameMaxWidth(form, mode);
  const stage = ["mkfo-stage", form.type === "topbar" && "mkfo-stage--topbar", form.type === "slidein" && "mkfo-stage--slidein"].filter(Boolean).join(" ");
  return (
    <div>
      <div className="mkfo-preview-bar">
        <Seg label="Preview width" value={device} onChange={onDevice} options={[["desktop", "Desktop"], ["mobile", "Mobile"]]} />
        {!announcement && <Seg label="Preview state" value={state} onChange={onState} options={[["form", "Form"], ["success", "Thank-you"], ["error", "Error"]]} />}
      </div>
      {/* A click on a link in the preview (an announcement's button…) must not leave the editor. */}
      <div
        className={stage}
        onClickCapture={(e) => {
          if (e.target.closest?.("a[href]")) e.preventDefault();
        }}
      >
        <div className={frame} style={maxWidth ? { maxWidth } : undefined}>
          <SignupFormView
            // A new key per state resets the preview's own submit state when the toggle changes.
            key={`${state}-${form.contentMode}-${form.kind}`}
            form={form}
            placement={form.type}
            preview
            previewState={announcement ? "form" : state}
            onClose={closable ? () => {} : undefined}
          />
        </div>
      </div>
      <p className="mkfo-note">Preview only: nothing is sent from here. Use “Preview on site” to see it on a real page.</p>
    </div>
  );
}
