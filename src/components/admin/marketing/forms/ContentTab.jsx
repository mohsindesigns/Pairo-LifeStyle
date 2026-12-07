"use client";

// Content tab of the sign-up form editor: form type, what it shows (sign-up or announcement),
// and the content itself in the visual builder or as HTML code (the same editor switch and code
// editor as the abandoned-cart reminder emails).

import { useRef, useState } from "react";
import { Check, CircleAlert, TriangleAlert } from "lucide-react";
import MediaPickerModal from "@/components/admin/MediaPickerModal";
import CodeEditor from "@/components/admin/cart-reminders/CodeEditor";
import { Card, Field, Button, ConfirmDialog, toast } from "@/components/admin/marketing/ui";
import { FORM_TYPES, IMAGE_POSITIONS, OPTIONAL_FIELDS, HTML_TAGS, HTML_TEMPLATES } from "@/lib/signupForms/defaults";
import { checkFormHtml } from "@/lib/signupForms/html";
import ColorInput from "./ColorInput";

const ART = {
  popup: [{ left: "25%", top: "18%", width: "50%", height: "64%" }],
  slidein: [{ right: "8%", bottom: "10%", width: "34%", height: "44%" }],
  topbar: [{ left: 0, top: 0, width: "100%", height: "18%" }],
  footer: [{ left: 0, bottom: 0, width: "100%", height: "30%", background: "#1d2327" }, { left: "8%", bottom: "8%", width: "26%", height: "12%", background: "#c3c4c7" }],
  section: [{ left: "12%", top: "34%", width: "76%", height: "32%" }],
};

