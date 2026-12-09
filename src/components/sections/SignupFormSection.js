"use client";

// Page-builder section "Sign-up form": shows a live Page-section sign-up form (Email Marketing ›
// Sign-up forms). In the builder's preview (an /admin page) a missing or draft form shows a hint
// instead of nothing, and the form is a preview: no views counted, nothing really submitted.

import { usePathname } from "next/navigation";
import InlineSignupForm, { useLiveForm } from "@/components/signup-forms/InlineSignupForm";

const WIDTHS = { "480": "max-w-[480px]", "640": "max-w-[640px]", "900": "max-w-[900px]", full: "max-w-none" };

export default function SignupFormSection({ formId, maxWidth = "640" }) {
  const pathname = usePathname();
  const form = useLiveForm(formId);
  const inAdmin = pathname?.startsWith("/admin");
  if (!form || form.kind === "announcement") {
    if (!inAdmin) return null;
    return (
      <section className="py-10 px-4">
        <div className="max-w-[640px] mx-auto border border-dashed border-neutral-300 rounded-xl p-6 text-center text-sm text-neutral-500">
          {formId ? "This sign-up form is a draft or was deleted. Make it live under Email Marketing › Sign-up forms." : "Choose a sign-up form for this section."}
        </div>
      </section>
    );
  }
  return (
    <section className="py-12 md:py-16 px-4">
      <InlineSignupForm formId={formId} placement="section" preview={Boolean(inAdmin)} className={`${WIDTHS[String(maxWidth)] || WIDTHS["640"]} mx-auto`} />
    </section>
  );
}
