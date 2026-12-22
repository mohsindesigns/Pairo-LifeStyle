"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { cookieConsentText } from "@/lib/cookieConsentText";

// The wording comes from Settings > Notices & Consent (`text`, from the root layout).
export default function CookieConsent({ text: saved }) {
  const text = cookieConsentText(saved);
  const [isVisible, setIsVisible] = useState(false);
  // Shopper-facing only: never cover the admin or the admin login.
  const pathname = usePathname() || "";
  const isAdminArea = pathname.startsWith("/admin");

  useEffect(() => {
    // Check if user has already made a choice
    const consent = localStorage.getItem("pairo_cookie_consent");
    if (!consent) {
      // Small delay for natural slide-in feeling
      const timer = setTimeout(() => setIsVisible(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem("pairo_cookie_consent", "accepted");
    window.dispatchEvent(new Event("pairo-cookie-consent"));
    setIsVisible(false);
  };

  const handleDecline = () => {
    localStorage.setItem("pairo_cookie_consent", "declined");
    window.dispatchEvent(new Event("pairo-cookie-consent"));
    setIsVisible(false);
  };

  if (!isVisible || isAdminArea) return null;

  // One slim, square bar for every page (on the checkout too: never a card over the form or the pay button).
  return (
    <div
      role="dialog"
      aria-label="Cookie settings"
      className="fixed inset-x-0 bottom-0 z-[90] border-t border-line bg-paper text-ink font-[family-name:var(--font-ui)] animate-in fade-in slide-in-from-bottom-2 duration-500"
    >
      <div className="pl-container flex flex-col gap-3 py-3 md:flex-row md:items-center md:gap-6">
        <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-soft md:text-[13px]">
          <span className="hidden font-medium text-ink md:inline">{text.title}. </span>
          {text.shortBody}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleDecline}
            className="h-10 flex-1 border border-line px-5 text-[11px] font-medium uppercase tracking-[0.14em] text-ink-soft transition-colors hover:border-ink hover:text-ink md:flex-none"
          >
            {text.declineLabel}
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="h-10 flex-1 border border-ink bg-ink px-5 text-[11px] font-medium uppercase tracking-[0.14em] text-paper transition-colors hover:bg-ink-soft md:flex-none"
          >
            {text.acceptLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
