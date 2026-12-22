"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { Mail, ArrowLeft, AlertCircle, Loader2 } from "lucide-react";
import TurnstileWidget from "@/components/common/TurnstileWidget";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    const emailClean = email.trim();
    if (!emailClean || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(emailClean)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (!turnstileToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/user/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          email: emailClean,
          turnstileToken
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSuccess(true);
      } else {
        setError(data.error || "Something went wrong. Please try again.");
        turnstileRef.current?.reset();
        setTurnstileToken("");
      }
    } catch {
      setError("Network error. Please check your connection.");
      turnstileRef.current?.reset();
      setTurnstileToken("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[80vh] bg-paper text-ink flex flex-col justify-center px-6 py-16 md:py-24">
      <div className="max-w-[420px] w-full mx-auto">
        {/* Header */}
        <div className="text-center mb-10">
          <div className="w-14 h-14 rounded-full border border-line flex items-center justify-center mx-auto mb-6">
            <Mail className="w-6 h-6 text-ink" strokeWidth={1.5} />
          </div>
          <p className="pl-eyebrow mb-4">{success ? "Reset link sent" : "Password reset"}</p>
          <h1 className="pl-display-l text-ink">
            {success ? "Check your inbox" : "Forgot your password?"}
          </h1>
          {!success && (
            <p className="mt-3 text-[15px] text-stone">Enter your email and we&apos;ll send you a link to set a new one.</p>
          )}
        </div>

        {success ? (
          <div className="text-center space-y-8">
            <p className="text-[15px] text-stone leading-relaxed">
              If an account exists for <span className="text-ink break-all">{email}</span>, you&apos;ll receive a password reset link within a few minutes. Check your spam folder if you don&apos;t see it.
            </p>
            <Link href="/login" className="pl-btn pl-btn-secondary">
              <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div role="alert" className="flex items-start gap-3 bg-[#f8ecea] border border-[#e8c9c4] p-4">
                <AlertCircle className="w-4 h-4 text-[#7f2a22] shrink-0 mt-0.5" strokeWidth={1.5} />
                <p className="text-[13px] text-[#7f2a22]">{error}</p>
              </div>
            )}

            <div>
              <label htmlFor="forgot-email" className="block text-[12px] text-stone mb-1.5">
                Email address
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="pl-input"
              />
            </div>

            <TurnstileWidget
              ref={turnstileRef}
              onVerify={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken("")}
            />

            <button
              type="submit"
              disabled={loading}
              className="pl-btn pl-btn-primary pl-btn-block h-14 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                  Sending…
                </>
              ) : (
                "Send reset link"
              )}
            </button>

            <div className="pt-6 border-t border-line text-center">
              <Link href="/login" className="pl-link inline-flex items-center gap-1.5">
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                Back to sign in
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
