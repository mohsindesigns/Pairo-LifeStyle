"use client";

// Settings of one block in the sign-up form builder (the shared BlockSettingsFrame draws the
// header, the actions and the column editor around these). Built from the email builder's
// controls so both builders look and behave the same.

import { useState } from "react";
import { ImagePlus, Info, ShieldCheck, X } from "lucide-react";
import MediaPickerModal from "@/components/admin/MediaPickerModal";
import { ALIGN, ImageFields, LinkInput, TextInput, fieldIssues } from "@/components/admin/marketing/builder/BlockSettings";
import { Callout, Check, ColorField, EbField, RangeField, Segmented } from "@/components/admin/marketing/builder/controls";
import RichTextEditor from "@/components/admin/marketing/builder/RichTextEditor";
import { FORM_DESIGN_DEFAULTS, FORM_MERGE_TAGS } from "@/lib/signupForms/blocks";

const WEIGHTS = [
  { value: 400, label: "Normal" },
  { value: 600, label: "Semi" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Extra" },
  { value: 900, label: "Black" },
];

const designOf = (remote) => ({ ...FORM_DESIGN_DEFAULTS, ...(remote?.design || {}) });
// Form types without a close: the shop hides "Close the form" buttons there.
const CANNOT_CLOSE = ["footer", "section"];

function Align({ p, patch, fallback = "center" }) {
  return (
    <EbField label="Alignment">
      <Segmented label="Alignment" value={p.align || fallback} onChange={(v) => patch({ align: v })} options={ALIGN} />
    </EbField>
  );
}

function Spacing({ p, patch }) {
  return (
    <>
      <RangeField label="Space above" value={Number(p.padTop) || 0} min={0} max={80} step={2} onChange={(v) => patch({ padTop: v }, "padTop")} />
      <RangeField label="Space below" value={Number(p.padBottom) || 0} min={0} max={80} step={2} onChange={(v) => patch({ padBottom: v }, "padBottom")} />
    </>
  );
}

function Weight({ p, patch }) {
  const w = Number(p.weight) || 700;
  const value = WEIGHTS.reduce((best, o) => (Math.abs(o.value - w) < Math.abs(best - w) ? o.value : best), 700);
  return (
    <EbField label="Weight">
      <Segmented label="Font weight" value={value} onChange={(v) => patch({ weight: v })} options={WEIGHTS} />
    </EbField>
  );
}

/** Corner radius that follows the design until it is set here. */
function Radius({ p, patch, inherited, label = "Corner radius" }) {
  const own = p.radius !== null && p.radius !== undefined;
  return (
    <>
      <Check label={`${label}: same as the design (${inherited}px)`} checked={!own} onChange={(v) => patch({ radius: v ? null : inherited })} />
      {own && <RangeField label={label} value={Number(p.radius) || 0} min={0} max={60} onChange={(v) => patch({ radius: v }, "radius")} />}
    </>
  );
}

function Width({ p, patch, min = 120, max = 800 }) {
  return (
    <>
      <Check label="Full width" checked={p.fullWidth !== false} onChange={(v) => patch({ fullWidth: v })} />
      {p.fullWidth === false && <RangeField label="Width" value={Number(p.width) || 320} min={min} max={max} step={10} onChange={(v) => patch({ width: v }, "width")} />}
    </>
  );
}

function LogoFields({ p, patch, issues }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <EbField label="Image" issues={fieldIssues(issues, "src")} hint={p.src ? undefined : "Empty: the store logo from Settings › Header is used."}>
        {p.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.src} alt="" style={{ width: "100%", maxHeight: 100, objectFit: "contain", background: "#f0f0f1", display: "block" }} />
        ) : null}
        <div className="eb-row">
          <button type="button" className="eb-btn eb-grow" onClick={() => setOpen(true)}>
            <ImagePlus aria-hidden="true" /> {p.src ? "Replace" : "Choose from media"}
          </button>
          {p.src && (
            <button type="button" className="eb-iconbtn" title="Use the store logo" aria-label="Use the store logo" onClick={() => patch({ src: "" }, "src")}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </EbField>
      {p.src && <TextInput label="Alt text" value={p.alt} onChange={(v) => patch({ alt: v }, "alt")} maxLength={200} hint="What the image shows (read by screen readers)." />}
      <RangeField label="Width" value={Number(p.width) || 120} min={24} max={400} step={4} onChange={(v) => patch({ width: v }, "width")} />
      <MediaPickerModal
        open={open}
        onClose={() => setOpen(false)}
        title="Choose a logo"
        onSelect={(item) => {
          const it = Array.isArray(item) ? item[0] : item;
          if (!it?.url) return;
          patch({ src: it.url, ...(p.alt ? {} : { alt: it.altText || it.title || "" }) }, "src");
        }}
      />
    </>
  );
}

