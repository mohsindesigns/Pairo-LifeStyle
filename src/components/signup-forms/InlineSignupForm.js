"use client";

// A footer-column or page-section sign-up form placed by the admin (Settings › General › Footer,
// or the page builder's "Sign-up form" section). Reads the live form from the site data; renders
// `fallback` when the form is missing, trashed or a draft. A view is counted the first time it
// scrolls into sight on a page.

import { useEffect, useRef } from "react";
import { useSiteData } from "@/context/SiteContext";
import SignupFormView from "./SignupFormView";
import { trackView } from "./memory";

export function useLiveForm(formId) {
  const site = useSiteData();
  if (!formId) return null;
  return (site?._signupForms || []).find((f) => f._id === String(formId)) || null;
}

export default function InlineSignupForm({ formId, placement = "section", fallback = null, className = "" }) {
  const form = useLiveForm(formId);
  const ref = useRef(null);
  useEffect(() => {
    if (!form || !ref.current || typeof IntersectionObserver === "undefined") return;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackView(form._id);
          io.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [form]);
  if (!form || form.kind === "announcement") return fallback;
  return (
    <div ref={ref} className={className}>
      <SignupFormView form={form} placement={placement} />
    </div>
  );
}
