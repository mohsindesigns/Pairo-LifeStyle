// The newsletter popup's wording (Settings > Site > Popup, type "Newsletter sign-up"). Client-safe.
// Empty fields in the dashboard use these defaults.

export const NEWSLETTER_POPUP_DEFAULTS = {
  title: "Get first word on offers",
  description: "Join the PAIRO list for discounts, promotions and new arrivals, straight to your inbox.",
  emailPlaceholder: "Your email address",
  submitLabel: "Subscribe",
  successMessage: "You're on the list. Watch your inbox for our next offer.",
  smallPrint: "No spam. Unsubscribe any time.",
};

// Set in the visitor's browser once they subscribe, so the newsletter popup stops showing for them.
export const NEWSLETTER_SUBSCRIBED_KEY = "pairo_newsletter_subscribed";

export function newsletterPopupText(popup) {
  const pick = (k) => String(popup?.[k] || "").trim() || NEWSLETTER_POPUP_DEFAULTS[k];
  return {
    title: pick("title"),
    description: pick("description"),
    emailPlaceholder: pick("emailPlaceholder"),
    submitLabel: pick("submitLabel"),
    successMessage: pick("successMessage"),
    smallPrint: pick("smallPrint"),
  };
}
