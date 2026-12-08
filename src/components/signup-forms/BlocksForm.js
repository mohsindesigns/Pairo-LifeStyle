"use client";

// A drag & drop sign-up form (contentMode "blocks") as React, the same on the storefront, in the
// admin's live preview and on the builder's canvas. The frame (layout, panel image, sizes, colours,
// close button) comes from the content's design; the blocks are rendered one by one (no HTML
// injection except the text blocks' sanitised rich text). Submission goes through the same
// useSignupSubmit flow as the other modes (honeypot, thank-you, reward code, double opt-in).
//
// Layout follows the width of the box it sits in (container queries): two-panel popups stack
// image-on-top below 576 px, two columns stack below 448 px. `fit` keeps a popup inside the
// viewport with its content scrolling. `editing` (the builder) marks every block with
// data-eb-id / data-eb-parent, shows sample merge values and makes the inputs inert.

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, ImageIcon, X } from "lucide-react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { useOptionalSiteData } from "@/context/SiteContext";
import {
  GENDER_CHOICES,
  IMAGE_LAYOUTS,
  applyFormMerge,
  applyFormMergeHtml,
  formFontStack,
  normalizeFormBlocks,
  sanitizeBlockHtml,
} from "@/lib/signupForms/blocks";

const isExternal = (href) => /^(https?:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);