function Text({ label, value, onChange, placeholder, hint, max = 200, multiline = false }) {
  return (
    <Field label={label} hint={hint}>
      {multiline ? (
        <textarea className="mk-textarea" rows={3} maxLength={max} value={value || ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="mk-input" maxLength={max} value={value || ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

function ImagePicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mk-field">
      <span className="mk-label">Banner image</span>
      <div className="mk-row">
        {value && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" style={{ width: 96, height: 64, objectFit: "cover", border: "1px solid #c3c4c7" }} />
        )}
        <Button size="sm" onClick={() => setOpen(true)}>
          {value ? "Replace image" : "Choose from Media Library"}
        </Button>
        {value && (
          <Button size="sm" variant="link" onClick={() => onChange("")}>
            Remove
          </Button>
        )}
      </div>
      <input className="mk-input" style={{ marginTop: 6 }} value={value || ""} placeholder="or paste an image URL: https://…" onChange={(e) => onChange(e.target.value)} aria-label="Image URL" />
      <MediaPickerModal open={open} onClose={() => setOpen(false)} onSelect={(item) => item?.url && onChange(item.url)} title="Choose banner image" />
    </div>
  );
}

function StyleFields({ style = {}, set }) {
  return (
    <div className="mkfo-grid2">
      {[
        ["background", "Background"],
        ["buttonColor", "Button"],
        ["buttonTextColor", "Button text"],
        ["textColor", "Text"],
      ].map(([k, label]) => (
        <div className="mk-field" key={k}>
          <label className="mk-label" htmlFor={`pf-style-${k}`}>{label}</label>
          <ColorInput id={`pf-style-${k}`} label={label} value={style[k]} onChange={(v) => set(`visual.style.${k}`, v)} />
        </div>
      ))}
      <div className="mk-field">
        <span className="mk-label">Corners</span>
        <span className="mk-seg" role="group" aria-label="Corners">
          {[["rounded", "Rounded"], ["square", "Square"]].map(([id, t]) => (
            <button key={id} type="button" className="mk-seg-btn" aria-pressed={(style.corners || "rounded") === id} onClick={() => set("visual.style.corners", id)}>
              {t}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

function VisualEditor({ form, set }) {
  const v = form.visual || {};
  const announcement = form.kind === "announcement";
  return (
    <>
      <Card title="Image">
        <div className="mk-stack">
          <ImagePicker value={v.image} onChange={(url) => set("visual.image", url)} />
          <div className="mk-field">
            <span className="mk-label">Image position</span>
            <span className="mk-seg" role="group" aria-label="Image position">
              {IMAGE_POSITIONS.map((p) => (
                <button key={p.id} type="button" className="mk-seg-btn" aria-pressed={(v.imagePosition || "left") === p.id} onClick={() => set("visual.imagePosition", p.id)}>
                  {p.label}
                </button>
              ))}
            </span>
            {form.type === "topbar" && <p className="mk-field-hint">Top bars are one line: the image is not shown there.</p>}
          </div>
        </div>
      </Card>
      <Card title="Text">
        <div className="mk-stack">
          <Text label="Badge" value={v.badge} max={80} placeholder="e.g. MEMBERS ONLY" hint="Small label above the title. Leave empty to hide it." onChange={(x) => set("visual.badge", x)} />
          <Text label="Title" value={v.title} max={200} onChange={(x) => set("visual.title", x)} />
          <Text label="Text" value={v.text} max={1000} multiline onChange={(x) => set("visual.text", x)} />
        </div>
      </Card>
      {announcement ? (
        <Card title="Button">
          <div className="mk-stack">
            <Text label="Button label" value={form.announcement?.buttonLabel} max={80} placeholder="e.g. Shop the collection" onChange={(x) => set("announcement.buttonLabel", x)} />
            <Text label="Button link" value={form.announcement?.buttonLink} max={1000} placeholder="/shop, /collections/sale or https://…" hint="Without both a label and a link the button is hidden." onChange={(x) => set("announcement.buttonLink", x)} />
            <label className="mkfo-check">
              <input type="checkbox" checked={Boolean(form.announcement?.openInNewTab)} onChange={(e) => set("announcement.openInNewTab", e.target.checked)} />
              Open the link in a new tab on the shop
            </label>
          </div>
        </Card>
      ) : (
        <Card title="Form">
          <div className="mk-stack">
            <div className="mk-field">
              <span className="mk-label">Fields to collect</span>
              <div className="mkfo-checks">
                <label className="mkfo-check mkfo-check--locked">
                  <input type="checkbox" checked disabled readOnly />
                  Email (always)
                </label>
                {OPTIONAL_FIELDS.map((f) => (
                  <label key={f.id} className="mkfo-check">
                    <input type="checkbox" checked={Boolean(v.fields?.[f.id])} onChange={(e) => set(`visual.fields.${f.id}`, e.target.checked)} />
                    {f.label}
                  </label>
                ))}
              </div>
              <p className="mk-field-hint">First name and phone are saved on the contact. Birthday and gender are kept with the sign-up (Sign-ups tab).</p>
            </div>
            <div className="mkfo-grid2">
              <Text label="Button label" value={v.buttonLabel} max={80} onChange={(x) => set("visual.buttonLabel", x)} />
              <Text label="Email placeholder" value={v.emailPlaceholder} max={120} onChange={(x) => set("visual.emailPlaceholder", x)} />
            </div>
            <Text
              label="Consent wording"
              value={v.consentText}
              max={600}
              multiline
              hint="Shown under the button and saved on the contact as proof of opt-in. Leave empty to show nothing (the contact then records the standard newsletter wording)."
              onChange={(x) => set("visual.consentText", x)}
            />
            <Text label="Small print" value={v.smallPrint} max={400} placeholder="e.g. No spam. Unsubscribe any time." onChange={(x) => set("visual.smallPrint", x)} />
          </div>
        </Card>
      )}
      <Card title="Style">
        <StyleFields style={v.style} set={set} />
      </Card>
    </>
  );
}

function HtmlEditor({ form, set }) {
  const code = useRef(null);
  const [replacing, setReplacing] = useState(null);
  const checks = checkFormHtml(form.html);
  const closable = ["popup", "slidein", "topbar"].includes(form.type);
  const v = form.visual || {};

  const insert = (tag) => {
    if (code.current) code.current.insert(tag);
  };
  const applyTemplate = (t) => {
    set("html", t.html);
    set("htmlTemplate", t.key);
    setReplacing(null);
    toast.success(`Started from “${t.name}”.`);
  };

  return (
    <>
      <Card title="Start from">
        <div className="mkfo-types">
          {HTML_TEMPLATES.map((t) => (
            <button key={t.key} type="button" className="mkfo-type" aria-pressed={form.htmlTemplate === t.key} onClick={() => (String(form.html || "").trim() ? setReplacing(t) : applyTemplate(t))}>
              <span className="mkfo-type-name">{t.name}</span>
            </button>
          ))}
        </div>
        <p className="mk-field-hint" style={{ marginTop: 8 }}>Replaces the code below.</p>
      </Card>
      <div style={{ border: "1px solid #1e1e1e" }}>
        <CodeEditor ref={code} value={form.html || ""} onChange={(x) => set("html", x)} label="Form HTML" minLines={22} />
      </div>
      <p className="mk-field-hint" style={{ marginTop: 6 }}>
        Scripts, iframes, embeds, event handlers (onclick…) and javascript: links are removed when you save and again on the shop. &lt;style&gt; is kept. The
        tags below become the real inputs and buttons; the shop handles the sign-up itself.
      </p>
      <div className="mkfo-grid2" style={{ marginTop: 12 }}>
        <Card title="Insert a tag">
          <p className="mk-field-hint" style={{ marginTop: 0 }}>Click a tag to insert it at the cursor.</p>
          <ul className="mkfo-taglist">
            {HTML_TAGS.filter((t) => closable || t.tag !== "{{ close_button }}").map((t) => (
              <li key={t.tag}>
                <button type="button" onClick={() => insert(t.tag)}>
                  {t.tag}
                </button>
                {t.required && <span className="mkfo-req">required</span>}
                <p>{t.meaning}</p>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => insert('<template data-state="success">\n  <p>Thanks, {{ first_name }}! Your code: {{ coupon_code }}</p>\n</template>')}>
                {'<template data-state="success">'}
              </button>
              <p>The thank-you state, shown after a sign-up instead of the form. Without it the thank-you text from the After sign-up tab is shown.</p>
            </li>
          </ul>
          <p className="mk-field-hint">The button label, email placeholder and consent wording come from these fields:</p>
          <div className="mk-stack" style={{ gap: 8 }}>
            <Text label="Button label" value={v.buttonLabel} max={80} onChange={(x) => set("visual.buttonLabel", x)} />
            <Text label="Email placeholder" value={v.emailPlaceholder} max={120} onChange={(x) => set("visual.emailPlaceholder", x)} />
            <Text label="Consent wording" value={v.consentText} max={600} multiline onChange={(x) => set("visual.consentText", x)} />
          </div>
        </Card>
        <Card title="Checks">
          <ul className="mkfo-checklist">
            {[
              [checks.hasFormStart && checks.hasFormEnd, "{{ form_start }} and {{ form_end }} found", "Add {{ form_start }} … {{ form_end }} around the inputs."],
              [checks.emailInsideForm, "Email field found", checks.hasEmail ? "{{ email_input }} must be between {{ form_start }} and {{ form_end }}." : "Add {{ email_input }}: without it nobody can sign up."],
              [checks.submitInsideForm, "Submit button found", checks.hasSubmit ? "{{ submit_button }} must be between {{ form_start }} and {{ form_end }}." : "Add {{ submit_button }}."],
            ].map(([ok, good, bad]) => (
              <li key={good} className={ok ? "mkfo-ok" : "mkfo-bad"}>
                {ok ? <Check aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
                <span>{ok ? good : bad}</span>
              </li>
            ))}
            <li className={checks.hasConsent ? "mkfo-ok" : "mkfo-warn"}>
              {checks.hasConsent ? <Check aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
              <span>{checks.hasConsent ? "Consent wording shown" : "No {{ consent_text }}: people will not see what they agree to (recommended)."}</span>
            </li>
            <li className={checks.hasSuccess ? "mkfo-ok" : "mkfo-warn"}>
              {checks.hasSuccess ? <Check aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
              <span>{checks.hasSuccess ? "Thank-you state found" : "No thank-you template: the After sign-up thank-you text is shown instead."}</span>
            </li>
          </ul>
          {!checks.ok && <p className="mk-field-error" style={{ marginTop: 10 }}>The form cannot go live until the red checks pass.</p>}
        </Card>
      </div>
      <ConfirmDialog
        open={Boolean(replacing)}
        title={`Start from “${replacing?.name}”?`}
        body="This replaces the HTML code you have now."
        confirmLabel="Replace code"
        onConfirm={() => applyTemplate(replacing)}
        onCancel={() => setReplacing(null)}
      />
    </>
  );
}

export default function ContentTab({ form, set, onTypeChange }) {
  const floating = ["popup", "slidein", "topbar"].includes(form.type);
  const announcement = form.kind === "announcement";
  const html = form.contentMode === "html" && !announcement;
  return (
    <div className="mk-stack">
      <Card title="Form type">
        <div className="mkfo-types" role="group" aria-label="Form type">
          {FORM_TYPES.map((t) => (
            <button key={t.id} type="button" className="mkfo-type" aria-pressed={form.type === t.id} onClick={() => onTypeChange(t.id)}>
              <span className="mkfo-type-art" aria-hidden="true">
                {ART[t.id].map((st, i) => (
                  <span key={i} style={st} />
                ))}
              </span>
              <span className="mkfo-type-name">{t.label}</span>
              <span className="mkfo-type-hint">{t.hint}</span>
            </button>
          ))}
        </div>
        {floating && (
          <div className="mk-field" style={{ marginTop: 12 }}>
            <span className="mk-label">It shows</span>
            <span className="mk-seg" role="group" aria-label="What the form shows">
              {[["signup", "Sign-up form"], ["announcement", "Announcement (image + button, no email)"]].map(([id, t]) => (
                <button key={id} type="button" className="mk-seg-btn" aria-pressed={(form.kind || "signup") === id} onClick={() => set("kind", id)}>
                  {t}
                </button>
              ))}
            </span>
          </div>
        )}
      </Card>

      {!announcement && (
        <div className="mkfo-modebar" role="tablist" aria-label="Content editor">
          {[["visual", "Visual builder"], ["html", "HTML code"]].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={(form.contentMode || "visual") === k} className={`mkfo-modebtn ${k === "html" ? "mkfo-modebtn--html" : ""}`} onClick={() => set("contentMode", k)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {html ? <HtmlEditor form={form} set={set} /> : <VisualEditor form={form} set={set} />}
    </div>
  );
}
