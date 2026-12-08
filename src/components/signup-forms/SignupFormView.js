"use client";

// One sign-up form's content, the same on the storefront and in the admin preview:
// - drag & drop forms (blocks, rendered by BlocksForm),
// - visual builder forms (image, badge, title, text, fields, button, consent, small print),
// - HTML code forms (the admin's sanitised HTML with the {{ tags }} as real inputs),
// - announcements (image + button link, no email field; kept from the old storefront popup),
// in their form / thank-you / error states. Layout follows the width of the box it sits in
// (container queries), so the admin's desktop / mobile preview shows the real thing.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { renderFormHtml } from "@/lib/signupForms/html";
import { DEFAULT_STYLE, GENDER_OPTIONS } from "@/lib/signupForms/defaults";
import { useSignupSubmit } from "./useSignupSubmit";
import BlocksForm from "./BlocksForm";

const isExternal = (href) => /^(https?:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);

function hexToRgba(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function CloseButton({ onClose, color }) {
  if (!onClose) return null;
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="absolute top-2.5 right-2.5 z-30 w-8 h-8 flex items-center justify-center rounded-full cursor-pointer transition-colors"
      style={{ background: hexToRgba(color, 0.08), color }}
    >
      <X className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}

function CodeBox({ code, style }) {
  const [copied, setCopied] = useState(false);
  if (!code) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="inline-block px-4 py-2 font-bold tracking-[0.14em] text-sm border-2 border-dashed" style={{ borderColor: style.textColor, borderRadius: style.corners === "square" ? 0 : 10 }}>
        {code}
      </span>
      <button
        type="button"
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
        style={{ color: style.textColor }}
      >
        {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        {copied ? "Copied" : "Copy code"}
      </button>
    </div>
  );
}

function SuccessBlock({ form, result, style, pending }) {
  const s = form.afterSignup?.success || {};
  if (pending) {
    return (
      <div role="status" className="flex flex-col gap-2">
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
    <div role="status" className="flex flex-col gap-2.5">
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
  const [values, setValues] = useState({ email: "", firstName: "", phone: "", birthday: "", gender: "", hp_field: "" });
  const set = (k) => (e) => {
    setValues((cur) => ({ ...cur, [k]: e.target.value }));
    if (sub.status === "error") sub.reset();
  };
  const radius = style.corners === "square" ? 0 : 12;
  const input = {
    className: "w-full h-11 px-4 text-sm outline-none border focus:border-current",
    style: { borderRadius: radius, borderColor: hexToRgba(style.textColor, 0.22), background: "rgba(255,255,255,0.95)", color: "#171717" },
  };
  const sending = sub.status === "sending";
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        sub.submit(values);
      }}
      className={compact ? "flex flex-col @md:flex-row gap-2 w-full" : "flex flex-col gap-2 w-full"}
    >
      {f.firstName && (
        <input {...input} type="text" autoComplete="given-name" placeholder="First name" aria-label="First name" maxLength={100} value={values.firstName} onChange={set("firstName")} />
      )}
      <input
        {...input}
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder={v.emailPlaceholder || "Your email address"}
        aria-label="Email address"
        aria-invalid={sub.status === "error" ? true : undefined}
        value={values.email}
        onChange={set("email")}
        required
      />
      {f.phone && <input {...input} type="tel" autoComplete="tel" inputMode="tel" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp number" maxLength={50} value={values.phone} onChange={set("phone")} />}
      {(f.birthday || f.gender) && (
        <div className="flex gap-2">
          {f.birthday && (
            <input {...input} className={`${input.className} flex-1`} type="text" inputMode="numeric" placeholder="Birthday (DD/MM)" aria-label="Birthday, day and month" maxLength={5} value={values.birthday} onChange={set("birthday")} />
          )}
          {f.gender && (
            <ThemedSelect
              aria-label="Gender"
              value={values.gender}
              onChange={set("gender")}
              className="flex-1 h-11 px-4 text-sm text-left border"
              style={input.style}
            >
              <option value="">Gender (optional)</option>
              {GENDER_OPTIONS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </ThemedSelect>
          )}
        </div>
      )}
      <input type="text" className="hidden" value={values.hp_field} onChange={set("hp_field")} tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <button
        type="submit"
        disabled={sending}
        className={`h-11 px-5 text-xs font-bold uppercase tracking-[0.18em] cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-60 ${compact ? "shrink-0" : "w-full"}`}
        style={{ background: style.buttonColor, color: style.buttonTextColor, borderRadius: radius }}
      >
        {sending ? "Sending…" : v.buttonLabel || "Subscribe"}
      </button>
      {sub.status === "error" && (
        <p role="alert" className="m-0 text-xs font-semibold" style={{ color: "#dc2626" }}>{sub.error}</p>
      )}
    </form>
  );
}

function VisualBody({ form, placement, sub, style, onClose, announcement }) {
  const v = form.visual || {};
  const a = form.announcement || {};
  const pos = v.image ? v.imagePosition || "left" : "none";
  const compact = placement === "topbar";
  const done = sub.status === "success" || sub.status === "pending";
  const muted = { opacity: 0.78 };
  const radius = style.corners === "square" ? 0 : 16;
  const btnRadius = style.corners === "square" ? 0 : 12;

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
    action = <SuccessBlock form={form} result={sub.result} style={style} pending={sub.status === "pending"} />;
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
      <div className="@container relative w-full" style={{ background: style.background, color: style.textColor }}>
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
      className={`@container relative overflow-hidden w-full flex ${side ? "flex-col @xl:flex-row" : "flex-col"}`}
      style={{
        background: style.background,
        color: style.textColor,
        borderRadius: placement === "footer" ? 0 : radius,
        ...(bg ? { backgroundImage: `linear-gradient(${hexToRgba(style.background, 0.55)}, ${hexToRgba(style.background, 0.7)}), url("${String(v.image).replace(/"/g, "")}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}),
      }}
    >
      <CloseButton onClose={onClose} color={side || top ? "#171717" : style.textColor} />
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
  );
}

// ── HTML code ───────────────────────────────────────────────────────────────────────────────────

function HtmlBody({ form, sub, onClose, closable }) {
  const ref = useRef(null);
  const v = form.visual || {};
  const done = sub.status === "success" || sub.status === "pending";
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
  const showSuccessHtml = done && sub.status === "success" && rendered.success;
  const html = showSuccessHtml ? rendered.success : done ? "" : rendered.form;

  // Wire the app's handlers onto the inputs the tags produced.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const formEl = root.querySelector("form[data-pf-form]");
    const onSubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(formEl);
      sub.submit({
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
    root.querySelectorAll("[data-pf-submit]").forEach((b) => {
      b.disabled = sub.status === "sending";
      b.style.opacity = sub.status === "sending" ? "0.6" : "";
    });
    const err = root.querySelector("[data-pf-error]");
    if (err) {
      err.hidden = sub.status !== "error";
      err.textContent = sub.status === "error" ? sub.error : "";
      err.style.color = "#dc2626";
      err.style.fontSize = "12px";
      err.style.margin = "4px 0 0";
    }
    return () => {
      formEl?.removeEventListener("submit", onSubmit);
      closers.forEach((b) => b.removeEventListener("click", onCloseClick));
    };
  }, [html, sub, onClose]);

  if (done && !showSuccessHtml) {
    const style = { ...DEFAULT_STYLE, ...(v.style || {}) };
    return (
      <div className="relative p-6 rounded-2xl" style={{ background: style.background, color: style.textColor }}>
        <CloseButton onClose={closable ? onClose : null} color={style.textColor} />
        <SuccessBlock form={form} result={sub.result} style={style} pending={sub.status === "pending"} />
      </div>
    );
  }
  return <div ref={ref} className="pf-html relative w-full" dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * placement: popup | slidein | topbar | footer | section.
 * previewState ("form" | "success" | "error"): forces a state in the admin preview.
 */
export default function SignupFormView({ form, placement = "popup", preview = false, previewState, onClose, onSubmitted, fit = false }) {
  const sub = useSignupSubmit(form, { preview, onSuccess: onSubmitted });
  const { setStatus, setError } = sub;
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
    } else {
      setStatus("idle");
      setError("");
    }
  }, [preview, previewState, form?.afterSignup?.doubleOptIn, setStatus, setError]);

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
  return <VisualBody form={form} placement={placement} sub={sample} style={style} onClose={onClose} announcement={announcement} />;
}
