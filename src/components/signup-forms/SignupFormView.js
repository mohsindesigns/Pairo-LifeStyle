"use client";

// One sign-up form's content, the same on the storefront and in the admin preview:
// - drag & drop forms (blocks, rendered by BlocksForm),
// - visual builder forms (image, badge, title, text, fields, button, consent, small print),
// - HTML code forms (the admin's sanitised HTML with the {{ tags }} as real inputs),
// - announcements (image + button link, no email field; kept from the old storefront popup),
// in their form / thank-you / error states. Layout follows the width of the box it sits in
// (container queries), so the admin's desktop / mobile preview shows the real thing.
// `fit` (popups and slide-ins) keeps the form inside the screen, scrolling inside, with the close
// button staying in its corner. After a sign-up the focus moves to the thank-you message; after an
// error, to the field it is about.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { renderFormHtml } from "@/lib/signupForms/html";
import { DEFAULT_STYLE, GENDER_OPTIONS } from "@/lib/signupForms/defaults";
import { applyFormMerge } from "@/lib/signupForms/blocks";
import { birthdayError, emailError, formatBirthday, useSettledFocus, useSignupSubmit } from "./useSignupSubmit";
import BlocksForm, { CopyCodeButton, FIT_MAX_HEIGHT, errorColorFor, hexToRgba } from "./BlocksForm";

const isExternal = (href) => /^(https?:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);

// Same focus ring and placeholder colour as the drag & drop fields (--pf-ring / --pf-ring-offset on the frame).
const RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--pf-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--pf-ring-offset)]";
const PLACEHOLDER = "placeholder:[color:color-mix(in_srgb,currentColor_65%,transparent)]";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " " };
const decodeEntities = (s) => String(s).replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (m, e) => ENTITIES[e]);
const cleanTitle = (s) =>
  String(s || "")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;!-]+|[\s,:;-]+$/g, "")
    .trim()
    .slice(0, 120);

/** The form's visible title (its biggest heading), to name the popup, slide-in or top bar for screen readers. */
export function formTitle(form) {
  if (!form) return "Newsletter sign-up";
  const announcement = form.kind === "announcement";
  let title = "";
  if (form.contentMode === "blocks" && !announcement) {
    const list = Array.isArray(form.blocks?.form) ? form.blocks.form : [];
    const all = list.flatMap((b) => (b?.type === "columns" ? [...(b.props?.left || []), ...(b.props?.right || [])] : [b]));
    let best = -1;
    for (const b of all) {
      if (b?.type !== "heading") continue;
      const text = cleanTitle(applyFormMerge(b.props?.text, {}));
      const size = Number(b.props?.size) || 0;
      if (text && size > best) {
        best = size;
        title = text;
      }
    }
  } else if (form.contentMode === "html" && !announcement) {
    const m = String(form.html || "")
      .replace(/<template[\s\S]*?<\/template>/gi, "")
      .match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
    if (m) title = cleanTitle(decodeEntities(m[1].replace(/<[^>]*>/g, " ")));
  } else {
    title = cleanTitle(form.visual?.title);
  }
  return title || (announcement ? "Announcement" : "Newsletter sign-up");
}

/**
 * overImage: "always" (image on top: the corner is over the photo) or "stacked" (image left: over the
 * photo only while the layout is stacked on narrow screens), so the × gets a light backing there.
 */
function CloseButton({ onClose, color, overImage = "" }) {
  if (!onClose) return null;
  const photo = overImage === "always";
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={`absolute top-2.5 right-2.5 z-30 w-8 h-8 flex items-center justify-center rounded-full cursor-pointer transition-colors ${overImage === "stacked" ? "@max-xl:!bg-white/85 @max-xl:!text-neutral-900" : ""}`}
      style={photo ? { background: "rgba(255,255,255,0.85)", color: "#171717" } : { background: hexToRgba(color, 0.08), color }}
    >
      <X className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}

