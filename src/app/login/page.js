"use client";

import { useState, useRef } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import TurnstileWidget from "@/components/common/TurnstileWidget";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hpField, setHpField] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState("");
  const router = useRouter();

  const handleResendFromLogin = async () => {
    if (resending || !email) return;
    setResending(true);
    setResendStatus("");
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      setResendStatus(data.message || "Verification email sent! Check your inbox.");
    } catch (err) {
      setResendStatus("Failed to resend. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (hpField) {
      // Honeypot caught bot
      setError("Invalid credentials");
      return;
    }

    if (!turnstileToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);

    try {
      const result = await signIn("credentials", {
        email,
        password,
        loginType: "customer",
        turnstileToken,
        redirect: false,
      });

      if (result.error) {
        setError(result.error);
        turnstileRef.current?.reset();
        setTurnstileToken("");
      } else {
        const { getSession } = await import("next-auth/react");
        const session = await getSession();
        if (session?.user?.isStaff) {
          router.push("/admin");
        } else {
          router.push("/profile");
        }
      }
    } catch (err) {
      setError("An unexpected error occurred. Please try again.");
      turnstileRef.current?.reset();
      setTurnstileToken("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] bg-paper text-ink flex flex-col justify-center px-6 py-16 md:py-24">
      <div className="max-w-[420px] w-full mx-auto">
        <div className="text-center mb-10">
          <p className="pl-eyebrow mb-4">Your account</p>
          <h1 className="pl-display-l text-ink">Sign in</h1>
          <p className="mt-3 text-[15px] text-stone">Welcome back. Sign in to see your orders and saved details.</p>
        </div>

        <form className="space-y-6" onSubmit={handleSubmit}>
          {error && (
            <div role="alert" className={`p-4 text-[13px] leading-relaxed border ${
              error === "EMAIL_NOT_VERIFIED"
                ? "bg-bone text-ink border-sand"
                : "bg-[#f8ecea] text-[#7f2a22] border-[#e8c9c4]"
            }`}>
              {error === "EMAIL_NOT_VERIFIED" ? (
                <div className="space-y-2">
                  <p className="font-medium">Please verify your email</p>
                  <p className="text-stone">
                    Check your inbox (and spam folder) and click the verification link before signing in.
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleResendFromLogin}
                      disabled={resending}
                      className="pl-link cursor-pointer disabled:opacity-50"
                    >
                      {resending ? "Sending\u2026" : "Resend verification email"}
                    </button>
                    {resendStatus && (
                      <p className="mt-3 text-[13px] text-ink" role="status">
                        {resendStatus}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p>{error}</p>
              )}
            </div>
          )}

          <div className="space-y-5">
            <div>
              <label htmlFor="login-email" className="block text-[12px] text-stone mb-1.5">Email address</label>
              <input
                id="login-email"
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
              <div className="flex justify-between items-baseline mb-1.5">
                <label htmlFor="login-password" className="block text-[12px] text-stone">Password</label>
                <Link href="/forgot-password" className="text-[12px] text-stone hover:text-ink underline underline-offset-4 decoration-sand transition-colors">Forgot password?</Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  className="pl-input pr-12"
                  placeholder="••••••••"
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
            {loading ? "Signing in\u2026" : "Sign in"}
            {!loading && <ArrowRight className="w-4 h-4" strokeWidth={1.5} />}
          </button>

          <div className="pt-6 border-t border-line text-center">
            <p className="text-[14px] text-stone">
              New to Pairo?{" "}
              <Link href="/signup" className="pl-link ml-1">Create an account</Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
