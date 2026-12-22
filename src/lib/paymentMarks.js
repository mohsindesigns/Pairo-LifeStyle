// The payment logos the footer can show (Settings › General › Footer). Only methods the checkout takes: Stripe offers
// cards, Link, Apple Pay and Google Pay for the store's USD orders. Add one here only when checkout really offers it.
export const PAYMENT_MARKS = [
  { key: "visa", label: "Visa" },
  { key: "mastercard", label: "Mastercard" },
  { key: "amex", label: "American Express" },
  { key: "discover", label: "Discover" },
  { key: "apple_pay", label: "Apple Pay" },
  { key: "google_pay", label: "Google Pay" },
  { key: "link", label: "Link" },
  { key: "stripe", label: "Stripe" },
];

/** The logos to show: the admin's choice, or all of them when never saved. None while card payments are off. */
export function visiblePaymentMarks(footerConfig, paymentMethods) {
  if (paymentMethods?.cardEnabled === false) return [];
  const chosen = footerConfig?.paymentMarks;
  return Array.isArray(chosen) ? PAYMENT_MARKS.filter((m) => chosen.includes(m.key)) : PAYMENT_MARKS;
}
