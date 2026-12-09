"use client";

// A footer-column or page-section sign-up form placed by the admin (Settings › General › Footer,
// or the page builder's "Sign-up form" section). Reads the live form from the site data; renders
// `fallback` when the form is missing, trashed or a draft. A view is counted the first time it
// scrolls into sight on each page (the footer stays mounted between pages). `preview` (the admin's
// page builder) counts nothing and submits nothing.

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useSiteData } from "@/context/SiteContext";
import SignupFormView from "./SignupFormView";
import { trackView } from "./memory";

export function useLiveForm(formId) {
  const site = useSiteData();
  if (!formId) return null;
  return (site?._signupForms || []).find((f) => f._id === String(formId)) || null;
}

export default function InlineSignupForm({ formId, placement = "section", fallback = null, className = "", preview = false }) {
  const form = useLiveForm(formId);
  const pathname = usePathname();
  const ref = useRef(null);
  const id = form && form.kind !== "announcement" ? form._id : "";
  useEffect(() => {
    if (preview || !id || !ref.current || typeof IntersectionObserver === "undefined") return undefined;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackView(id, { perPage: false });
          io.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => io.disconnect();
    // pathname: observe again on every page, the footer is not remounted between pages.
  }, [id, preview, pathname]);
  if (!form || form.kind === "announcement") return fallback;
  return (
    <div ref={ref} className={className}>
      <SignupFormView form={form} placement={placement} preview={preview} />
    </div>
  );
}
