"use client";

/**
 * The one sanctioned way to open another website in a new browser tab from the dashboard or the
 * affiliate area. Use it only for third-party sites that cannot be shown in the app's preview
 * panel because they refuse to be framed (Stripe, Google Maps, social share intents, an applicant's
 * own website, links inside a campaign report…), and say why in a comment at the call site.
 * Anything the app itself serves goes through openPreview / <PreviewLink>
 * (src/components/ui/preview-panel.js) instead.
 *
 *   <OffsiteLink href="https://dashboard.stripe.com/…" className="wp-link">View in Stripe</OffsiteLink>
 *   <button onClick={() => openExternal(shareUrl)}>Share on WhatsApp</button>
 *
 * Always rel="noopener noreferrer", so the other site can neither script nor see this tab.
 */

export default function OffsiteLink({ href, children, rel, ...rest }) {
  return (
    <a {...rest} href={href} target="_blank" rel={rel || "noopener noreferrer"}>
      {children}
    </a>
  );
}

/** Opens a third-party URL in a new tab (noopener). For our own URLs use openPreview(). */
export function openExternal(url) {
  if (typeof window === "undefined" || !url) return;
  window.open(url, "_blank", "noopener,noreferrer");
}
