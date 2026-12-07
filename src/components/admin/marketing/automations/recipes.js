// Prebuilt automation recipes. Client-safe: the admin gallery reads RECIPES for its cards, and the
// API calls buildRecipe() to create the draft flow.
//
// Email content comes from the builder's starter templates where one fits (welcome, order thank
// you, leather care guide, win-back, lead follow-up); the rest is written here in the same block
// format. Copy rules: honest claims only (no invented reviews, numbers or urgency), support at
// support@pairolifestyle.com.

import { treeToSteps } from "./flow-model";
import { STARTER_TEMPLATES } from "../builder/starters";
import { createBlock, cloneBlock, DEFAULT_DESIGN } from "../builder/blocks";

export const SUPPORT_EMAIL = "support@pairolifestyle.com";

export const RECIPES = [
  {
    key: "welcome",
    name: "Welcome series",
    tagline: "Greet new subscribers and show them around.",
    description: "A welcome email straight away, your most-ordered pieces after 2 days, and how to care for leather after 5 days.",
    trigger: "contact.subscribed",
    emails: 3,
    duration: "5 days",
    outline: ["Welcome", "Wait 2 days", "Best sellers", "Wait 3 days", "Leather care"],
  },
  {
    key: "post_purchase",
    name: "Post-purchase",
    tagline: "Thank buyers and help them reorder.",
    description: "A thank-you after the order, leather care tips after 3 days, and a reorder reminder at day 21 for buyers who have not ordered again.",
    trigger: "order.placed",
    emails: 3,
    duration: "21 days",
    outline: ["Thank you", "Wait 3 days", "Leather care", "Wait 18 days", "Ordered again?", "Reorder reminder"],
  },
  {
    key: "abandoned_checkout",
    name: "Abandoned checkout",
    tagline: "Remind shoppers who left at checkout.",
    description: "A reminder 1 hour after someone leaves checkout and a follow-up after 24 hours. Stops as soon as they place an order.",
    trigger: "cart.abandoned",
    emails: 2,
    duration: "1 day",
    outline: ["Wait 1 hour", "Checkout reminder", "Wait 23 hours", "Can we help?"],
    warning: "builtin_recovery",
  },
  {
    key: "win_back",
    name: "Win-back",
    tagline: "Reconnect with buyers who have gone quiet.",
    description: "For past buyers with no order in 60 days: what is new in the collection, then a check-in a week later for those who did not open it. Stops when they order.",
    trigger: "inactivity",
    emails: 2,
    duration: "7 days",
    outline: ["What's new", "Wait 7 days", "Opened it?", "Check-in"],
  },
  {
    key: "lead_nurture",
    name: "Lead nurture",
    tagline: "Follow up on contact-page and enquiry leads.",
    description: "A thank-you as soon as someone writes in, and a helpful follow-up 3 days later.",
    trigger: "source.added",
    emails: 2,
    duration: "3 days",
    outline: ["Thanks for writing", "Wait 3 days", "Follow-up"],
    warning: "all_eligible",
  },
];

export const RECIPE_KEYS = RECIPES.map((r) => r.key);

