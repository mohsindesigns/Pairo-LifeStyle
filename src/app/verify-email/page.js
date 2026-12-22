"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Check, X, Loader2 } from "lucide-react";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [status, setStatus] = useState("loading"); // loading | success | error
  const [message, setMessage] = useState("");

  useEffect(() => {
    // No token: nothing to verify (the error below is derived from the link, not stored).
    if (!token) return;

    const verify = async () => {
      try {
        const res = await fetch(`/api/auth/verify-email?token=${token}`);
        const data = await res.json();
        if (res.ok) {
          setStatus("success");
          setMessage(data.message || "Your email has been verified!");
        } else {
          setStatus("error");
          setMessage(data.message || "Verification failed. The link may have expired.");
        }
      } catch {
        setStatus("error");
        setMessage("Something went wrong. Please try again.");
      }
    };

    verify();
  }, [token]);

  const shownStatus = token ? status : "error";
  const shownMessage = token ? message : "No verification token found in the link.";

  return (
    <div className="w-full text-center">
      <p className="pl-eyebrow mb-8">Pairo Lifestyle</p>

      {shownStatus === "loading" && (
        <div className="space-y-6" role="status">
          <Loader2 className="w-8 h-8 mx-auto text-ink animate-spin" strokeWidth={1.5} />
          <h1 className="pl-display-m text-ink">Verifying your email…</h1>
        </div>
      )}

      {shownStatus === "success" && (
        <div className="space-y-6">
          <div className="w-14 h-14 rounded-full bg-ink text-paper flex items-center justify-center mx-auto">
            <Check className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <div className="space-y-3">
            <h1 className="pl-display-l text-ink">Email verified</h1>
            <p className="text-[15px] text-stone leading-relaxed">{shownMessage}</p>
            <p className="text-[13px] text-stone">Your account is now active.</p>
          </div>
          <Link href="/login" className="pl-btn pl-btn-primary pl-btn-block h-14">
            Sign in to your account
          </Link>
        </div>
      )}

      {shownStatus === "error" && (
        <div className="space-y-6">
          <div className="w-14 h-14 rounded-full border border-[#e8c9c4] text-[#7f2a22] flex items-center justify-center mx-auto">
            <X className="w-6 h-6" strokeWidth={1.5} />
          </div>
          <div className="space-y-3">
            <h1 className="pl-display-l text-ink">Verification failed</h1>
            <p className="text-[15px] text-stone leading-relaxed" role="alert">{shownMessage}</p>
          </div>
          <div className="flex flex-col gap-3">
            <Link href="/signup" className="pl-btn pl-btn-primary pl-btn-block">
              Sign up again
            </Link>
            <Link href="/login" className="pl-btn pl-btn-secondary pl-btn-block">
              Back to sign in
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-[80vh] bg-paper text-ink flex flex-col justify-center px-6 py-16 md:py-24">
      <div className="max-w-[420px] w-full mx-auto">
        <Suspense
          fallback={
            <div className="w-full text-center space-y-6" role="status">
              <p className="pl-eyebrow">Pairo Lifestyle</p>
              <Loader2 className="w-8 h-8 mx-auto text-ink animate-spin" strokeWidth={1.5} />
              <p className="text-[15px] text-stone">Loading…</p>
            </div>
          }
        >
          <VerifyEmailContent />
        </Suspense>
      </div>
    </div>
  );
}
