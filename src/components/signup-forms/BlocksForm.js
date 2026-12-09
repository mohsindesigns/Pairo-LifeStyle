"use client";

// A drag & drop sign-up form (contentMode "blocks") as React, the same on the storefront, in the
// admin's live preview and on the builder's canvas. The frame (layout, panel image, sizes, colours,
// close button) comes from the content's design; the blocks are rendered one by one (no HTML
// injection except the text blocks' sanitised rich text). Submission goes through the same
// useSignupSubmit flow as the other modes (honeypot, thank-you, reward code, double opt-in).
//
// Layout follows the width of the box it sits in (container queries): two-panel popups stack
// image-on-top below 576 px, two columns stack below 448 px, and the padding shrinks to at most
// 24 px below 448 px. `fit` keeps a popup inside the viewport with its content scrolling (the close
// button stays in its corner). `editing` (the builder) marks every block with data-eb-id /
// data-eb-parent, shows sample merge values and makes the inputs inert.
//
// Fields are checked in the order they appear; the error is shown under the submit button, the
// field is marked (aria-invalid + described by the message) and focused, and after a sign-up the
// focus moves to the thank-you message.

import { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, ImageIcon, X } from "lucide-react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { useOptionalSiteData } from "@/context/SiteContext";
import {
  GENDER_CHOICES,
  IMAGE_LAYOUTS,
  REQUIRED_FIELD_MESSAGES,
  applyFormMerge,
  applyFormMergeHtml,
  formFontStack,
  normalizeFormBlocks,
  sanitizeBlockHtml,
} from "@/lib/signupForms/blocks";
import { birthdayError, emailError, formatBirthday, useSettledFocus } from "./useSignupSubmit";

const isExternal = (href) => /^(https?:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);

export function hexToRgba(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Whether a #rgb / #rrggbb colour is light (dark text reads better on it). */
export function isLightColor(hex) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return false;
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) > 0.179;
}

/** An error colour that reads on the form: dark red when the text is dark, light red when the text is light. */
export const errorColorFor = (textColor) => (isLightColor(textColor) ? "#fca5a5" : "#b91c1c");

/** Tallest a popup / slide-in may be: the screen minus the host's gap (--pf-gap) and the safe areas. */
export const FIT_MAX_HEIGHT = "calc(100dvh - 2 * var(--pf-gap, 1rem) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))";

// Focus ring in the form's own text colour, offset by its background (--pf-ring / --pf-ring-offset on the frame).
const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--pf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--pf-ring-offset)]";
// Placeholders readable against the input (Tailwind's default is half the text colour).
const PLACEHOLDER = "placeholder:[color:color-mix(in_srgb,currentColor_65%,transparent)]";
// The design's padding, at most 24 px when the form is narrower than 448 px (phones).
const PAD = "p-[var(--pf-pad)] @max-md:p-[min(var(--pf-pad),24px)]";

const justify = (align) => (align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center");
const SAMPLE = { firstName: "Sarah", couponCode: "SARAH10" };

/** Big headings shrink a little on narrow boxes (cqi = 1% of the nearest container's width). */
const headingSize = (size) => (size > 20 ? `min(${size}px, calc(${Math.round(size * 0.72)}px + 1.6cqi))` : `${size}px`);

function marks(editing, id, parent) {
  if (!editing) return {};
  return parent ? { "data-eb-id": id, "data-eb-parent": parent } : { "data-eb-id": id };
}

/** Copies text; falls back to a hidden textarea where the Clipboard API is missing or refused. */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // refused (permissions, frame, insecure page): try the old way below
  }
  const active = document.activeElement;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  } finally {
    if (active && active !== document.activeElement && typeof active.focus === "function") active.focus({ preventScroll: true });
  }
}

