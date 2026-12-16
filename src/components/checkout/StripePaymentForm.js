"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useStripe, useElements, PaymentElement } from "@stripe/react-stripe-js";
import { Loader2, ArrowRight } from "lucide-react";
import { IDEMPOTENCY_STORAGE_KEY } from "@/lib/checkoutStorage";

// refreshKey: bump it after the server changed the PaymentIntent's amount, so the mounted PaymentElement re-reads it
// (elements.fetchUpdates) instead of being torn down - which would wipe the card number the shopper already typed.
// securitySlot: rendered directly above the pay button (the CAPTCHA, so the shopper sees it before paying).
// Apple Pay and Google Pay show in the PaymentElement, first, on devices and browsers that have them (and when they're
// on in Stripe › Settings › Payment methods, with this domain registered there).
const PAYMENT_ELEMENT_OPTIONS = {
  wallets: { applePay: "auto", googlePay: "auto" },
  paymentMethodOrder: ["apple_pay", "google_pay", "card"],
};
const WALLETS = new Set(["apple_pay", "google_pay"]);

export default function StripePaymentForm({ returnUrl, idempotencyKey, onValidate, onBeforeSubmit, onPaymentAttempt, onPaymentSuccess, onReportError, securitySlot = null, refreshKey = 0, disabled = false }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  // The method picked in the PaymentElement ("card", "apple_pay", "google_pay", ...).
  const [methodType, setMethodType] = useState("");

  const isReady = !!stripe && !!elements;

  useEffect(() => {
    if (!elements || !refreshKey) return;
    let cancelled = false;
    (async () => {
      try {
        await elements.fetchUpdates();
      } catch (err) {
        if (!cancelled) console.warn("[Stripe] fetchUpdates failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [refreshKey, elements]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    // A wallet's payment sheet only opens straight from the click: Safari refuses Apple Pay once anything else was
    // awaited first. So elements.submit() opens it before the checks below, which then run as for a card.
    const wallet = isReady && WALLETS.has(methodType);
    if (wallet) {
      setIsSubmitting(true);
      const { error: walletError } = await elements.submit();
      if (walletError) {
        setErrorMessage(walletError.message || "The payment was not completed. Please try again.");
        setIsSubmitting(false);
        return;
      }
    }

    if (typeof onValidate === "function") {
      setIsSubmitting(true);
      const isValid = await onValidate();
      if (!isValid) {
        setIsSubmitting(false);
        return;
      }
    }

    if (!isReady) { setIsSubmitting(false); return; }

    // The amount may have just been updated server-side (finalize step re-sends the payload) - make sure the
    // element reflects it before confirming. (A wallet already showed its sheet: nothing to refresh.)
    if (!wallet) {
      try {
        await elements.fetchUpdates();
      } catch (err) { }
    }

    // GA4 add_payment_info (card path) — after validation, before confirming payment.
    if (typeof onBeforeSubmit === "function") onBeforeSubmit();

    setIsSubmitting(true);

    try {
      sessionStorage.setItem(IDEMPOTENCY_STORAGE_KEY, idempotencyKey);
    } catch (err) { }
    if (typeof onPaymentAttempt === "function") onPaymentAttempt();

    const result = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
      redirect: "if_required"
    });

    if (result.error) {
      setErrorMessage(result.error.message || "Payment failed. Please try again.");
      // Unfinished card details never reach Stripe's servers, so only the browser can report them
      // (Orders › Abandoned Carts › Why not completed). Declined cards come from the Stripe webhook.
      if (result.error.type === "validation_error" && typeof onReportError === "function") {
        onReportError({ reason: "form", message: result.error.message || "", summary: "Card details not finished", detail: result.error.code || "" });
      }
      setIsSubmitting(false);
      return;
    }

    if (result.paymentIntent?.status === "succeeded") {
      if (typeof onPaymentSuccess === "function") onPaymentSuccess();
      router.push(`/checkout/success?idempotencyKey=${idempotencyKey}`);
      return;
    }

    setIsSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!isReady && (
        <div className="space-y-3">
          <div className="w-full h-10 bg-neutral-100 animate-pulse rounded-[4px]" />
          <div className="w-full h-10 bg-neutral-100 animate-pulse rounded-[4px]" />
        </div>
      )}
      <div className={isReady ? "" : "hidden"}>
        <PaymentElement options={PAYMENT_ELEMENT_OPTIONS} onChange={(event) => setMethodType(event?.value?.type || "")} />
      </div>
      {errorMessage && (
        <p role="alert" className="text-xs text-red-500 font-semibold">{errorMessage}</p>
      )}
      {securitySlot}
      <button
        type="submit"
        disabled={disabled || !isReady || isSubmitting}
        className="w-full bg-black text-white hover:bg-neutral-900 py-4 rounded-[4px] text-xs font-bold uppercase tracking-widest transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm cursor-pointer"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Processing...</span>
          </>
        ) : (
          <>
            <span>Complete Order</span>
            <ArrowRight className="w-4 h-4" />
          </>
        )}
      </button>
    </form>
  );
}
