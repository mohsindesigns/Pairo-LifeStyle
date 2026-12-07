// The wording of the marketing opt-in checkboxes on the storefront. Client-safe (no imports).
// The pages show OPT_IN_TEXT[kind] next to the box and the API routes record the same wording as
// the consent text (optInConsent in ./capture.js), so what a contact agreed to is what they saw.

export const OPT_IN_TEXT = {
  checkout: "Email me about new arrivals, restocks and offers. Unsubscribe any time.",
  signup: "Email me about new arrivals, restocks and offers. Unsubscribe any time.",
  contact: "Email me about new arrivals, restocks and offers. Unsubscribe any time.",
  newsletter: "Subscribed through the newsletter sign-up form",
};
