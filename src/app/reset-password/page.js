"use client";
import { Suspense, useState, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Lock, Eye, EyeOff, Check, AlertCircle, Loader2 } from "lucide-react";
import TurnstileWidget from "@/components/common/TurnstileWidget";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") || "";
  const email = searchParams.get("email") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  // A link without its token or email can never work: say so straight away (derived, not stored).
  const shownError = error || (!token || !email ? "This reset link is invalid or missing. Please request a new one." : "");

  async function handleSubmit(e) {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (!turnstileToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/user/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          token, 
          email, 
          password,
          turnstileToken
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSuccess(true);
        setTimeout(() => router.push("/login"), 3000);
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
          <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-6 ${success ? "bg-ink text-paper" : "border border-line text-ink"}`}>
            {success ? <Check className="w-6 h-6" strokeWidth={1.75} /> : <Lock className="w-6 h-6" strokeWidth={1.5} />}
          </div>
          <p className="pl-eyebrow mb-4">{success ? "All set" : "Password reset"}</p>
          <h1 className="pl-display-l text-ink">
            {success ? "Password updated" : "Set a new password"}
          </h1>
          {!success && <p className="mt-3 text-[15px] text-stone">Choose a password of at least 8 characters.</p>}
        </div>

        {success ? (
          <div className="text-center space-y-8">
            <p className="text-[15px] text-stone leading-relaxed" role="status">
              Your password has been reset. Taking you to sign in…
            </p>
            <Link href="/login" className="pl-btn pl-btn-primary">
              Sign in now
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {shownError && (
              <div role="alert" className="flex items-start gap-3 bg-[#f8ecea] border border-[#e8c9c4] p-4">
                <AlertCircle className="w-4 h-4 text-[#7f2a22] shrink-0 mt-0.5" strokeWidth={1.5} />
                <p className="text-[13px] text-[#7f2a22]">{shownError}</p>
              </div>
            )}

            {/* New Password */}
            <div>
              <label htmlFor="reset-password" className="block text-[12px] text-stone mb-1.5">
                New password
              </label>
              <div className="relative">
                <input
                  id="reset-password"
                  type={showPass ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="pl-input pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(v => !v)}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  className="absolute right-0 top-0 h-full w-12 flex items-center justify-center text-stone hover:text-ink transition-colors"
                >
                  {showPass ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label htmlFor="reset-confirm" className="block text-[12px] text-stone mb-1.5">
                Confirm password
              </label>
              <div className="relative">
                <input
                  id="reset-confirm"
                  type={showConfirm ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter new password"
                  className="pl-input pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(v => !v)}
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  className="absolute right-0 top-0 h-full w-12 flex items-center justify-center text-stone hover:text-ink transition-colors"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" strokeWidth={1.5} /> : <Eye className="w-4 h-4" strokeWidth={1.5} />}
                </button>
              </div>
            </div>

            <TurnstileWidget
              ref={turnstileRef}
              onVerify={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken("")}
            />

            <button
              type="submit"
              disabled={loading || !token || !email}
              className="pl-btn pl-btn-primary pl-btn-block h-14 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                  Updating…
                </>
              ) : (
                "Reset password"
              )}
            </button>

            <div className="pt-6 border-t border-line text-center">
              <Link href="/forgot-password" className="pl-link">
                Request a new link
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="min-h-[80vh] bg-paper flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-stone" strokeWidth={1.5} />
      </div>
    }>
      <ResetPasswordForm />
    </Suspense>
  );
}