let seq = 0;
function sid() {
  seq = (seq + 1) % 1e6;
  return `s_${Date.now().toString(36).slice(-5)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const SUPPORT = `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;
const SHIPPING = "You will get the tracking details by email as soon as your order ships.";

const B = {
  logo: () => createBlock("logo", { layout: "mark_name", align: "center", size: 40 }),
  heading: (text, eyebrow = "", extra = {}) => createBlock("heading", { text, level: 1, align: "center", eyebrow, ...extra }),
  text: (html, extra = {}) => createBlock("text", { html, align: "left", size: "md", panel: false, ...extra }),
  small: (html) => createBlock("text", { html, align: "center", size: "sm", panel: false }),
  button: (label, url, extra = {}) => createBlock("button", { label, url, align: "center", color: "", variant: "solid", fullWidth: false, ...extra }),
  products: (props) => createBlock("products", { source: "manual", productIds: [], count: 4, columns: 2, showPrice: true, buttonLabel: "View product", ...props }),
  footer: () => ({ id: "footer", type: "footer", props: {} }),
};

function starter(key) {
  return STARTER_TEMPLATES.find((s) => s.key === key) || null;
}

/** An email step from a builder starter (fresh block ids), or from the fallback when it is missing. */
function fromStarter(key, name, fallback) {
  const s = starter(key);
  if (!s) return fallback();
  return {
    id: sid(),
    type: "email",
    name,
    config: {
      subject: s.subject,
      preheader: s.preheader,
      blocks: s.blocks.map((b) => (b.type === "footer" ? { ...b } : cloneBlock(b))),
      design: { ...DEFAULT_DESIGN, ...(s.design || {}) },
    },
  };
}

function email(name, subject, preheader, blocks) {
  return {
    id: sid(),
    type: "email",
    name,
    config: { subject, preheader, blocks: [...blocks, B.footer()], design: { ...DEFAULT_DESIGN } },
  };
}

const wait = (amount, unit, name = "") => ({ id: sid(), type: "wait", name, config: { mode: "duration", amount, unit } });

// ── emails written for the recipes (no starter fits) ──

const welcomeFallback = () =>
  email("Welcome", "Welcome to PAIRO Lifestyle", "Leather jackets made to last, and made to fit.", [
    B.logo(),
    B.heading("Glad you're here, {{first_name|there}}.", "Welcome"),
    B.text("<p>Thanks for subscribing. We will email you about new arrivals, restocks and offers.</p>"),
    B.button("Shop the collection", "/shop"),
    B.small(`<p>Questions? Write to ${SUPPORT}.</p>`),
  ]);

const careFallback = () =>
  email("Leather care", "How to care for your leather jacket", "A few simple habits that keep leather looking its best.", [
    B.logo(),
    B.heading("Caring for your leather", "Guide"),
    B.text("<p>Hang it on a wide, padded hanger, keep it away from direct heat, blot it dry if it gets wet, and condition it once or twice a year.</p>"),
    B.button("Shop the collection", "/shop"),
    B.small(`<p>Questions about your jacket? Write to ${SUPPORT}.</p>`),
  ]);

function bestSellersEmail({ bestSellerIds, bestSellersAreReal }) {
  const products = bestSellersAreReal && bestSellerIds.length
    ? B.products({ source: "manual", productIds: bestSellerIds.slice(0, 4), count: Math.min(4, bestSellerIds.length) })
    : B.products({ source: "featured", count: 4 });
  return email(
    bestSellersAreReal ? "Best sellers" : "Where to start",
    bestSellersAreReal ? "Our most-loved pieces" : "A few places to start",
    bestSellersAreReal ? "The jackets ordered most often at PAIRO." : "A short tour of the PAIRO collection.",
    [
      B.logo(),
      B.heading(bestSellersAreReal ? "Our most-loved pieces" : "A few places to start", bestSellersAreReal ? "Best sellers" : "The collection"),
      B.text(
        bestSellersAreReal
          ? "<p>These are the pieces ordered most often from our store.</p>"
          : "<p>Not sure where to begin? Here are a few pieces from our collection.</p>",
        { align: "center" }
      ),
      products,
      B.button("See the full collection", "/shop"),
      B.small(`<p>Not sure about your size? <a href="/size-chart">Open the size guide</a>.</p>`),
    ]
  );
}

const reorderEmail = () =>
  email("Reorder reminder", "Ready for your next order?", "Your past orders are saved in your account.", [
    B.logo(),
    B.heading("Ready for your next order?", "Reorder"),
    B.text("<p>Hi {{first_name|there}}, your past orders are saved in your account so you can find the same products again. Prices and stock on the site are always current.</p>", { align: "center" }),
    B.button("Go to my orders", "/profile/orders"),
    B.small(`<p>${SHIPPING} Questions? Write to ${SUPPORT}.</p>`),
  ]);

const cartReminder = () =>
  email("Checkout reminder", "You left something at checkout", "Your items are saved: pick up where you left off.", [
    B.logo(),
    B.heading("Your cart is waiting", "Checkout"),
    B.text("<p>Hi {{first_name|there}}, it looks like you started a checkout but did not finish. Your items are saved, so you can pick up where you left off.</p>", { align: "center" }),
    B.button("Return to checkout", "{{cart_url}}"),
    B.small(`<p>Questions? Write to ${SUPPORT}.</p>`),
  ]);

const cartFollowUp = () =>
  email("Can we help?", "Any questions before you order?", "We are happy to help with sizing, payment or shipping.", [
    B.logo(),
    B.heading("Can we help?", "Checkout"),
    B.text("<p>If something stopped you at checkout, such as a question about sizing, payment or shipping, reply to this email and our team will get back to you.</p>", { align: "center" }),
    B.button("Return to checkout", "{{cart_url}}"),
    B.small(`<p>You can also write to ${SUPPORT}. If you have already ordered, thank you, and please ignore this email.</p>`),
  ]);

const checkInEmail = () =>
  email("Check-in", "Still want to hear from us?", "Choose what you get from us, in one click.", [
    B.logo(),
    B.heading("Still want to hear from us?", "Your inbox"),
    B.text(
      '<p>We only want to email people who find it useful. If you would like to keep hearing about new products and restocks, there is nothing to do. If not, you can <a href="{{preferences_url}}">change your email preferences</a> or unsubscribe at any time.</p>',
      { align: "center" }
    ),
    B.button("Visit the store", "/shop", { variant: "outline" }),
    B.small(`<p>Questions? Write to ${SUPPORT}.</p>`),
  ]);

const leadFollowUp = () =>
  email("Follow-up", "Anything else we can help with?", "Answers to common questions, and how to reach us.", [
    B.logo(),
    B.heading("Anything else we can help with?", "Following up"),
    B.text(
      '<p>Hi {{first_name|there}}, we hope we have answered your message. A few pages that may help:</p><ul><li><a href="/shop">The full collection</a></li><li><a href="/size-chart">The size guide</a></li><li><a href="/custom-jacket">Design a custom jacket</a></li></ul>'
    ),
    B.small(`<p>For anything else, reply to this email or write to ${SUPPORT}.</p>`),
  ]);

/**
 * Builds the draft flow for a recipe. Links are site paths; the renderer makes them absolute.
 * @param {string} key one of RECIPE_KEYS
 * @param {{ bestSellerIds?: string[], bestSellersAreReal?: boolean }} opts
 * @returns {{ name, description, recipe, trigger, steps, consentMode, reEnroll, goal }}
 */
export function buildRecipe(key, { bestSellerIds = [], bestSellersAreReal = false } = {}) {
  const meta = RECIPES.find((r) => r.key === key);
  if (!meta) throw new Error(`Unknown recipe "${key}"`);
  const base = { name: meta.name, description: meta.description, recipe: key };

  if (key === "welcome") {
    const tree = [
      fromStarter("welcome", "Welcome", welcomeFallback),
      wait(2, "days"),
      bestSellersEmail({ bestSellerIds, bestSellersAreReal }),
      wait(3, "days"),
      fromStarter("care-guide", "Leather care", careFallback),
    ];
    return { ...base, trigger: { type: "contact.subscribed", config: { categories: [] } }, steps: treeToSteps(tree), consentMode: "opted_in", reEnroll: "never", goal: "none" };
  }

  if (key === "post_purchase") {
    const tree = [
      fromStarter("order-thank-you", "Thank you", () =>
        email("Thank you", "Thank you for your order", "Here is what happens next with your order.", [
          B.logo(),
          B.heading("Thank you, {{first_name|there}}.", "Order received"),
          B.text(`<p>We have your order and are getting it ready. ${SHIPPING}</p>`, { align: "center" }),
          B.button("Track your order", "/track-order"),
        ])
      ),
      wait(3, "days"),
      fromStarter("care-guide", "Leather care", careFallback),
      wait(18, "days"),
      {
        id: sid(),
        type: "condition",
        name: "Ordered again?",
        config: { kind: "ordered_since_enrollment" },
        yes: [{ id: sid(), type: "exit", name: "", config: {} }],
        no: [reorderEmail()],
      },
    ];
    return { ...base, trigger: { type: "order.placed", config: { firstOrderOnly: false } }, steps: treeToSteps(tree), consentMode: "opted_in", reEnroll: "after_exit", goal: "none" };
  }

  if (key === "abandoned_checkout") {
    const tree = [wait(1, "hours"), cartReminder(), wait(23, "hours"), cartFollowUp()];
    return { ...base, trigger: { type: "cart.abandoned", config: {} }, steps: treeToSteps(tree), consentMode: "opted_in", reEnroll: "after_exit", goal: "order_placed" };
  }

  if (key === "win_back") {
    const tree = [
      fromStarter("win-back", "What's new", () =>
        email("What's new", "It has been a while, {{first_name|there}}", "Here is what is new at PAIRO since your last order.", [
          B.logo(),
          B.heading("It has been a while", "Catching up"),
          B.products({ source: "newest", count: 3, columns: 3, buttonLabel: "View" }),
          B.button("Shop the collection", "/shop"),
        ])
      ),
      wait(7, "days"),
      {
        id: sid(),
        type: "condition",
        name: "Opened it?",
        config: { kind: "opened" },
        yes: [{ id: sid(), type: "action", name: "", config: { action: "add_tag", value: "win-back engaged" } }],
        no: [checkInEmail()],
      },
    ];
    return { ...base, trigger: { type: "inactivity", config: { days: 60 } }, steps: treeToSteps(tree), consentMode: "opted_in", reEnroll: "after_exit", goal: "order_placed" };
  }

  // lead_nurture
  const tree = [
    fromStarter("lead-follow-up", "Thanks for writing", () =>
      email("Thanks for writing", "Thanks for getting in touch", "We have your message and will reply by email.", [
        B.logo(),
        B.heading("Thanks for reaching out, {{first_name|there}}.", "We have your message"),
        B.text("<p>We have received your message and will reply by email.</p>"),
        B.button("Shop the collection", "/shop"),
      ])
    ),
    wait(3, "days"),
    leadFollowUp(),
  ];
  return {
    ...base,
    trigger: { type: "source.added", config: { categories: ["contact_form", "custom_jacket", "corporate_gifting"] } },
    steps: treeToSteps(tree),
    consentMode: "all_eligible",
    reEnroll: "never",
    goal: "none",
  };
}
