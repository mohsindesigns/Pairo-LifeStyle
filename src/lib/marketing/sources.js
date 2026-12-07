// Contact categories ("sources") for the email-marketing system, plus the shared status and consent
// vocabularies. Client-safe: no imports, so admin UI components can use the labels directly.
// The order of SOURCES is the order of the category tabs in the admin.

export const SOURCES = {
  newsletter: { label: "Email subscribers", description: "Signed up through a newsletter form." },
  customer: { label: "Customers (account sign-ups)", description: "Created a customer account." },
  order: { label: "Buyers (placed an order)", description: "Placed at least one order." },
  contact_form: { label: "Contact page leads", description: "Sent a message through the contact page." },
  custom_jacket: { label: "Custom jacket enquiries", description: "Sent a custom jacket enquiry." },
  corporate_gifting: { label: "Corporate gifting requests", description: "Asked for a corporate gifting quote." },
  affiliate: { label: "Affiliate applicants", description: "Applied to the affiliate program." },
  product_question: { label: "Product questions", description: "Asked a question on a product page." },
  abandoned_cart: { label: "Abandoned checkouts", description: "Started a checkout and left before paying." },
  import: { label: "Imported", description: "Imported from a CSV file by an admin." },
  manual: { label: "Added manually", description: "Added by an admin from the dashboard." },
};

export const SOURCE_TYPES = Object.keys(SOURCES);

/** Human label for a category type; unknown types fall back to the raw value. */
export function sourceLabel(type) {
  return SOURCES[type]?.label || (type ? String(type) : "Unknown");
}

export function isSourceType(type) {
  return typeof type === "string" && Object.prototype.hasOwnProperty.call(SOURCES, type);
}

// ── contact status (section 2 of the spec) ──
export const CONTACT_STATUSES = ["subscribed", "not_subscribed", "unsubscribed", "bounced", "complained"];

export const CONTACT_STATUS_LABELS = {
  subscribed: "Subscribed",
  not_subscribed: "Not subscribed",
  unsubscribed: "Unsubscribed",
  bounced: "Bounced",
  complained: "Complained",
};

/** Statuses that must never receive marketing email, whatever a campaign's consentMode says. */
export const SUPPRESSED_STATUSES = ["unsubscribed", "bounced", "complained"];

/** How an explicit marketing opt-in was given. */
export const CONSENT_METHODS = ["newsletter_form", "checkout_checkbox", "signup_checkbox", "contact_form_checkbox", "import", "manual", "preferences"];

/**
 * Opt-ins made by the person themselves in a dedicated place: the only ones allowed to lift an
 * unsubscribed / bounced / complained status back to subscribed.
 */
export const SELF_OPT_IN_METHODS = ["newsletter_form", "preferences"];

// ── activity timeline types (MarketingActivity.type) ──
export const ACTIVITY_TYPES = [
  "created", "source_added", "subscribed", "unsubscribed", "resubscribed", "bounced", "complained",
  "email_sent", "email_opened", "email_clicked", "email_failed",
  "tag_added", "tag_removed", "list_added", "list_removed",
  "order_placed", "form_submitted", "imported", "note",
];

// ── EmailMessage vocabularies ──
// "cart_reminder": an abandoned-cart reminder email (src/lib/cartReminders), one per cart and reminder.
export const MESSAGE_KINDS = ["campaign", "automation", "transactional", "test", "direct", "cart_reminder"];
export const MESSAGE_STATUSES = ["queued", "sending", "sent", "failed", "skipped"];