function CodeBox({ code, style }) {
  const codeRef = useRef(null);
  if (!code) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span ref={codeRef} className="inline-block px-4 py-2 font-bold tracking-[0.14em] text-sm border-2 border-dashed select-all" style={{ borderColor: style.textColor, borderRadius: style.corners === "square" ? 0 : 10 }}>
        {code}
      </span>
      <CopyCodeButton code={code} codeRef={codeRef} color={style.textColor} />
    </div>
  );
}

function SuccessBlock({ form, result, style, pending, messageRef }) {
  const s = form.afterSignup?.success || {};
  if (pending) {
    return (
      <div ref={messageRef} tabIndex={-1} role="status" className="flex flex-col gap-2 outline-none">
        <p className="m-0 text-lg font-bold uppercase tracking-tight">Check your inbox</p>
        <p className="m-0 text-sm leading-relaxed" style={{ opacity: 0.8 }}>
          We sent you an email. Click the link in it to confirm your subscription{form.afterSignup?.hasReward || (form.afterSignup?.reward?.mode && form.afterSignup.reward.mode !== "none") ? " and get your code" : ""}.
        </p>
      </div>
    );
  }
  const name = String(result?.firstName || "").trim();
  const title = String(s.title || "").trim();
  return (
    <div ref={messageRef} tabIndex={-1} role="status" className="flex flex-col gap-2.5 outline-none">
      {title && <p className="m-0 text-lg font-bold uppercase tracking-tight">{name ? `${title}, ${name}` : title}</p>}
      {s.text && <p className="m-0 text-sm leading-relaxed whitespace-pre-line" style={{ opacity: 0.8 }}>{s.text}</p>}
      {!title && !s.text && <p className="m-0 text-sm font-semibold">Thank you for signing up.</p>}
      <CodeBox code={result?.couponCode} style={style} />
      {s.mode === "redirect" && s.redirectUrl && <p className="m-0 text-xs" style={{ opacity: 0.7 }}>Taking you there…</p>}
    </div>
  );
}

// ── visual builder ──────────────────────────────────────────────────────────────────────────────

