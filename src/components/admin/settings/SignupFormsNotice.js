"use client";

// Settings › General › Popup: the storefront popup moved to Email Marketing › Sign-up forms (where
// the popup that was set up here was copied as the first form). This tab only points there.

import Link from "next/link";
import { Postbox, Notice } from "@/components/admin/ui";

export default function SignupFormsNotice() {
  return (
    <Postbox title="Storefront popup">
      <Notice type="info">
        The storefront popup now lives in <strong>Email Marketing › Sign-up forms</strong>, next to slide-ins, top bars, the footer
        form and page-section forms.
      </Notice>
      <p className="wp-desc">
        The popup you had set up here was copied there as a form with the same wording, image, button, timing and pages (announcement
        popups included). Edit it, add more forms, choose who sees them and see how many people sign up there.
      </p>
      <p className="m-0">
        <Link href="/admin/marketing/forms" className="wp-btn wp-btn-primary">
          Open Sign-up forms
        </Link>
      </p>
    </Postbox>
  );
}
