"use client";

// The email form inside the storefront popup when it is set to "Newsletter sign-up". Posts to the
// newsletter endpoint (which subscribes the visitor in Email Marketing, source "Popup") and remembers
// the sign-up in this browser so the newsletter popup is not shown again.

import { useState } from "react";
import { NEWSLETTER_SUBSCRIBED_KEY } from "@/lib/popupNewsletter";

export default function PopupNewsletterForm({ text, onDone, preview = false }) {
  const [email, setEmail] = useState("");
  const [hp, setHp] = useState("");
  const [state, setState] = useState("idle"); // idle | sending | done | error
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (state === "sending") return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setState("error");
      setError("Please enter a valid email address.");
      return;
    }
    if (preview) {
      setState("done");
      return;
    }
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), sourcePage: "Popup", hp_field: hp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      try { localStorage.setItem(NEWSLETTER_SUBSCRIBED_KEY, "1"); } catch { /* storage off */ }
      setState("done");
      if (onDone) setTimeout(onDone, 2600);
    } catch (err) {
      setState("error");
      setError(err.message);
    }
  };

  if (state === "done") {
    return (
      <p role="status" className="text-sm font-semibold text-neutral-900 leading-relaxed bg-neutral-100 rounded-xl px-4 py-3">
        {text.successMessage}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <label htmlFor="popup-newsletter-email" className="sr-only">Email address</label>
      <input
        id="popup-newsletter-email"
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => { setEmail(e.target.value); if (state === "error") setState("idle"); }}
        placeholder={text.emailPlaceholder}
        aria-invalid={state === "error" ? true : undefined}
        className="w-full h-11 md:h-12 rounded-xl border border-black/15 bg-white px-4 text-sm text-neutral-900 placeholder-neutral-400 outline-none focus:border-black"
        required
      />
      <input type="text" className="hidden" value={hp} onChange={(e) => setHp(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <button
        type="submit"
        disabled={state === "sending"}
        className="w-full h-11 md:h-12 bg-black text-white rounded-xl text-xs font-bold uppercase tracking-[0.18em] hover:bg-neutral-800 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer px-4"
      >
        {state === "sending" ? "Subscribing…" : text.submitLabel}
      </button>
      {state === "error" && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
      {text.smallPrint && <p className="text-[11px] text-neutral-500 leading-snug">{text.smallPrint}</p>}
    </form>
  );
}