export function hexToRgba(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const justify = (align) => (align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center");
const SAMPLE = { firstName: "Sarah", couponCode: "SARAH10" };

/** Big headings shrink a little on narrow boxes (cqi = 1% of the nearest container's width). */
const headingSize = (size) => (size > 20 ? `min(${size}px, calc(${Math.round(size * 0.72)}px + 1.6cqi))` : `${size}px`);

function marks(editing, id, parent) {
  if (!editing) return {};
  return parent ? { "data-eb-id": id, "data-eb-parent": parent } : { "data-eb-id": id };
}

// ── blocks ──────────────────────────────────────────────────────────────────────────────────────

function Field({ block, design, ctx, value, onChange }) {
  const p = block.props;
  const id = useId();
  const radius = p.radius ?? design.inputRadius;
  const style = {
    height: design.inputHeight,
    borderRadius: radius,
    border: `1px solid ${design.inputBorder}`,
    background: design.inputBackground,
    color: design.inputText,
  };
  const width = p.fullWidth ? "100%" : `min(100%, ${p.width}px)`;
  const label = p.label || "Field";
  const inert = ctx.editing ? { tabIndex: -1, readOnly: true, style: { ...style, pointerEvents: "none" } } : { style };
  const common = {
    id,
    placeholder: p.placeholder || undefined,
    "aria-required": block.type === "email" || p.required ? true : undefined,
    className: "w-full px-4 text-base @md:text-sm outline-none focus:ring-2 focus:ring-offset-1 focus:ring-current placeholder:opacity-60",
    value: value || "",
    onChange: (e) => onChange(e.target.value),
    ...inert,
  };
  let control;
  if (block.type === "gender") {
    control = (
      <ThemedSelect
        id={id}
        aria-label={label}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-4 text-base @md:text-sm text-left"
        style={inert.style}
        disabled={ctx.editing}
      >
        <option value="">{p.placeholder || "Gender (optional)"}</option>
        {GENDER_CHOICES.map((g) => (
          <option key={g} value={g}>
            {g}
          </option>
        ))}
      </ThemedSelect>
    );
  } else if (block.type === "email") {
    control = <input {...common} type="email" autoComplete="email" inputMode="email" maxLength={254} aria-invalid={ctx.error && ctx.errorField === "email" ? true : undefined} />;
  } else if (block.type === "first_name") {
    control = <input {...common} type="text" autoComplete="given-name" maxLength={100} />;
  } else if (block.type === "phone") {
    control = <input {...common} type="tel" autoComplete="tel" inputMode="tel" maxLength={50} />;
  } else {
    control = <input {...common} type="text" inputMode="numeric" maxLength={5} />;
  }
  return (
    <div style={{ display: "flex", justifyContent: justify(p.align) }}>
      <div style={{ width }} className="flex flex-col gap-1">
        <label htmlFor={id} className={p.showLabel ? "text-xs font-semibold" : "sr-only"} style={p.showLabel ? { opacity: 0.85 } : undefined}>
          {label}
          {p.required && block.type !== "email" ? " *" : ""}
        </label>
        {control}
      </div>
    </div>
  );
}

function Button({ p, design, ctx }) {
  const bg = p.bg || design.buttonColor;
  const fg = p.color || design.buttonTextColor;
  const radius = p.radius ?? design.buttonRadius;
  const variant = p.variant || "solid";
  const style = {
    minHeight: variant === "link" ? undefined : 46,
    borderRadius: radius,
    fontSize: p.size,
    fontWeight: p.weight,
    textTransform: p.uppercase ? "uppercase" : "none",
    letterSpacing: p.uppercase ? "0.12em" : undefined,
    ...(variant === "solid" ? { background: bg, color: fg } : variant === "outline" ? { border: `2px solid ${bg}`, color: bg, background: "transparent" } : { color: p.color || design.textColor, textDecoration: "underline", background: "transparent" }),
    width: p.fullWidth && variant !== "link" ? "100%" : undefined,
    pointerEvents: ctx.editing ? "none" : undefined,
  };
  const cls = `inline-flex items-center justify-center text-center ${variant === "link" ? "px-1 py-1" : "px-6 py-2.5"} transition-opacity hover:opacity-90 cursor-pointer`;
  const label = applyFormMerge(p.label || "Continue", ctx.merge);
  let el;
  if (p.action === "close") {
    el = (
      <button type="button" className={cls} style={style} onClick={ctx.onClose || undefined} tabIndex={ctx.editing ? -1 : undefined}>
        {label}
      </button>
    );
  } else if (isExternal(p.url || "")) {
    el = (
      <a href={p.url} className={cls} style={style} tabIndex={ctx.editing ? -1 : undefined}>
        {label}
      </a>
    );
  } else {
    el = (
      <Link href={p.url || "/"} className={cls} style={style} onClick={ctx.onClose || undefined} tabIndex={ctx.editing ? -1 : undefined}>
        {label}
      </Link>
    );
  }
  return <div style={{ display: "flex", justifyContent: justify(p.align) }}>{el}</div>;
}

function CouponBox({ p, design, ctx }) {
  const [copied, setCopied] = useState(false);
  const code = ctx.merge.couponCode;
  if (!code) return null;
  const border = p.style === "plain" ? "none" : `2px ${p.style === "solid" ? "solid" : "dashed"} ${design.textColor}`;
  return (
    <div className="flex flex-col gap-1.5" style={{ alignItems: justify(p.align), textAlign: p.align }}>
      {p.label && <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ opacity: 0.75 }}>{p.label}</span>}
      <div className="flex items-center gap-2 flex-wrap" style={{ justifyContent: justify(p.align) }}>
        <span className="inline-block px-4 py-2 font-bold tracking-[0.14em]" style={{ border, borderRadius: Math.min(design.inputRadius, 12), fontSize: p.size }}>
          {code}
        </span>
        {p.showCopy && (
          <button
            type="button"
            tabIndex={ctx.editing ? -1 : undefined}
            onClick={() => {
              try {
                navigator.clipboard?.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                // clipboard blocked
              }
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold underline cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            {copied ? "Copied" : "Copy code"}
          </button>
        )}
      </div>
    </div>
  );
}

function Logo({ p, ctx }) {
  const site = useOptionalSiteData();
  const src = p.src || site?.headerConfig?.logoUrl || "";
  const name = site?.brand?.footerBrandName || site?.brand?.name || "PAIRO";
  return (
    <div style={{ display: "flex", justifyContent: justify(p.align) }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={p.alt || name} style={{ width: `min(100%, ${p.width}px)`, height: "auto", display: "block" }} draggable={ctx.editing ? false : undefined} />
      ) : (
        <span className="font-black uppercase tracking-[0.2em]" style={{ fontSize: Math.max(14, Math.round(p.width / 5)) }}>
          {name}
        </span>
      )}
    </div>
  );
}

function ImageBlock({ p, ctx }) {
  if (!p.src) {
    if (!ctx.editing) return null;
    return (
      <div className="flex items-center justify-center gap-2 text-xs" style={{ height: 120, background: "rgba(127,127,127,.12)", borderRadius: p.radius }}>
        <ImageIcon className="w-4 h-4" aria-hidden="true" /> Choose an image
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  const img = <img src={p.src} alt={p.alt || ""} style={{ width: p.width === "full" ? "100%" : `min(100%, ${p.width}px)`, height: "auto", display: "block", borderRadius: p.radius }} draggable={ctx.editing ? false : undefined} />;
  const inner = p.url ? (
    isExternal(p.url) ? (
      <a href={p.url} tabIndex={ctx.editing ? -1 : undefined}>{img}</a>
    ) : (
      <Link href={p.url} onClick={ctx.onClose || undefined} tabIndex={ctx.editing ? -1 : undefined}>{img}</Link>
    )
  ) : (
    img
  );
  return <div style={{ display: "flex", justifyContent: justify(p.align) }}>{inner}</div>;
}

function Block({ block, design, ctx, parent = null }) {
  const p = block.props || {};
  let body = null;
  switch (block.type) {
    case "logo":
      body = <Logo p={p} ctx={ctx} />;
      break;
    case "heading":
      // role="heading" rather than <h2>: the admin's global h2 rule would override the size in the builder.
      body = (
        <div
          role="heading"
          aria-level={2}
          className="m-0 break-words"
          style={{
            fontSize: headingSize(p.size),
            fontWeight: p.weight,
            lineHeight: 1.1,
            textTransform: p.uppercase ? "uppercase" : "none",
            letterSpacing: p.tracking ? `${p.tracking / 100}em` : undefined,
            color: p.color || undefined,
            textAlign: p.align,
          }}
        >
          {applyFormMerge(p.text, ctx.merge)}
        </div>
      );
      break;
    case "text":
      body = (
        <div
          className="pf-rich break-words [&_p]:m-0 [&_p+p]:mt-2 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
          style={{ fontSize: p.size, lineHeight: 1.5, color: p.color || undefined, opacity: p.color ? 1 : 0.85, textAlign: p.align }}
          dangerouslySetInnerHTML={{ __html: applyFormMergeHtml(sanitizeBlockHtml(p.html), ctx.merge) }}
        />
      );
      break;
    case "image":
      body = <ImageBlock p={p} ctx={ctx} />;
      break;
    case "button":
      body = <Button p={p} design={design} ctx={ctx} />;
      break;
    case "email":
    case "first_name":
    case "phone":
    case "birthday":
    case "gender":
      body = <Field block={block} design={design} ctx={ctx} value={ctx.values[block.type]} onChange={(v) => ctx.setValue(block.type, v)} />;
      break;
    case "consent":
      body = p.checkbox === false ? (
        <p className="m-0 leading-snug whitespace-pre-line" style={{ fontSize: p.size, color: p.color || undefined, opacity: p.color ? 1 : 0.8, textAlign: p.align }}>
          {p.text}
        </p>
      ) : (
        <label className="flex items-start gap-2 cursor-pointer leading-snug" style={{ fontSize: p.size, color: p.color || undefined, justifyContent: justify(p.align), textAlign: "left" }}>
          <input
            type="checkbox"
            className="mt-0.5 w-4 h-4 shrink-0 cursor-pointer"
            style={{ accentColor: design.buttonColor, pointerEvents: ctx.editing ? "none" : undefined }}
            checked={Boolean(ctx.values.consent)}
            onChange={(e) => ctx.setValue("consent", e.target.checked)}
            aria-required={p.required ? true : undefined}
            aria-invalid={ctx.errorField === "consent" ? true : undefined}
            tabIndex={ctx.editing ? -1 : undefined}
          />
          <span style={{ opacity: p.color ? 1 : 0.85 }}>{p.text}</span>
        </label>
      );
      break;
    case "submit": {
      const radius = p.radius ?? design.buttonRadius;
      body = (
        <div className="flex flex-col gap-1.5" style={{ alignItems: justify(p.align) }}>
          <button
            type="submit"
            disabled={ctx.sending}
            tabIndex={ctx.editing ? -1 : undefined}
            className="px-6 cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              width: p.fullWidth ? "100%" : `min(100%, ${p.width}px)`,
              height: p.height,
              background: p.bg || design.buttonColor,
              color: p.color || design.buttonTextColor,
              borderRadius: radius,
              fontSize: p.size,
              fontWeight: p.weight,
              textTransform: p.uppercase ? "uppercase" : "none",
              letterSpacing: p.uppercase ? "0.14em" : undefined,
              pointerEvents: ctx.editing ? "none" : undefined,
            }}
          >
            {ctx.sending ? "Sending…" : p.label || "Subscribe"}
          </button>
          {ctx.error && (
            <p role="alert" className="m-0 text-xs font-semibold" style={{ color: "#dc2626", alignSelf: "stretch", textAlign: p.align }}>
              {ctx.error}
            </p>
          )}
        </div>
      );
      break;
    }
    case "smallprint":
      body = (
        <p className="m-0 leading-snug whitespace-pre-line" style={{ fontSize: p.size, color: p.color || undefined, opacity: p.color ? 1 : 0.6, textAlign: p.align }}>
          {p.text}
        </p>
      );
      break;
    case "coupon":
      body = <CouponBox p={p} design={design} ctx={ctx} />;
      break;
    case "divider":
      body = (
        <div style={{ display: "flex", justifyContent: justify(p.align) }}>
          <hr className="m-0 border-0" style={{ width: `${p.width}%`, borderTop: `${p.thickness}px solid ${p.color || hexToRgba(design.textColor, 0.18)}` }} />
        </div>
      );
      break;
    case "spacer":
      body = <div aria-hidden="true" style={{ height: p.height }} />;
      break;
    case "columns":
      body = (
        <div className="@container">
          <div className="grid grid-cols-1 @md:grid-cols-2" style={{ gap: p.gap, alignItems: p.valign === "center" ? "center" : "start" }}>
            {["left", "right"].map((side) => (
              <div key={side} className="flex flex-col min-w-0" style={{ gap: design.gap }}>
                {(p[side] || []).map((c) => (
                  <Block key={c.id} block={c} design={design} ctx={ctx} parent={block.id} />
                ))}
              </div>
            ))}
          </div>
        </div>
      );
      break;
    default:
      return null;
  }
  if (body === null) return null;
  const padded = block.type !== "spacer" && (p.padTop || p.padBottom);
  return (
    <div {...marks(ctx.editing, block.id, parent)} className={ctx.row ? rowClass(block) : "min-w-0"} style={padded ? { paddingTop: p.padTop || 0, paddingBottom: p.padBottom || 0 } : undefined}>
      {body}
    </div>
  );
}

/** In a top bar the blocks sit in one line (wrapping on narrow screens). */
function rowClass(block) {
  const p = block.props || {};
  if (["email", "first_name", "phone", "birthday", "gender"].includes(block.type)) return p.fullWidth ? "flex-1 min-w-[200px]" : "flex-none max-w-full";
  if (block.type === "submit") return p.fullWidth ? "flex-1 min-w-[140px]" : "flex-none";
  if (["heading", "text", "consent", "smallprint"].includes(block.type)) return "min-w-0 flex-[0_1_auto]";
  return "flex-none";
}

// ── frame ───────────────────────────────────────────────────────────────────────────────────────

function CloseButton({ design, onClose, overImage, outside, stackedOverImage = false }) {
  if (!onClose) return null;
  const color = design.closeColor || (outside ? "#111111" : overImage ? "#ffffff" : design.textColor);
  const shaped = outside || design.closeStyle !== "plain";
  const bg = outside ? "#ffffff" : overImage ? "rgba(0,0,0,0.35)" : hexToRgba(design.textColor, 0.08);
  // Image-left popups stack on phones: the corner is then over the photo, so give the × a backing.
  const pos = outside ? "top-2 right-2 @xl:-top-4 @xl:-right-4 shadow-md" : `top-2.5 right-2.5${stackedOverImage && !design.closeColor ? " @max-xl:!bg-white/85 @max-xl:!text-neutral-900 @max-xl:!rounded-full" : ""}`;
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={`absolute z-30 w-9 h-9 flex items-center justify-center cursor-pointer transition-opacity hover:opacity-80 ${pos}`}
      style={{
        color,
        background: shaped ? bg : "transparent",
        borderRadius: design.closeStyle === "square" && !outside ? 4 : 999,
        filter: !shaped && overImage ? "drop-shadow(0 1px 2px rgba(0,0,0,.5))" : undefined,
      }}
    >
      <X className="w-5 h-5" aria-hidden="true" />
    </button>
  );
}