/** "Copy code": says "Copied" (also to screen readers); when the browser refuses, selects the code to copy by hand. */
export function CopyCodeButton({ code, codeRef, color, tabIndex }) {
  const [state, setState] = useState("idle"); // idle | done | failed
  return (
    <>
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={async () => {
          const ok = await copyText(code);
          if (!ok && codeRef?.current) {
            try {
              window.getSelection()?.selectAllChildren(codeRef.current);
            } catch {
              // selection not available
            }
          }
          setState(ok ? "done" : "failed");
          setTimeout(() => setState("idle"), 2500);
        }}
        className="inline-flex items-center gap-1 text-xs font-semibold underline cursor-pointer"
        style={color ? { color } : undefined}
      >
        {state === "done" ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        {state === "done" ? "Copied" : state === "failed" ? "Copy it from the box" : "Copy code"}
      </button>
      <span className="sr-only" role="status">
        {state === "done" ? "Code copied" : ""}
      </span>
    </>
  );
}

// ── blocks ──────────────────────────────────────────────────────────────────────────────────────

function Field({ block, design, ctx, value, onChange }) {
  const p = block.props;
  const id = useId();
  const radius = p.radius ?? design.inputRadius;
  const invalid = Boolean(ctx.error) && ctx.errorField === block.type;
  const style = {
    height: design.inputHeight,
    borderRadius: radius,
    border: `1px solid ${invalid ? ctx.errorColor : design.inputBorder}`,
    boxShadow: invalid ? `0 0 0 1px ${ctx.errorColor}` : undefined,
    background: design.inputBackground,
    color: design.inputText,
  };
  const width = p.fullWidth ? "100%" : `min(100%, ${p.width}px)`;
  const label = p.label || "Field";
  const describedBy = invalid ? ctx.errorId : undefined;
  const inert = ctx.editing ? { tabIndex: -1, readOnly: true, style: { ...style, pointerEvents: "none" } } : { style };
  const common = {
    id,
    placeholder: p.placeholder || undefined,
    "aria-required": block.type === "email" || p.required ? true : undefined,
    "aria-invalid": invalid ? true : undefined,
    "aria-describedby": describedBy,
    className: `w-full px-4 text-base @md:text-sm ${PLACEHOLDER} ${RING}`,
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
        aria-describedby={describedBy}
        required={Boolean(p.required)}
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
    control = <input {...common} type="email" name="email" autoComplete="email" inputMode="email" maxLength={254} />;
  } else if (block.type === "first_name") {
    control = <input {...common} type="text" name="firstName" autoComplete="given-name" maxLength={100} />;
  } else if (block.type === "phone") {
    control = <input {...common} type="tel" name="phone" autoComplete="tel" inputMode="tel" maxLength={50} />;
  } else {
    // Birthday: phone number pads have no "/", so the digits are formatted as DD/MM while typing.
    control = <input {...common} type="text" name="birthday" inputMode="numeric" autoComplete="off" maxLength={5} />;
  }
  return (
    <div data-pf-field={block.type} style={{ display: "flex", justifyContent: justify(p.align) }}>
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
  const codeRef = useRef(null);
  const code = ctx.merge.couponCode;
  if (!code) return null;
  const border = p.style === "plain" ? "none" : `2px ${p.style === "solid" ? "solid" : "dashed"} ${design.textColor}`;
  return (
    <div className="flex flex-col gap-1.5" style={{ alignItems: justify(p.align), textAlign: p.align }}>
      {p.label && <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ opacity: 0.75 }}>{p.label}</span>}
      <div className="flex items-center gap-2 flex-wrap" style={{ justifyContent: justify(p.align) }}>
        <span ref={codeRef} className="inline-block px-4 py-2 font-bold tracking-[0.14em] select-all" style={{ border, borderRadius: Math.min(design.inputRadius, 12), fontSize: p.size }}>
          {code}
        </span>
        {p.showCopy && <CopyCodeButton code={code} codeRef={codeRef} tabIndex={ctx.editing ? -1 : undefined} />}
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

function ErrorText({ ctx, align, className = "" }) {
  return (
    <p id={ctx.errorId} role="alert" className={`m-0 text-xs font-semibold ${className}`} style={{ color: ctx.errorColor, textAlign: align }}>
      {ctx.error}
    </p>
  );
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
      // A "No thanks" button only makes sense where the form can close (not in the footer or a page section).
      if (p.action === "close" && !ctx.onClose && !ctx.editing) return null;
      body = <Button p={p} design={design} ctx={ctx} />;
      break;
    case "email":
    case "first_name":
    case "phone":
    case "birthday":
    case "gender":
      body = <Field block={block} design={design} ctx={ctx} value={ctx.values[block.type]} onChange={(v) => ctx.setValue(block.type, v)} />;
      break;
    case "consent": {
      if (p.checkbox === false) {
        body = (
          <p className="m-0 leading-snug whitespace-pre-line" style={{ fontSize: p.size, color: p.color || undefined, opacity: p.color ? 1 : 0.8, textAlign: p.align }}>
            {p.text}
          </p>
        );
        break;
      }
      const invalid = Boolean(ctx.error) && ctx.errorField === "consent";
      body = (
        <label data-pf-field="consent" className="flex items-start gap-2 cursor-pointer leading-snug" style={{ fontSize: p.size, color: p.color || undefined, justifyContent: justify(p.align), textAlign: "left" }}>
          <input
            type="checkbox"
            name="consent"
            className="mt-0.5 w-4 h-4 shrink-0 cursor-pointer"
            style={{ accentColor: design.buttonColor, pointerEvents: ctx.editing ? "none" : undefined, outline: invalid ? `2px solid ${ctx.errorColor}` : undefined, outlineOffset: invalid ? 1 : undefined }}
            checked={Boolean(ctx.values.consent)}
            onChange={(e) => ctx.setValue("consent", e.target.checked)}
            aria-required={p.required !== false ? true : undefined}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? ctx.errorId : undefined}
            tabIndex={ctx.editing ? -1 : undefined}
          />
          <span style={{ opacity: p.color ? 1 : 0.85 }}>{p.text}</span>
        </label>
      );
      break;
    }
    case "submit": {
      const radius = p.radius ?? design.buttonRadius;
      body = (
        <div className="flex flex-col gap-1.5" style={{ alignItems: justify(p.align) }}>
          {/* aria-disabled, not disabled, while sending: a disabled button would drop the keyboard focus. */}
          <button
            type="submit"
            aria-disabled={ctx.sending ? true : undefined}
            tabIndex={ctx.editing ? -1 : undefined}
            className={`px-6 transition-opacity ${ctx.sending ? "opacity-60 cursor-progress" : "cursor-pointer hover:opacity-90"}`}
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
          {ctx.error && !ctx.row && <ErrorText ctx={ctx} align={p.align} className="self-stretch" />}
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

/**
 * The first problem in the order the fields appear: { message, field } or null. Required-field
 * wording is the subscribe API's own (REQUIRED_FIELD_MESSAGES), so the two never drift apart.
 */
function firstProblem(blocks, values) {
  for (const b of blocks) {
    const p = b.props || {};
    const v = String(values[b.type] ?? "").trim();
    if (b.type === "email") {
      const message = emailError(v);
      if (message) return { message, field: "email" };
    } else if (REQUIRED_FIELD_MESSAGES[b.type]) {
      if (p.required === true && !v) return { message: REQUIRED_FIELD_MESSAGES[b.type], field: b.type };
      if (b.type === "birthday" && birthdayError(v)) return { message: birthdayError(v), field: "birthday" };
    } else if (b.type === "consent" && p.checkbox !== false && p.required !== false && !values.consent) {
      return { message: "Please tick the box to agree to receive our emails.", field: "consent" };
    }
  }
  return null;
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

function FallbackThankYou({ form, merge }) {
  const codeRef = useRef(null);
  const s = form.afterSignup?.success || {};
  const title = String(s.title || "").trim();
  return (
    <div className="flex flex-col gap-2.5">
      {title && <p className="m-0 text-lg font-bold uppercase tracking-tight">{merge.firstName ? `${title}, ${merge.firstName}` : title}</p>}
      {s.text && <p className="m-0 text-sm leading-relaxed whitespace-pre-line" style={{ opacity: 0.8 }}>{s.text}</p>}
      {!title && !s.text && <p className="m-0 text-sm font-semibold">Thank you for signing up.</p>}
      {merge.couponCode && (
        <div className="flex items-center gap-2 flex-wrap">
          <span ref={codeRef} className="inline-block px-4 py-2 font-bold tracking-[0.14em] text-sm border-2 border-dashed select-all">{merge.couponCode}</span>
          <CopyCodeButton code={merge.couponCode} codeRef={codeRef} />
        </div>
      )}
    </div>
  );
}

const STRIPES = "repeating-linear-gradient(45deg, rgba(127,127,127,.14), rgba(127,127,127,.14) 10px, rgba(127,127,127,.22) 10px, rgba(127,127,127,.22) 20px)";

/**
 * form: the form (contentMode "blocks"). sub: useSignupSubmit's state. placement: popup | slidein |
 * topbar | footer | section. editing: { state: "form" | "success" } on the builder's canvas.
 */
export default function BlocksForm({ form, placement = "popup", sub, onClose, fit = false, editing = null }) {
  const content = useMemo(() => normalizeFormBlocks(form?.blocks), [form?.blocks]);
  const design = content.design;
  const uid = useId();
  const formRef = useRef(null);
  const messageRef = useRef(null);
  const [values, setValues] = useState({ email: "", first_name: "", phone: "", birthday: "", gender: "", consent: false, hp_field: "" });
  const [localError, setLocalError] = useState({ message: "", field: "" });
  const [localTick, setLocalTick] = useState(0);

  const done = !editing && (sub.status === "success" || sub.status === "pending");
  const showSuccess = editing ? editing.state === "success" : done;
  const pending = !editing && sub.status === "pending";
  const merge = editing ? SAMPLE : { firstName: sub.result?.firstName || "", couponCode: sub.result?.couponCode || "" };
  const blocks = showSuccess ? content.success : content.form;
  const hasSubmit = content.form.some((b) => b.type === "submit");
  const error = localError.message || (sub.status === "error" ? sub.error : "");
  const errorField = localError.field || (sub.status === "error" ? sub.errorField || "" : "");

  useSettledFocus(editing ? 0 : (sub.settled || 0) + localTick, { done, field: errorField, formRef, messageRef });

  const setValue = (k, v) => {
    setValues((cur) => ({ ...cur, [k]: k === "birthday" ? formatBirthday(v) : v }));
    if (localError.message) setLocalError({ message: "", field: "" });
    if (sub.status === "error") sub.reset?.();
  };

  const submit = (e) => {
    e.preventDefault();
    if (editing || sub.status === "sending") return;
    const problem = firstProblem(content.form, values);
    if (problem) {
      setLocalError(problem);
      setLocalTick((n) => n + 1);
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

  const ctx = {
    editing: Boolean(editing),
    merge,
    values,
    setValue,
    sending: sub.status === "sending",
    error,
    errorField,
    errorId: `${uid}-error`,
    errorColor: errorColorFor(design.textColor),
    onClose: editing ? null : onClose,
    row: placement === "topbar",
  };

  const list = blocks.map((b) => <Block key={b.id} block={b} design={design} ctx={ctx} />);
  const rowLayout = ctx.row ? "flex flex-wrap items-center justify-center" : "flex flex-col";
  const hasReward = Boolean(form.afterSignup?.hasReward) || Boolean(form.afterSignup?.reward?.mode && form.afterSignup.reward.mode !== "none");
  let inner;
  if (pending) {
    inner = (
      <div ref={messageRef} tabIndex={-1} role="status" className="flex flex-col gap-2 outline-none" style={{ textAlign: "center" }}>
        <p className="m-0 text-lg font-bold uppercase tracking-tight">Check your inbox</p>
        <p className="m-0 text-sm leading-relaxed" style={{ opacity: 0.8 }}>
          We sent you an email. Click the link in it to confirm your subscription{hasReward ? " and get your code" : ""}.
        </p>
      </div>
    );
  } else if (showSuccess && !blocks.length) {
    inner = editing ? (
      <p className="m-0 text-sm" style={{ opacity: 0.7, textAlign: "center" }}>
        Add blocks for the thank-you view, or leave it empty to show the thank-you text from the After sign-up tab.
      </p>
    ) : (
      <div ref={messageRef} tabIndex={-1} role="status" className="outline-none">
        <FallbackThankYou form={form} merge={merge} />
      </div>
    );
  } else if (showSuccess) {
    inner = (
      <div ref={editing ? undefined : messageRef} tabIndex={editing ? undefined : -1} role={editing ? undefined : "status"} data-eb-content="" className={`${rowLayout} outline-none`} style={{ gap: design.gap }}>
        {list}
      </div>
    );
  } else {
    inner = (
      // Named for shoppers, not with the form's internal admin name.
      <form ref={formRef} noValidate onSubmit={submit} data-eb-content="" className={rowLayout} style={{ gap: design.gap }} aria-label="Newsletter sign-up">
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
        {/* In a top bar the message gets its own line; a form without a submit button (should not happen) still shows it. */}
        {error && (ctx.row || !hasSubmit) && <ErrorText ctx={ctx} align="center" className={ctx.row ? "basis-full" : ""} />}
      </form>
    );
  }

  const font = formFontStack(design.font);
  const base = { backgroundColor: design.background, color: design.textColor, fontFamily: font === "inherit" ? undefined : font };
  const vars = { "--pf-ring": design.textColor, "--pf-ring-offset": design.background, "--pf-pad": `${design.padding}px` };

  // ── top bar: one line across the page ──
  if (placement === "topbar") {
    return (
      <div className="@container relative w-full" style={{ ...base, ...vars }}>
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
    const section = placement === "section";
    return (
      <div className="@container w-full" style={section ? { maxWidth: design.maxWidth, margin: "0 auto" } : undefined}>
        <div className={`relative w-full ${PAD}`} style={{ ...base, ...vars, borderRadius: section ? design.radius : 0 }}>
          {inner}
        </div>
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
  const imageUrl = design.image ? `url("${String(design.image).replace(/["\\]/g, "")}")` : "";
  const imageStyle = imageUrl ? { backgroundImage: imageUrl, backgroundSize: "cover", backgroundPosition: design.imageFocus } : { backgroundImage: STRIPES };
  // Background layout: the tint is a layer of the panel's own background, so it stays behind the text while the panel scrolls.
  const tint = hexToRgba(design.overlayColor, design.overlayOpacity / 100);
  const panelBackground = bg ? { ...imageStyle, backgroundImage: `linear-gradient(${tint}, ${tint}), ${imageUrl || STRIPES}` } : {};
  const scroll = fit ? `overscroll-contain ${side ? "overflow-y-auto @xl:overflow-y-hidden" : "overflow-y-auto"}` : "";
  const closer = editing ? (onClose ? () => {} : null) : onClose;

  return (
    <div className="@container relative w-full mx-auto" style={{ maxWidth, ...vars, "--pf-max": FIT_MAX_HEIGHT }}>
      {outside && <CloseButton design={design} onClose={closer} outside />}
      {/* The close button sits on this non-scrolling frame, so it stays in its corner while the content scrolls. */}
      <div className="relative" style={{ borderRadius: design.radius, boxShadow: "0 25px 60px -15px rgba(0,0,0,0.35)" }}>
        {!outside && <CloseButton design={design} onClose={closer} overImage={overImage} stackedOverImage={layout === "image-left"} />}
        <div
          className={`relative flex overflow-hidden ${side ? "flex-col @xl:flex-row" : "flex-col"} ${scroll}`}
          style={{ ...base, borderRadius: design.radius, maxHeight: fit ? FIT_MAX_HEIGHT : undefined, ...panelBackground }}
        >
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
            className={`@container relative flex-1 min-w-0 flex flex-col ${PAD} ${fit && side ? "@xl:max-h-[var(--pf-max)] @xl:overflow-y-auto @xl:overscroll-contain" : ""}`}
            style={{ justifyContent: design.valign === "top" ? "flex-start" : "center" }}
          >
            {inner}
          </div>
        </div>
      </div>
    </div>
  );
}