function VisualFields({ form, style, sub, compact }) {
  const v = form.visual || {};
  const f = v.fields || {};
  const uid = useId();
  const errorId = `${uid}-error`;
  const formRef = useRef(null);
  const [values, setValues] = useState({ email: "", firstName: "", phone: "", birthday: "", gender: "", hp_field: "" });
  const [local, setLocal] = useState({ message: "", field: "" });
  const [localTick, setLocalTick] = useState(0);
  const error = local.message || (sub.status === "error" ? sub.error : "");
  const errorField = local.field || (sub.status === "error" ? sub.errorField || "" : "");
  useSettledFocus((sub.settled || 0) + localTick, { done: false, field: errorField, formRef });

  const set = (k) => (e) => {
    const value = k === "birthday" ? formatBirthday(e.target.value) : e.target.value;
    setValues((cur) => ({ ...cur, [k]: value }));
    if (local.message) setLocal({ message: "", field: "" });
    if (sub.status === "error") sub.reset();
  };
  const radius = style.corners === "square" ? 0 : 12;
  const errorColor = errorColorFor(style.textColor);
  const inputClass = `w-full h-11 px-4 text-base @md:text-sm border ${PLACEHOLDER} ${RING}`;
  const field = (k) => {
    const invalid = Boolean(error) && errorField === k;
    return {
      "data-pf-field": k,
      "aria-invalid": invalid ? true : undefined,
      "aria-describedby": invalid ? errorId : undefined,
      style: {
        borderRadius: radius,
        borderColor: invalid ? errorColor : hexToRgba(style.textColor, 0.45),
        boxShadow: invalid ? `0 0 0 1px ${errorColor}` : undefined,
        background: "rgba(255,255,255,0.95)",
        color: "#171717",
      },
    };
  };
  const sending = sub.status === "sending";
  return (
    <div className="flex flex-col gap-1.5 w-full">
      <form
        ref={formRef}
        noValidate
        aria-label="Newsletter sign-up"
        onSubmit={(e) => {
          e.preventDefault();
          if (sending) return;
          const emailMsg = emailError(values.email);
          const birthdayMsg = f.birthday ? birthdayError(values.birthday) : "";
          if (emailMsg || birthdayMsg) {
            setLocal(emailMsg ? { message: emailMsg, field: "email" } : { message: birthdayMsg, field: "birthday" });
            setLocalTick((n) => n + 1);
            return;
          }
          sub.submit(values);
        }}
        className={compact ? "flex flex-col @md:flex-row gap-2 w-full" : "flex flex-col gap-2 w-full"}
      >
        {f.firstName && (
          <input {...field("firstName")} className={inputClass} type="text" name="firstName" autoComplete="given-name" placeholder="First name" aria-label="First name" maxLength={100} value={values.firstName} onChange={set("firstName")} />
        )}
        <input
          {...field("email")}
          className={inputClass}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder={v.emailPlaceholder || "Your email address"}
          aria-label="Email address"
          aria-required="true"
          maxLength={254}
          value={values.email}
          onChange={set("email")}
        />
        {f.phone && <input {...field("phone")} className={inputClass} type="tel" name="phone" autoComplete="tel" inputMode="tel" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp number" maxLength={50} value={values.phone} onChange={set("phone")} />}
        {(f.birthday || f.gender) && (
          <div className="flex gap-2">
            {f.birthday && (
              // Phone number pads have no "/": the digits are formatted as DD/MM while typing.
              <input {...field("birthday")} className={`${inputClass} flex-1`} type="text" name="birthday" inputMode="numeric" autoComplete="off" placeholder="Birthday (DD/MM)" aria-label="Birthday, day and month" maxLength={5} value={values.birthday} onChange={set("birthday")} />
            )}
            {f.gender && (
              <ThemedSelect aria-label="Gender" value={values.gender} onChange={set("gender")} className="flex-1 h-11 px-4 text-base @md:text-sm text-left border" style={field("gender").style}>
                <option value="">Gender (optional)</option>
                {GENDER_OPTIONS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </ThemedSelect>
            )}
          </div>
        )}
        <input type="text" className="hidden" value={values.hp_field} onChange={set("hp_field")} tabIndex={-1} autoComplete="off" aria-hidden="true" />
        {/* aria-disabled, not disabled, while sending: a disabled button would drop the keyboard focus. */}
        <button
          type="submit"
          aria-disabled={sending ? true : undefined}
          className={`h-11 px-5 text-xs font-bold uppercase tracking-[0.18em] transition-opacity ${sending ? "opacity-60 cursor-progress" : "cursor-pointer hover:opacity-90"} ${compact ? "shrink-0" : "w-full"}`}
          style={{ background: style.buttonColor, color: style.buttonTextColor, borderRadius: radius }}
        >
          {sending ? "Sending…" : v.buttonLabel || "Subscribe"}
        </button>
      </form>
      {error && (
        <p id={errorId} role="alert" className="m-0 text-xs font-semibold" style={{ color: errorColor }}>
          {error}
        </p>
      )}
    </div>
  );
}

function VisualBody({ form, placement, sub, style, onClose, announcement, fit }) {
  const v = form.visual || {};
  const a = form.announcement || {};
  const pos = v.image ? v.imagePosition || "left" : "none";
  const compact = placement === "topbar";
  const done = sub.status === "success" || sub.status === "pending";
  const messageRef = useRef(null);
  useSettledFocus(done ? sub.settled || 0 : 0, { done, messageRef });
  const muted = { opacity: 0.78 };
  const radius = style.corners === "square" ? 0 : 16;
  const btnRadius = style.corners === "square" ? 0 : 12;
  const vars = { "--pf-ring": style.textColor, "--pf-ring-offset": style.background };

  const text = (
    <div className={compact ? "flex flex-col gap-0.5 min-w-0" : "flex flex-col gap-2"}>
      {v.badge && !compact && (
        <span className="self-start inline-block px-3 py-1 text-[10px] font-bold tracking-[0.2em] uppercase max-w-full truncate" style={{ background: style.textColor, color: style.background, borderRadius: style.corners === "square" ? 0 : 999 }}>
          {v.badge}
        </span>
      )}
      {v.title && (
        <h2 className={`m-0 font-bold uppercase tracking-tight leading-tight break-words ${compact ? "text-sm" : placement === "footer" ? "text-[13px] tracking-[0.2em]" : "text-xl @md:text-2xl"}`}>
          {v.title}
        </h2>
      )}
      {v.text && <p className={`m-0 leading-relaxed whitespace-pre-line break-words ${compact ? "text-xs" : "text-sm"}`} style={muted}>{v.text}</p>}
    </div>
  );

  let action;
  if (announcement) {
    const href = a.buttonLink;
    const label = a.buttonLabel;
    const cls = "w-full h-11 px-4 text-xs font-bold uppercase tracking-[0.18em] flex items-center justify-center gap-2 transition-opacity hover:opacity-90";
    const st = { background: style.buttonColor, color: style.buttonTextColor, borderRadius: btnRadius };
    const newTab = a.openInNewTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
    action = (
      <div className="flex flex-col gap-2">
        {href && label ? (
          isExternal(href) ? (
            <a href={href} {...newTab} onClick={onClose} className={cls} style={st}>
              <span className="truncate">{label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <Link href={href} {...newTab} onClick={onClose} className={cls} style={st}>
              <span className="truncate">{label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </Link>
          )
        ) : null}
        {onClose && href && label && (
          <button type="button" onClick={onClose} className="w-full text-center text-xs py-0.5 cursor-pointer" style={muted}>
            Maybe later
          </button>
        )}
      </div>
    );
  } else if (done) {
    action = <SuccessBlock form={form} result={sub.result} style={style} pending={sub.status === "pending"} messageRef={messageRef} />;
  } else {
    action = (
      <div className="flex flex-col gap-2">
        <VisualFields form={form} style={style} sub={sub} compact={compact} />
        {v.consentText && <p className="m-0 text-[11px] leading-snug" style={muted}>{v.consentText}</p>}
        {v.smallPrint && <p className="m-0 text-[11px] leading-snug" style={{ opacity: 0.6 }}>{v.smallPrint}</p>}
      </div>
    );
  }

  if (compact) {
    return (
      <div className="@container relative w-full" style={{ background: style.background, color: style.textColor, ...vars }}>
        <div className="flex flex-col @2xl:flex-row @2xl:items-center gap-2 @2xl:gap-4 px-4 py-2.5 pr-12 max-w-6xl mx-auto">
          {(!done || announcement) && text}
          <div className="flex-1 min-w-0">{action}</div>
        </div>
        <CloseButton onClose={onClose} color={style.textColor} />
      </div>
    );
  }

  const bg = pos === "background";
  const side = pos === "left";
  const top = pos === "top";
  return (
    <div
      className="@container relative overflow-hidden w-full flex flex-col"
      style={{
        backgroundColor: style.background,
        color: style.textColor,
        borderRadius: placement === "footer" ? 0 : radius,
        maxHeight: fit ? FIT_MAX_HEIGHT : undefined,
        ...vars,
        ...(bg ? { backgroundImage: `linear-gradient(${hexToRgba(style.background, 0.55)}, ${hexToRgba(style.background, 0.7)}), url("${String(v.image).replace(/"/g, "")}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}),
      }}
    >
      {/* Outside the scrolling part, so it stays in the corner. */}
      <CloseButton onClose={onClose} color={style.textColor} overImage={top ? "always" : side ? "stacked" : ""} />
      <div className={`min-h-0 flex-1 flex ${side ? "flex-col @xl:flex-row" : "flex-col"} ${fit ? "overflow-y-auto overscroll-contain" : ""}`}>
        {(side || top) && (
          <div className={`relative shrink-0 overflow-hidden ${side ? "w-full h-[180px] @xl:h-auto @xl:w-[44%] @xl:min-h-[340px]" : "w-full h-[180px]"}`} style={{ background: "#f0f0f0" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={v.image} alt="" className="absolute inset-0 w-full h-full object-cover" />
          </div>
        )}
        <div className={`flex-1 min-w-0 flex flex-col justify-center gap-4 ${placement === "footer" ? "p-0" : "p-6 @md:p-8"}`}>
          {(!done || announcement) && text}
          {action}
        </div>
      </div>
    </div>
  );
}

// ── HTML code ───────────────────────────────────────────────────────────────────────────────────

// Defaults for the markup the {{ tags }} produce, kept weaker than the admin's own CSS (:where), except
// the 16 px input text on touch screens (smaller text makes iPhones zoom the page on focus).
const HTML_BASE_CSS =
  "<style>" +
  ":where(.pf-html) [data-pf-close]{position:absolute;top:10px;right:10px;z-index:5;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:999px;background:rgba(127,127,127,.18);color:inherit;font:inherit;font-size:22px;line-height:1;cursor:pointer}" +
  ':where(.pf-html) [data-pf-submit][aria-disabled="true"]{opacity:.6;cursor:progress}' +
  ":where(.pf-html) ::placeholder{color:color-mix(in srgb,currentColor 65%,transparent)}" +
  "@media (pointer:coarse){.pf-html input,.pf-html select,.pf-html textarea{font-size:max(16px,1em)!important}}" +
  "</style>";

function HtmlBody({ form, sub, onClose, closable }) {
  const ref = useRef(null);
  const fallbackRef = useRef(null);
  const uid = useId();
  const errorId = `${uid}-error`;
  const v = form.visual || {};
  const { status, error, errorField, submit, settled } = sub;
  const sending = status === "sending";
  const done = status === "success" || status === "pending";
  const rendered = useMemo(
    () =>
      renderFormHtml(form.html || "", {
        buttonLabel: v.buttonLabel,
        emailPlaceholder: v.emailPlaceholder,
        consentText: v.consentText,
        closable,
        firstName: sub.result?.firstName,
        couponCode: sub.result?.couponCode,
      }),
    [form.html, v.buttonLabel, v.emailPlaceholder, v.consentText, closable, sub.result]
  );
  const showSuccessHtml = Boolean(done && status === "success" && rendered.success);
  const html = showSuccessHtml ? rendered.success : done ? "" : rendered.form;

  // Wire the app's handlers onto the inputs the tags produced.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const formEl = root.querySelector("form[data-pf-form]");
    const onSubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(formEl);
      submit({
        email: fd.get("email") || "",
        firstName: fd.get("firstName") || "",
        phone: fd.get("phone") || "",
        hp_field: fd.get("hp_field") || "",
      });
    };
    formEl?.addEventListener("submit", onSubmit);
    const closers = [...root.querySelectorAll("[data-pf-close]")];
    const onCloseClick = () => onClose?.();
    closers.forEach((b) => b.addEventListener("click", onCloseClick));
    return () => {
      formEl?.removeEventListener("submit", onSubmit);
      closers.forEach((b) => b.removeEventListener("click", onCloseClick));
    };
  }, [html, submit, onClose]);

  // Show the state on that markup: busy button (aria-disabled keeps the focus), error linked to the email box.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll("[data-pf-submit]").forEach((b) => {
      if (!b.dataset.pfLabel) b.dataset.pfLabel = b.textContent;
      b.textContent = sending ? "Sending…" : b.dataset.pfLabel;
      if (sending) b.setAttribute("aria-disabled", "true");
      else b.removeAttribute("aria-disabled");
    });
    const err = root.querySelector("[data-pf-error]");
    if (err) {
      err.id = errorId;
      err.hidden = status !== "error";
      err.textContent = status === "error" ? error : "";
      err.style.color = "#dc2626";
      err.style.fontSize = "12px";
      err.style.margin = "4px 0 0";
    }
    const email = root.querySelector('input[name="email"]');
    if (email) {
      email.setAttribute("data-pf-field", "email");
      email.setAttribute("aria-required", "true");
      if (status === "error" && err) email.setAttribute("aria-describedby", errorId);
      else email.removeAttribute("aria-describedby");
      if (status === "error" && errorField === "email") email.setAttribute("aria-invalid", "true");
      else email.removeAttribute("aria-invalid");
    }
  }, [html, sending, status, error, errorField, errorId]);

  useSettledFocus(settled || 0, { done, field: errorField === "email" ? "email" : "", formRef: ref, messageRef: showSuccessHtml ? ref : fallbackRef });

  if (done && !showSuccessHtml) {
    const style = { ...DEFAULT_STYLE, ...(v.style || {}) };
    return (
      <div className="relative p-6 rounded-2xl" style={{ background: style.background, color: style.textColor }}>
        <CloseButton onClose={closable ? onClose : null} color={style.textColor} />
        <SuccessBlock form={form} result={sub.result} style={style} pending={status === "pending"} messageRef={fallbackRef} />
      </div>
    );
  }
  // A size container (like the other modes), so a design can stack with @container queries in the narrow admin preview too.
  return <div ref={ref} tabIndex={-1} className="pf-html @container relative w-full outline-none" dangerouslySetInnerHTML={{ __html: HTML_BASE_CSS + html }} />;
}

/**
 * placement: popup | slidein | topbar | footer | section.
 * previewState ("form" | "success" | "error"): forces a state in the admin preview.
 * fit: popups and slide-ins, keep the form inside the screen (scrolling inside).
 */
export default function SignupFormView({ form, placement = "popup", preview = false, previewState, onClose, onSubmitted, fit = false }) {
  const sub = useSignupSubmit(form, { preview, onSuccess: onSubmitted });
  const { setStatus, setError, setErrorField } = sub;
  const style = { ...DEFAULT_STYLE, ...(form?.visual?.style || {}) };
  const announcement = form?.kind === "announcement";
  const closable = Boolean(onClose);

  // Admin preview: show the requested state.
  useEffect(() => {
    if (!preview || !previewState) return;
    if (previewState === "success") setStatus(form?.afterSignup?.doubleOptIn ? "pending" : "success");
    else if (previewState === "error") {
      setStatus("error");
      setError("Please enter a valid email address.");
      setErrorField("email");
    } else {
      setStatus("idle");
      setError("");
      setErrorField("");
    }
  }, [preview, previewState, form?.afterSignup?.doubleOptIn, setStatus, setError, setErrorField]);

  if (!form) return null;
  const sample = preview && previewState === "success" && !sub.result.couponCode
    ? { ...sub, result: { couponCode: form.afterSignup?.hasReward || (form.afterSignup?.reward?.mode && form.afterSignup.reward.mode !== "none") ? "SARAH10" : "", firstName: "Sarah" } }
    : sub;

  if (form.contentMode === "blocks" && !announcement) {
    return <BlocksForm form={form} placement={placement} sub={sample} onClose={onClose} fit={fit} />;
  }
  if (form.contentMode === "html" && !announcement) {
    return <HtmlBody form={form} sub={sample} onClose={onClose} closable={closable} />;
  }
  return <VisualBody form={form} placement={placement} sub={sample} style={style} onClose={onClose} announcement={announcement} fit={fit} />;
}
