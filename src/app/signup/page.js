"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { Mail, Eye, EyeOff } from "lucide-react";
import TurnstileWidget from "@/components/common/TurnstileWidget";
import { trackSignup } from "@/lib/analytics";
import { rememberShopper } from "@/lib/pinterestTag";
import { OPT_IN_TEXT } from "@/lib/marketing/consent-text";

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hpField, setHpField] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  // "Email me about new arrivals and offers": unticked until the shopper ticks it.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const turnstileRef = useRef(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");

  const handleResend = async () => {
    if (resending || !email) return;
    setResending(true);
    setResendMessage("");
    setResendError("");
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (res.ok) {
        setResendMessage(data.message || "Verification email resent! Please check your inbox and spam folder.");
      } else {
        setResendError(data.message || "Failed to resend verification email. Please try again.");
      }
    } catch (err) {
      setResendError("Network error. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError("");

    if (hpField) {
      // Honeypot triggered by bot
      setSubmitted(true);
      return;
    }

    if (!turnstileToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          name, 
          email, 
          password, 
          marketingOptIn,
          hp_field: hpField,
          turnstileToken 
        }),
      });

      const data = await res.json();

      if (res.ok || data.pendingVerification || data.resent) {
        // GA4 sign_up + Pinterest signup, once Pinterest knows (hashed) who signed up
        rememberShopper({ email }).then(() => trackSignup());
        setSubmitted(true);
      } else {
        setError(data.message || data.error || "Something went wrong");
        turnstileRef.current?.reset();
        setTurnstileToken("");
      }
    } catch (err) {
      setError("Failed to create account. Please try again.");
      turnstileRef.current?.reset();
      setTurnstileToken("");
    } finally {
      setLoading(false);
    }
  };

  // ── Check-your-email state ──────────────────────────────────────────
  if (submitted) {
    return (
      <div className="min-h-[80vh] bg-paper text-ink flex flex-col justify-center px-6 py-16 md:py-24">
        <div className="max-w-[420px] w-full mx-auto text-center">
          <div className="w-14 h-14 rounded-full border border-line flex items-center justify-center mx-auto mb-6">
            <Mail className="w-6 h-6 text-ink" strokeWidth={1.5} />
          </div>
          <p className="pl-eyebrow mb-4">Almost there</p>
          <h1 className="pl-display-l text-ink">Check your email</h1>
          <p className="mt-4 text-[15px] text-stone leading-relaxed">
            We&apos;ve sent a verification link to
          </p>
          <p className="mt-1 text-[15px] text-ink break-all">{email}</p>
          <p className="mt-4 text-[13px] text-stone leading-relaxed">
            Click the link in the email to verify your account. The link expires in 24 hours.
          </p>
          <div className="mt-8 pt-6 border-t border-line space-y-3">
            <p className="text-[13px] text-stone">Didn&apos;t receive it?</p>
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="pl-link cursor-pointer disabled:opacity-50"
            >
              {resending ? "Sending\u2026" : "Resend verification email"}
            </button>
            {resendMessage && (
              <p role="status" className="text-[13px] text-ink bg-bone p-3">
                {resendMessage}
              </p>
            )}
            {resendError && (
              <p role="alert" className="text-[13px] text-[#7f2a22] bg-[#f8ecea] border border-[#e8c9c4] p-3">
                {resendError}
              </p>
            )}
            <p className="text-[12px] text-stone leading-relaxed">
              Be sure to check your spam or junk folder: verification emails sometimes land there.
            </p>
          </div>
          <Link href="/login" className="pl-btn pl-btn-secondary mt-8">
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  // ── Signup form ─────────────────────────────────────────────────────
  return (
    <div className="min-h-[80vh] bg-paper text-ink flex flex-col justify-center px-6 py-16 md:py-24">
      <div className="max-w-[420px] w-full mx-auto">
        <div className="text-center mb-10">
          <p className="pl-eyebrow mb-4">Join Pairo Lifestyle</p>
          <h1 className="pl-display-l text-ink">Create an account</h1>
          <p className="mt-3 text-[15px] text-stone">Track orders, save addresses and check out faster.</p>
        </div>

        <form className="space-y-6" onSubmit={handleSubmit}>
          {error && (
            <div role="alert" className="p-4 text-[13px] border bg-[#f8ecea] text-[#7f2a22] border-[#e8c9c4]">
              {error}
            </div>
          )}

          <div className="space-y-5">
            <div>
              <label htmlFor="signup-name" className="block text-[12px] text-stone mb-1.5">Full name</label>
              <input
                id="signup-name"
                type="text"
                required
                autoComplete="name"
                className="pl-input"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-[12px] text-stone mb-1.5">Email address</label>
              <input
                id="signup-email"
                type="email"
                required
                autoComplete="email"
                className="pl-input"
                placeholder="email@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-[12px] text-stone mb-1.5">Password</label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="pl-input pr-12"
                  placeholder="Minimum 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-0 top-0 h-full w-12 flex items-center justify-center text-stone hover:text-ink transition-colors"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              name="marketingOptIn"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="accent-[#16120f] w-4 h-4 mt-0.5 shrink-0"
            />
            <span className="text-[13px] text-stone leading-relaxed">{OPT_IN_TEXT.signup}</span>
          </label>

          <input
            type="text"
            className="hidden"
            value={hpField}
            onChange={(e) => setHpField(e.target.value)}
            tabIndex="-1"
            autoComplete="off"
          />

          <TurnstileWidget
            ref={turnstileRef}
            onVerify={(token) => setTurnstileToken(token)}
            onExpire={() => setTurnstileToken("")}
          />

          <button
            type="submit"
            disabled={loading}
            className="pl-btn pl-btn-primary pl-btn-block h-14 disabled:opacity-50"
          >
            {loading ? "Creating account\u2026" : "Create account"}
          </button>

          <div className="pt-6 border-t border-line text-center">
            <p className="text-[14px] text-stone">
              Already have an account?{" "}
              <Link href="/login" className="pl-link ml-1">Sign in</Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
