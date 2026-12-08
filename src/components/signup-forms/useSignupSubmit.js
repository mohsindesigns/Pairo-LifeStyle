"use client";

// Submission of a sign-up form (drag & drop, visual or HTML): validates, posts to /api/newsletter/subscribe with
// the form id (honeypot included) and remembers the sign-up in this browser. In preview nothing is
// sent: the thank-you state is shown with sample data.

import { useCallback, useState } from "react";
import { NEWSLETTER_SUBSCRIBED_KEY } from "@/lib/popupNewsletter";
import { rememberForm } from "./memory";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function useSignupSubmit(form, { preview = false, onSuccess } = {}) {
  const [status, setStatus] = useState("idle"); // idle | sending | success | pending | error
  const [error, setError] = useState("");
  const [result, setResult] = useState({ couponCode: "", firstName: "" });

  const submit = useCallback(
    async (values = {}) => {
      if (status === "sending") return;
      const email = String(values.email || "").trim();
      if (!EMAIL_RE.test(email)) {
        setStatus("error");
        setError("Please enter a valid email address.");
        return;
      }
      if (preview) {
        const rewardMode = form?.afterSignup?.reward?.mode;
        const hasReward = Boolean(form?.afterSignup?.hasReward) || Boolean(rewardMode && rewardMode !== "none");
        setResult({ couponCode: hasReward ? "SARAH10" : "", firstName: String(values.firstName || "").trim() });
        setStatus(form?.afterSignup?.doubleOptIn ? "pending" : "success");
        return;
      }
      setStatus("sending");
      setError("");
      try {
        const res = await fetch("/api/newsletter/subscribe", {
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
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
        try {
          localStorage.setItem(NEWSLETTER_SUBSCRIBED_KEY, "1");
        } catch {
          // storage off
        }
        rememberForm(form._id, { submitted: true });
        setResult({ couponCode: data.couponCode || "", firstName: data.firstName || String(values.firstName || "").trim() });
        if (data.pending) {
          setStatus("pending");
          return;
        }
        setStatus("success");
        const s = form?.afterSignup?.success || {};
        if (s.mode === "redirect" && s.redirectUrl) {
          const url = s.redirectUrl + (data.couponCode ? `${s.redirectUrl.includes("?") ? "&" : "?"}code=${encodeURIComponent(data.couponCode)}` : "");
          setTimeout(() => window.location.assign(url), 600);
          return;
        }
        onSuccess?.();
      } catch (err) {
        setStatus("error");
        setError(err.message);
      }
    },
    [form, preview, status, onSuccess]
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setError("");
  }, []);

  return { status, error, result, submit, reset, setStatus, setError };
}
