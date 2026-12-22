"use client";

import { useState, useRef } from "react";
import { 
  Package, 
  ChevronRight, 
  Loader2, 
  ArrowLeft 
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import TurnstileWidget from "@/components/common/TurnstileWidget";

export default function TrackOrderPage() {
  const [email, setEmail] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  const handleTrack = async (e) => {
    e.preventDefault();
    if (!turnstileToken) {
      setError("Please complete the security check.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/track-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          orderNumber: orderNumber.trim(),
          turnstileToken
        })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        router.push(`/order-tracking/${data.orderId}?k=${encodeURIComponent(data.trackingKey || "")}`);
      } else {
        setError(data.error || "Order not found. Please check your details.");
        turnstileRef.current?.reset();
        setTurnstileToken("");
      }
    } catch (err) {
      setError("An error occurred. Please try again.");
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
          <div className="w-14 h-14 rounded-full border border-line flex items-center justify-center mx-auto mb-6">
            <Package className="w-6 h-6 text-ink" strokeWidth={1.5} />
          </div>
          <p className="pl-eyebrow mb-4">Order status</p>
          <h1 className="pl-display-l text-ink">Track your order</h1>
          <p className="mt-3 text-[15px] text-stone">Enter the email you ordered with and your order number, from your confirmation email.</p>
        </div>

        <form onSubmit={handleTrack} className="space-y-6">
          <div className="space-y-5">
            <div>
              <label htmlFor="track-email" className="block text-[12px] text-stone mb-1.5">Email address</label>
              <input
                id="track-email"
                type="email"
                required
                autoComplete="email"
                placeholder="email@example.com"
                className="pl-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="track-number" className="block text-[12px] text-stone mb-1.5">Order number</label>
              <input
                id="track-number"
                type="text"
                required
                placeholder="PAI-1001"
                className="pl-input uppercase"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
            </div>
          </div>

          <TurnstileWidget
            ref={turnstileRef}
            onVerify={(token) => setTurnstileToken(token)}
            onExpire={() => setTurnstileToken("")}
          />

          {error && (
            <p role="alert" className="text-[13px] text-[#7f2a22] bg-[#f8ecea] border border-[#e8c9c4] p-4">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="pl-btn pl-btn-primary pl-btn-block h-14 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} aria-label="Looking up your order" /> : <>Track order <ChevronRight className="w-4 h-4" strokeWidth={1.5} /></>}
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-line text-center space-y-3">
          <p className="text-[14px] text-stone">
            Have an account? <Link href="/login" className="pl-link ml-1">Sign in to see all orders</Link>
          </p>
          <Link href="/" className="inline-flex items-center gap-1.5 text-[13px] text-stone hover:text-ink transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} /> Return to home
          </Link>
        </div>

      </div>
    </div>
  );
}