function FieldFields({ block, p, patch, remote }) {
  const d = designOf(remote);
  return (
    <>
      <TextInput label="Label" value={p.label} onChange={(v) => patch({ label: v }, "label")} maxLength={80} hint="Read by screen readers; shown above the box when you tick Show the label." />
      <Check label="Show the label above the box" checked={p.showLabel} onChange={(v) => patch({ showLabel: v })} />
      <TextInput label="Placeholder" value={p.placeholder} onChange={(v) => patch({ placeholder: v }, "placeholder")} maxLength={120} />
      {block.type === "email" ? (
        <Callout icon={Info}>Every form needs exactly one email field. It is always required.</Callout>
      ) : (
        <Check label="Required" checked={p.required} onChange={(v) => patch({ required: v })} />
      )}
      {block.type === "birthday" && <p className="eb-hint">People type the day and month (DD/MM). Kept with the sign-up.</p>}
      {block.type === "gender" && <p className="eb-hint">Choices: Woman, Man, Prefer not to say. Kept with the sign-up.</p>}
      <Width p={p} patch={patch} />
      <Radius p={p} patch={patch} inherited={d.inputRadius} />
      <Align p={p} patch={patch} />
      <Spacing p={p} patch={patch} />
      <p className="eb-hint">Box height and colours are set for all fields in Design.</p>
    </>
  );
}

function ButtonLook({ p, patch, remote, submit = false }) {
  const d = designOf(remote);
  return (
    <>
      {(submit || p.variant !== "link") && (
        <>
          <ColorField label="Button colour" value={p.bg} onChange={(v) => patch({ bg: v }, "bg")} allowEmpty emptyLabel="Design" fallback={d.buttonColor} />
          <ColorField label="Text colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Design" fallback={d.buttonTextColor} />
          <Radius p={p} patch={patch} inherited={d.buttonRadius} />
        </>
      )}
      <RangeField label="Font size" value={Number(p.size) || 14} min={10} max={28} onChange={(v) => patch({ size: v }, "size")} />
      <Weight p={p} patch={patch} />
      <Check label="Capital letters" checked={p.uppercase} onChange={(v) => patch({ uppercase: v })} />
    </>
  );
}