function FallbackThankYou({ form, merge, pending }) {
  const s = form.afterSignup?.success || {};
  if (pending) return null;
  const title = String(s.title || "").trim();
  return (
    <div className="flex flex-col gap-2.5">
      {title && <p className="m-0 text-lg font-bold uppercase tracking-tight">{merge.firstName ? `${title}, ${merge.firstName}` : title}</p>}
      {s.text && <p className="m-0 text-sm leading-relaxed whitespace-pre-line" style={{ opacity: 0.8 }}>{s.text}</p>}
      {!title && !s.text && <p className="m-0 text-sm font-semibold">Thank you for signing up.</p>}
      {merge.couponCode && (
        <span className="self-start inline-block px-4 py-2 font-bold tracking-[0.14em] text-sm border-2 border-dashed">{merge.couponCode}</span>
      )}
    </div>
  );
}

/**
 * form: the form (contentMode "blocks"). sub: useSignupSubmit's state. placement: popup | slidein |
 * topbar | footer | section. editing: { state: "form" | "success" } on the builder's canvas.
 */
export default function BlocksForm({ form, placement = "popup", sub, onClose, fit = false, editing = null }) {
  const content = useMemo(() => normalizeFormBlocks(form?.blocks), [form?.blocks]);
  const design = content.design;
  const [values, setValues] = useState({ email: "", first_name: "", phone: "", birthday: "", gender: "", consent: false, hp_field: "" });
  const [localError, setLocalError] = useState({ message: "", field: "" });

  const done = !editing && (sub.status === "success" || sub.status === "pending");
  const showSuccess = editing ? editing.state === "success" : done;
  const pending = !editing && sub.status === "pending";
  const merge = editing ? SAMPLE : { firstName: sub.result?.firstName || "", couponCode: sub.result?.couponCode || "" };
  const blocks = showSuccess ? content.success : content.form;
  const consent = content.form.find((b) => b.type === "consent");

  const setValue = (k, v) => {
    setValues((cur) => ({ ...cur, [k]: v }));
    if (localError.message) setLocalError({ message: "", field: "" });
    if (sub.status === "error") sub.reset();
  };

  const submit = (e) => {
    e.preventDefault();
    if (editing) return;
    const required = content.form.find((b) => ["first_name", "phone", "birthday", "gender"].includes(b.type) && b.props.required && !String(values[b.type] || "").trim());
    if (required) {
      setLocalError({ message: `Please fill in ${String(required.props.label || "this field").toLowerCase()}.`, field: required.type });
      return;
    }
    if (consent && consent.props.checkbox !== false && consent.props.required !== false && !values.consent) {
      setLocalError({ message: "Please tick the box to agree to receive our emails.", field: "consent" });
      return;
    }
    sub.submit({
      email: values.email,
      firstName: values.first_name,
      phone: values.phone,
      birthday: values.birthday,
      gender: values.gender,
      consent: Boolean(values.consent),
      hp_field: values.hp_field,
    });
  };

  const error = localError.message || (sub.status === "error" ? sub.error : "");
  const ctx = {
    editing: Boolean(editing),
    merge,
    values,
    setValue,
    sending: sub.status === "sending",
    error,
    errorField: localError.field || (sub.status === "error" ? "email" : ""),
    onClose: editing ? null : onClose,
    row: placement === "topbar",
  };

  const list = blocks.map((b) => <Block key={b.id} block={b} design={design} ctx={ctx} />);
  let inner;
  if (pending) {
    inner = (
      <div role="status" className="flex flex-col gap-2" style={{ textAlign: "center" }}>
        <p className="m-0 text-lg font-bold uppercase tracking-tight">Check your inbox</p>
        <p className="m-0 text-sm leading-relaxed" style={{ opacity: 0.8 }}>
          We sent you an email. Click the link in it to confirm your subscription{form.afterSignup?.hasReward ? " and get your code" : ""}.
        </p>
      </div>
    );
  } else if (showSuccess && !blocks.length) {
    inner = editing ? (
      <p className="m-0 text-sm" style={{ opacity: 0.7, textAlign: "center" }}>
        Add blocks for the thank-you view, or leave it empty to show the thank-you text from the After sign-up tab.
      </p>
    ) : (
      <FallbackThankYou form={form} merge={merge} pending={pending} />
    );
  } else if (showSuccess) {
    inner = (
      <div role={editing ? undefined : "status"} data-eb-content="" className={ctx.row ? "flex flex-wrap items-center justify-center" : "flex flex-col"} style={{ gap: design.gap }}>
        {list}
      </div>
    );
  } else {
    inner = (
      <form noValidate onSubmit={submit} data-eb-content="" className={ctx.row ? "flex flex-wrap items-center justify-center" : "flex flex-col"} style={{ gap: design.gap }} aria-label={form.name || "Sign up"}>
        {list}
        <input
          type="text"
          name="hp_field"
          className="hidden"
          value={values.hp_field}
          onChange={(e) => setValues((cur) => ({ ...cur, hp_field: e.target.value }))}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />
        {/* An error without a submit button in the form (should not happen) still shows. */}
        {error && !content.form.some((b) => b.type === "submit") && (
          <p role="alert" className="m-0 text-xs font-semibold" style={{ color: "#dc2626" }}>{error}</p>
        )}
      </form>
    );
  }

  const font = formFontStack(design.font);
  const base = { background: design.background, color: design.textColor, fontFamily: font === "inherit" ? undefined : font };

  // ── top bar: one line across the page ──
  if (placement === "topbar") {
    return (
      <div className="@container relative w-full" style={base}>
        <div className="mx-auto pr-12 pl-4" style={{ maxWidth: design.maxWidth, paddingTop: design.padding, paddingBottom: design.padding }}>
          {inner}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={editing ? undefined : onClose}
            aria-label="Close"
            tabIndex={editing ? -1 : undefined}
            className="absolute top-1/2 -translate-y-1/2 right-2 z-30 w-8 h-8 flex items-center justify-center cursor-pointer"
            style={{ color: design.closeColor || design.textColor }}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  // ── footer column / page section: no frame chrome beyond the colours ──
  if (placement === "footer" || placement === "section") {
    return (
      <div className="@container relative w-full" style={{ ...base, padding: design.padding, borderRadius: placement === "section" ? design.radius : 0, maxWidth: placement === "section" ? design.maxWidth : undefined, margin: placement === "section" ? "0 auto" : undefined }}>
        {inner}
      </div>
    );
  }

  // ── popup / slide-in ──
  const hasImage = IMAGE_LAYOUTS.includes(design.layout) && (design.image || editing);
  const layout = hasImage ? design.layout : "none";
  const side = layout === "image-left" || layout === "image-right";
  const top = layout === "image-top";
  const bg = layout === "background";
  const outside = design.closePosition === "outside";
  const overImage = !outside && (layout === "image-right" || top || bg);
  const maxWidth = side || hasImage ? design.maxWidth : Math.min(design.maxWidth, 640);
  const imageStyle = design.image
    ? { backgroundImage: `url("${String(design.image).replace(/["\\]/g, "")}")`, backgroundSize: "cover", backgroundPosition: design.imageFocus }
    : { background: "repeating-linear-gradient(45deg, rgba(127,127,127,.14), rgba(127,127,127,.14) 10px, rgba(127,127,127,.22) 10px, rgba(127,127,127,.22) 20px)" };
  const panelMax = fit ? "calc(100dvh - 2rem)" : undefined;
  const closer = editing ? (onClose ? () => {} : null) : onClose;

  return (
    <div className="@container relative w-full mx-auto" style={{ maxWidth }}>
      {outside && <CloseButton design={design} onClose={closer} outside />}
      <div
        className={`relative flex overflow-hidden ${side ? "flex-col @xl:flex-row" : "flex-col"} ${fit ? (side ? "overflow-y-auto @xl:overflow-y-hidden" : "overflow-y-auto") : ""}`}
        style={{ ...base, borderRadius: design.radius, maxHeight: panelMax, ...(bg ? imageStyle : {}) }}
      >
        {!outside && <CloseButton design={design} onClose={closer} overImage={overImage} stackedOverImage={layout === "image-left"} />}
        {bg && <div aria-hidden="true" className="absolute inset-0" style={{ background: hexToRgba(design.overlayColor, design.overlayOpacity / 100) }} />}
        {(side || top) && (
          <div
            role={design.image && design.imageAlt ? "img" : undefined}
            aria-label={design.image && design.imageAlt ? design.imageAlt : undefined}
            aria-hidden={design.image && design.imageAlt ? undefined : "true"}
            className={`relative shrink-0 w-full ${side ? `h-[180px] @sm:h-[220px] @xl:h-auto @xl:min-h-[360px] @xl:w-[var(--pf-ratio)] ${layout === "image-right" ? "@xl:order-last" : ""}` : "h-[180px] @sm:h-[220px]"}`}
            style={{ ...imageStyle, "--pf-ratio": `${design.imageRatio}%` }}
          >
            {editing && !design.image && (
              <span className="absolute inset-0 flex items-center justify-center gap-2 text-xs font-semibold" style={{ color: design.textColor, opacity: 0.7 }}>
                <ImageIcon className="w-4 h-4" aria-hidden="true" /> Choose the panel image in Design
              </span>
            )}
          </div>
        )}
        <div
          className={`@container relative z-10 flex-1 min-w-0 flex flex-col ${fit && side ? "@xl:overflow-y-auto" : ""}`}
          style={{ padding: design.padding, justifyContent: design.valign === "top" ? "flex-start" : "center", maxHeight: fit && side ? panelMax : undefined }}
        >
          {inner}
        </div>
      </div>
    </div>
  );
}
