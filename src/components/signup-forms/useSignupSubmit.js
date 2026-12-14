"use client";

// Submission of a sign-up form (drag & drop, visual or HTML): validates, posts to /api/newsletter/subscribe with
// the form id (honeypot included) and remembers the sign-up in this browser. In preview nothing is
// sent: the thank-you state is shown with sample data.
//
// - One request at a time (a ref, so a double click or Enter + click never posts twice).
// - `errorField` names the field an error is about ("email", "consent", a field type, or "" for a
//   server / network problem), so the renderers can mark and focus it.
// - `settled` counts the visitor's submissions that have finished (error, thank-you or "check your
//   inbox"): the renderers move focus to the message or the field when it changes, never when the
//   admin preview merely switches its state.

import { useCallback, useEffect, useRef, useState } from "react";
import { NEWSLETTER_SUBSCRIBED_KEY } from "@/lib/popupNewsletter";
import { rememberForm } from "./memory";
import { rememberShopper } from "@/lib/pinterestTag";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NETWORK_ERROR = "We couldn't reach the store. Check your connection and try again.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

/** The message for an email value that cannot be sent, or "". */
export function emailError(value) {
  const email = String(value || "").trim();
  if (!email) return "Please enter your email address.";
  return EMAIL_RE.test(email) ? "" : "Please enter a valid email address.";
}

const BIRTHDAY_RE = /^(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])$/;

/** Birthday typed as digits (phone keypads have no "/"): "2407" -> "24/07". */
export function formatBirthday(raw) {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

/** The message for a filled-in birthday that is not a day and month, or "". */
export function birthdayError(value) {
  const v = String(value || "").trim();
  if (!v || BIRTHDAY_RE.test(v)) return "";
  return "Please enter your birthday as day and month, for example 24/07.";
}

const FIELDS = ["email", "first_name", "phone", "birthday", "gender", "consent"];

/** Which field a server error is about (the API's `field`, else guessed from the wording), so it can be marked and focused. */
function fieldOfError(data, message) {
  if (FIELDS.includes(data?.field)) return data.field;
  if (/tick the box/i.test(message)) return "consent";
  if (/email address/i.test(message)) return "email";
  return "";
}

/** The thank-you redirect with the reward code added as ?code= (before any #hash). */
function redirectTarget(target, code) {
  try {
    const u = new URL(target, window.location.origin);
    if (code) u.searchParams.set("code", code);
    return u.href;
  } catch {
    return target;
  }
}

/**
 * After the visitor's submit settles, moves focus to the thank-you message (`done`) or to the field
 * the error is about (an element marked data-pf-field="<field>" inside formRef, or a control in it).
 * `key` changes on every settled attempt; 0 means "nothing submitted yet" (the admin preview).
 */
export function useSettledFocus(key, { done, field, formRef, messageRef }) {
  const handled = useRef(0);
  useEffect(() => {
    if (!key || handled.current === key) return;
    handled.current = key;
    if (done) {
      messageRef?.current?.focus({ preventScroll: true });
      return;
    }
    if (!field) return;
    const target = formRef?.current?.querySelector(`[data-pf-field="${field}"]`);
    const control = target?.matches("input, button, select, textarea") ? target : target?.querySelector("input, button, select, textarea");
    control?.focus({ preventScroll: true });
  }, [key, done, field, formRef, messageRef]);
}

export function useSignupSubmit(form, { preview = false, onSuccess } = {}) {
  const [status, setStatus] = useState("idle"); // idle | sending | success | pending | error
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState("");
  const [result, setResult] = useState({ couponCode: "", firstName: "" });
  const [settled, setSettled] = useState(0);
  const busy = useRef(false);
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);

  const fail = useCallback((message, field = "") => {
    setStatus("error");
    setError(message);
    setErrorField(field);
    setSettled((n) => n + 1);
  }, []);

  const submit = useCallback(
    async (values = {}) => {
      if (busy.current) return;
      const email = String(values.email || "").trim();
      const invalid = emailError(email);
      if (invalid) {
        fail(invalid, "email");
        return;
      }
      if (preview) {
        const rewardMode = form?.afterSignup?.reward?.mode;
        const hasReward = Boolean(form?.afterSignup?.hasReward) || Boolean(rewardMode && rewardMode !== "none");
        setResult({ couponCode: hasReward ? "SARAH10" : "", firstName: String(values.firstName || "").trim() });
        setStatus(form?.afterSignup?.doubleOptIn ? "pending" : "success");
        setError("");
        setErrorField("");
        setSettled((n) => n + 1);
        return;
      }
      busy.current = true;
      setStatus("sending");
      setError("");
      setErrorField("");
      try {
        let res;
        try {
          res = await fetch("/api/newsletter/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              formId: form._id,
              email,
              firstName: values.firstName || "",
              phone: values.phone || "",
              birthday: values.birthday || "",
              gender: values.gender || "",
              // Drag & drop forms: whether the consent box was ticked (checked again on the server).
              consent: values.consent === true,
              hp_field: values.hp_field || "",
              pagePath: typeof window !== "undefined" ? window.location.pathname : "",
              sourcePage: form.name,
            }),
          });
        } catch {
          // Offline, blocked or the connection dropped: the browser's own wording ("Failed to fetch") means nothing to a shopper.
          fail(NETWORK_ERROR);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          // The API's own wording (missing field, consent, rate limit, confirmation email not sent…) is written for shoppers.
          const message = String(data?.error || "").trim() || (res.status === 429 ? "Too many attempts. Please wait a minute and try again." : GENERIC_ERROR);
          fail(message, fieldOfError(data, message));
          return;
        }
        try {
          localStorage.setItem(NEWSLETTER_SUBSCRIBED_KEY, "1");
        } catch {
          // storage off
        }
        rememberForm(form._id, { submitted: true });
        rememberShopper({ email, firstName: values.firstName, phone: values.phone });
        setResult({ couponCode: data.couponCode || "", firstName: data.firstName || String(values.firstName || "").trim() });
        setSettled((n) => n + 1);
        if (data.pending) {
          setStatus("pending");
          return;
        }
        setStatus("success");
        const s = form?.afterSignup?.success || {};
        if (s.mode === "redirect" && s.redirectUrl) {
          const url = redirectTarget(s.redirectUrl, data.couponCode);
          setTimeout(() => window.location.assign(url), 600);
          return;
        }
        onSuccessRef.current?.();
      } catch {
        fail(GENERIC_ERROR);
      } finally {
        busy.current = false;
      }
    },
    [form, preview, fail]
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setError("");
    setErrorField("");
  }, []);

  return { status, error, errorField, result, settled, submit, reset, setStatus, setError, setErrorField };
}