/** Fields for one block (also used for the blocks inside a two-column block). */
export default function FormBlockFields({ block, patch, issues, remote, nested = false }) {
  const p = block.props || {};
  const d = designOf(remote);
  switch (block.type) {
    case "logo":
      return (
        <>
          <LogoFields p={p} patch={patch} issues={issues} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "heading":
      return (
        <>
          <TextInput label="Heading" value={p.text} onChange={(v) => patch({ text: v }, "text")} issues={fieldIssues(issues, "text")} mergeTags tags={FORM_MERGE_TAGS} multiline maxLength={300} />
          <RangeField label="Size" value={Number(p.size) || 32} min={10} max={80} onChange={(v) => patch({ size: v }, "size")} />
          <Weight p={p} patch={patch} />
          <Check label="Capital letters" checked={p.uppercase} onChange={(v) => patch({ uppercase: v })} />
          <RangeField label="Letter spacing" value={Number(p.tracking) || 0} min={-10} max={40} unit="" onChange={(v) => patch({ tracking: v }, "tracking")} />
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Design text colour" fallback={d.textColor} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "text":
      return (
        <>
          <EbField label="Text" issues={fieldIssues(issues, "html")}>
            <RichTextEditor value={p.html} onChange={(v) => patch({ html: v }, "html")} mergeTags={FORM_MERGE_TAGS} />
          </EbField>
          <RangeField label="Size" value={Number(p.size) || 15} min={10} max={32} onChange={(v) => patch({ size: v }, "size")} />
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Design text colour" fallback={d.textColor} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "image":
      return (
        <>
          <ImageFields p={p} patch={patch} issues={issues} nested={nested} allowBleed={false} maxWidth={800} linkHint="Where a click on the image goes (optional)." />
          <RangeField label="Corner radius" value={Number(p.radius) || 0} min={0} max={60} onChange={(v) => patch({ radius: v }, "radius")} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "button":
      return (
        <>
          <TextInput label="Label" value={p.label} onChange={(v) => patch({ label: v }, "label")} issues={fieldIssues(issues, "label")} mergeTags tags={FORM_MERGE_TAGS} maxLength={80} />
          <EbField label="When clicked">
            <Segmented
              label="Button action"
              value={p.action || "link"}
              onChange={(v) => patch({ action: v })}
              options={[
                { value: "link", label: "Open a link" },
                { value: "close", label: "Close the form" },
              ]}
            />
          </EbField>
          {(p.action || "link") === "link" && <LinkInput value={p.url} onChange={(v) => patch({ url: v }, "url")} issues={fieldIssues(issues, "url")} hint="A page such as /shop, or a full address." />}
          {p.action === "close" && CANNOT_CLOSE.includes(remote?.formType) && (
            <Callout icon={Info}>Footer and page-section forms can&apos;t be closed, so this button is hidden there.</Callout>
          )}
          <EbField label="Style">
            <Segmented
              label="Button style"
              value={p.variant || "solid"}
              onChange={(v) => patch({ variant: v })}
              options={[
                { value: "solid", label: "Solid" },
                { value: "outline", label: "Outline" },
                { value: "link", label: "Text link" },
              ]}
            />
          </EbField>
          {p.variant !== "link" && <Check label="Full width" checked={p.fullWidth} onChange={(v) => patch({ fullWidth: v })} />}
          <ButtonLook p={p} patch={patch} remote={remote} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "email":
    case "first_name":
    case "phone":
    case "birthday":
    case "gender":
      return <FieldFields block={block} p={p} patch={patch} remote={remote} />;
    case "consent":
      return (
        <>
          <TextInput label="Wording" value={p.text} onChange={(v) => patch({ text: v }, "text")} issues={fieldIssues(issues, "text")} multiline maxLength={600} />
          <Callout icon={ShieldCheck}>This wording is saved on the contact as proof of what they agreed to.</Callout>
          <Check label="Show a checkbox" checked={p.checkbox !== false} onChange={(v) => patch({ checkbox: v })} />
          {p.checkbox !== false ? (
            <Check label="Must be ticked to sign up" checked={p.required !== false} onChange={(v) => patch({ required: v })} />
          ) : (
            <p className="eb-hint">Shown as text: signing up counts as agreeing.</p>
          )}
          {p.checkbox !== false && p.required === false && <p className="eb-hint">When the box is left empty, the standard newsletter wording is recorded instead.</p>}
          <RangeField label="Size" value={Number(p.size) || 13} min={10} max={20} onChange={(v) => patch({ size: v }, "size")} />
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Design text colour" fallback={d.textColor} />
          <Align p={p} patch={patch} fallback="left" />
          <Spacing p={p} patch={patch} />
        </>
      );
    case "submit":
      return (
        <>
          <TextInput label="Label" value={p.label} onChange={(v) => patch({ label: v }, "label")} issues={fieldIssues(issues, "label")} maxLength={80} placeholder="Subscribe" />
          <Callout icon={Info}>Every form needs exactly one submit button. Error messages show under it.</Callout>
          <Width p={p} patch={patch} min={80} />
          <RangeField label="Height" value={Number(p.height) || 48} min={32} max={80} onChange={(v) => patch({ height: v }, "height")} />
          <ButtonLook p={p} patch={patch} remote={remote} submit />
          <Align p={p} patch={patch} />
          <Spacing p={p} patch={patch} />
        </>
      );
    case "smallprint":
      return (
        <>
          <TextInput label="Text" value={p.text} onChange={(v) => patch({ text: v }, "text")} multiline maxLength={400} />
          <RangeField label="Size" value={Number(p.size) || 12} min={9} max={18} onChange={(v) => patch({ size: v }, "size")} />
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Design text colour (faded)" fallback={d.textColor} />
          <Align p={p} patch={patch} />
          <Spacing p={p} patch={patch} />
        </>
      );
    case "coupon":
      return (
        <>
          <TextInput label="Label above the code" value={p.label} onChange={(v) => patch({ label: v }, "label")} maxLength={80} placeholder="Your code" />
          <EbField label="Box">
            <Segmented
              label="Code box"
              value={p.style || "dashed"}
              onChange={(v) => patch({ style: v })}
              options={[
                { value: "dashed", label: "Dashed" },
                { value: "solid", label: "Solid" },
                { value: "plain", label: "None" },
              ]}
            />
          </EbField>
          <RangeField label="Size" value={Number(p.size) || 22} min={12} max={40} onChange={(v) => patch({ size: v }, "size")} />
          <Check label="Show a Copy code link" checked={p.showCopy !== false} onChange={(v) => patch({ showCopy: v })} />
          <Callout icon={Info}>Shows the reward code from the After sign-up tab ({"{{ coupon_code }}"}). Hidden when the form gives no reward.</Callout>
          <Align p={p} patch={patch} />
          <Spacing p={p} patch={patch} />
        </>
      );
    case "divider":
      return (
        <>
          <ColorField label="Colour" value={p.color} onChange={(v) => patch({ color: v }, "color")} allowEmpty emptyLabel="Faded text colour" fallback={d.textColor} />
          <RangeField label="Thickness" value={Number(p.thickness) || 1} min={1} max={8} onChange={(v) => patch({ thickness: v }, "thickness")} />
          <RangeField label="Width" value={Number(p.width) || 100} min={10} max={100} step={5} unit="%" onChange={(v) => patch({ width: v }, "width")} />
          <Align p={p} patch={patch} />
          {!nested && <Spacing p={p} patch={patch} />}
        </>
      );
    case "spacer":
      return <RangeField label="Height" value={Number(p.height) || 24} min={4} max={200} step={4} onChange={(v) => patch({ height: v }, "height")} />;
    default:
      return null;
  }
}

/** Options of the two-column block itself. */
export function FormColumnsOptions({ block, patch }) {
  const p = block.props || {};
  return (
    <>
      <RangeField label="Gap between the columns" value={Number(p.gap ?? 16)} min={0} max={64} step={2} onChange={(v) => patch({ gap: v }, "gap")} />
      <EbField label="Line up">
        <Segmented
          label="Vertical alignment"
          value={p.valign || "top"}
          onChange={(v) => patch({ valign: v })}
          options={[
            { value: "top", label: "Top" },
            { value: "center", label: "Middle" },
          ]}
        />
      </EbField>
      <Spacing p={p} patch={patch} />
    </>
  );
}
