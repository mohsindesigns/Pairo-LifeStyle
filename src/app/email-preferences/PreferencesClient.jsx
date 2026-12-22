"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Mail, AlertTriangle, Loader2 } from "lucide-react";

const REASONS = [
  { id: "too_many", label: "I get too many emails" },
  { id: "not_relevant", label: "The emails are not relevant to me" },
  { id: "already_bought", label: "I already bought what I wanted" },
  { id: "never_signed_up", label: "I never signed up" },
  { id: "other", label: "Something else" },
];

const STATUS = {
  subscribed: "Subscribed",
  not_subscribed: "Cart and order emails only",
  unsubscribed: "Unsubscribed",
  bounced: "Emails cannot be delivered",
  complained: "Unsubscribed",
};
const SUPPRESSED = ["unsubscribed", "bounced", "complained"];

// Revamp: square cards on bone, the shared pl-btn buttons.
const card = "bg-bone p-6 sm:p-8 text-center";
const btn = "pl-btn pl-btn-primary disabled:opacity-60";
const ghost = "inline-flex items-center justify-center min-h-[44px] px-4 text-[14px] text-ink underline underline-offset-4 decoration-sand hover:decoration-ink";

function Shell({ title, children }) {
  return (
    <main className="min-h-[70vh] bg-paper text-ink px-6 py-16 md:py-24">
      <div className="max-w-[520px] mx-auto">
        <p className="pl-eyebrow text-center m-0">Email preferences</p>
        <h1 className="pl-display-l text-ink text-center mt-4 mb-8">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export default function PreferencesClient({ token, initial, intent }) {
  const [status, setStatus] = useState(initial?.status || "not_subscribed");
  const [reason, setReason] = useState("");
  const [otherText, setOtherText] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null); // "unsubscribed" | "resubscribed"
  const [testNote, setTestNote] = useState("");
  const confirmRef = useRef(null);

  useEffect(() => {
    if (done && confirmRef.current) confirmRef.current.focus();
  }, [done]);

  if (!initial?.ok) {
    const expired = initial?.reason === "expired";
    return (
      <Shell title={expired ? "This link has expired" : "This link is not valid"}>
        <div className={card}>
          <AlertTriangle className="mx-auto mb-3 text-[#7f2a22]" aria-hidden="true" />
          <p className="text-[15px] text-stone m-0">
            {expired
              ? "Use the link in a more recent email from us, or contact us and we will update your preferences."
              : "It may have been copied incompletely. Use the link in the email again, or contact us."}
          </p>
          <div className="flex flex-wrap justify-center gap-2 mt-5">
            <Link href="/" className={btn}>Go to the store</Link>
            <Link href="/contact" className={ghost}>Contact us</Link>
          </div>
        </div>
      </Shell>
    );
  }

  async function act(action) {
    setBusy(action);
    setError("");
    setTestNote("");
    try {
      const body = { action };
      if (action === "unsubscribe") {
        const picked = REASONS.find((r) => r.id === reason);
        const text = reason === "other" ? otherText.trim() : picked ? picked.label : "";
        if (text) body.reason = text.slice(0, 300);
      }
      const res = await fetch(`/api/marketing/preferences?t=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error || "Something went wrong. Please try again.");
      if (data.test) return setTestNote("This was a test email, so nothing was changed.");
      setStatus(data.status);
      setDone(action === "unsubscribe" ? "unsubscribed" : "resubscribed");
    } catch {
      setError("We could not reach the store. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const off = done === "unsubscribed" || (!done && SUPPRESSED.includes(status));
  const title = done === "unsubscribed" || (!done && SUPPRESSED.includes(status))
    ? "You're unsubscribed"
    : done === "resubscribed"
      ? "Welcome back"
      : intent === "unsubscribe"
        ? "Unsubscribe from our emails?"
        : "Your email preferences";

  return (
    <Shell title={title}>
      <p className="flex flex-wrap items-center justify-center gap-2 text-[14px] text-stone -mt-3 mb-6">
        <Mail className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" /> Emails for <span className="text-ink">{initial.maskedEmail}</span>
        <span className="px-2.5 py-0.5 border border-line text-[12px] text-ink">{STATUS[status] || STATUS.not_subscribed}</span>
      </p>
      {initial.test && <p className="text-center text-[13px] text-stone mb-4">This link is from a test email: nothing you do here changes anything.</p>}
      <div aria-live="polite">
        {error && <p role="alert" className="text-center text-[14px] text-[#7f2a22] mb-4">{error}</p>}
        {testNote && <p role="status" className="text-center text-[14px] text-stone mb-4">{testNote}</p>}
      </div>

      {off ? (
        <div className={card}>
          <Check className="mx-auto mb-3 text-ink" aria-hidden="true" />
          <h2 ref={confirmRef} tabIndex={-1} className="pl-display-s text-ink m-0 outline-none">
            {status === "bounced" && !done ? "We could not deliver emails to this address" : "You won't get cart reminders or marketing emails from us"}
          </h2>
          <p className="text-[14px] text-stone mt-2 mb-0">You will still get emails about orders you place, like confirmations and shipping updates.</p>
          {status !== "bounced" && (
            <button type="button" onClick={() => act("resubscribe")} disabled={!!busy} className={`${ghost} mt-3`}>
              {busy === "resubscribe" ? "Saving…" : "Changed your mind? Subscribe again"}
            </button>
          )}
        </div>
      ) : (
        <div className={`${card} text-left`}>
          {done === "resubscribed" && (
            <p ref={confirmRef} tabIndex={-1} className="text-[15px] text-ink mt-0 mb-4 text-center outline-none">You&apos;re subscribed again.</p>
          )}
          <fieldset className="border-0 p-0 m-0">
            <legend className="text-[15px] font-medium text-ink mb-3">Why are you unsubscribing? (optional)</legend>
            <div className="flex flex-col gap-2">
              {REASONS.map((r) => (
                <label key={r.id} className="flex items-center gap-2.5 text-[14px] text-ink cursor-pointer min-h-[32px]">
                  <input type="radio" className="accent-[#16120f] w-4 h-4" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
                  {r.label}
                </label>
              ))}
              {reason === "other" && (
                <textarea
                  value={otherText}
                  onChange={(e) => setOtherText(e.target.value)}
                  maxLength={300}
                  rows={3}
                  aria-label="Tell us more"
                  className="w-full border border-line p-3 text-[14px] text-ink bg-paper outline-none focus:border-ink"
                />
              )}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-2 mt-5">
            <button type="button" onClick={() => act("unsubscribe")} disabled={!!busy} className={btn}>
              {busy === "unsubscribe" && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Unsubscribe
            </button>
            <Link href="/" className={ghost}>Keep my emails</Link>
          </div>
        </div>
      )}
    </Shell>
  );
}
