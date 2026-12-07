// Starter email templates for Marketing › Templates (seeded as read-only "starter" EmailTemplates;
// "Use template" copies one). Cart reminder emails have their own starters in
// src/lib/cartReminders/content.js.
//
// Copy rules: honest claims only (no invented reviews, numbers or urgency), support at
// support@pairolifestyle.com. Text in [brackets] is a placeholder the builder flags until it is
// replaced. Bump STARTERS_VERSION after changing any starter so existing databases pick up the copy.

import { DEFAULT_DESIGN, defaultProps } from "./blocks";

export const STARTERS_VERSION = 2;

const SUPPORT_EMAIL = "support@pairolifestyle.com";
const SUPPORT = `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;

function make(key, list) {
  return list.map((entry, i) => {
    const [type, props = {}] = entry;
    const id = `${key}-${i + 1}`;
    const merged = { ...defaultProps(type), ...props };
    if (type === "columns") {
      for (const side of ["left", "right"]) {
        merged[side] = (props[side] || []).map(([t, p = {}], j) => ({
          id: `${id}-${side[0]}${j + 1}`,
          type: t,
          props: { ...defaultProps(t), ...p },
        }));
      }
    }
    return { id, type, props: merged };
  });
}

const logo = ["logo", { layout: "mark_name", align: "center", size: 40 }];
const footer = ["footer", {}];
const h = (text, extra = {}) => ["heading", { text, level: 1, align: "center", eyebrow: "", ...extra }];
const h3 = (text) => ["heading", { text, level: 3, align: "left", eyebrow: "" }];
const p = (html, extra = {}) => ["text", { html, align: "left", size: "md", panel: false, ...extra }];
const btn = (label, url, extra = {}) => ["button", { label, url, align: "center", color: "", variant: "solid", fullWidth: false, ...extra }];
const link = (label, url) => ["button", { label, url, align: "left", color: "", variant: "link", fullWidth: false }];

const STARTERS = [
  {
    key: "welcome",
    name: "Welcome",
    description: "Greets a new subscriber, introduces PAIRO and points to the shop.",
    subject: "Welcome to PAIRO Lifestyle",
    preheader: "Leather jackets made to last, and made to fit. Here is how we work.",
    blocks: [
      logo,
      h("Glad you're here, {{first_name|there}}.", { eyebrow: "Welcome" }),
      p(
        "<p>PAIRO Lifestyle makes leather jackets and outerwear, from ready-to-wear classics to pieces made to your own measurements and design.</p>",
        { align: "center" }
      ),
      btn("Shop the collection", "/shop"),
      ["columns", {
        panel: true,
        left: [h3("Made to fit"), p("<p>Not sure about your size? Our size guide walks you through it.</p>", { size: "sm" }), link("Open the size guide", "/size-chart")],
        right: [h3("Made your way"), p("<p>Want something of your own? Tell us your idea and we will make it.</p>", { size: "sm" }), link("Design a custom jacket", "/custom-jacket")],
      }],
      ["heading", { text: "Featured pieces", level: 2, align: "left", eyebrow: "" }],
      ["products", { source: "featured", count: 2, columns: 2, showPrice: true, buttonLabel: "View product" }],
      p(`<p>Questions about an order or a product? Write to us at ${SUPPORT}.</p>`, { size: "sm", align: "center" }),
      footer,
    ],
  },
  {
    key: "journal-digest",
    name: "Journal digest",
    description: "The latest articles from the blog, pulled in automatically.",
    subject: "New on the PAIRO journal",
    preheader: "Style notes, leather care and stories from the workshop.",
    blocks: [
      logo,
      h("Fresh from the journal", { eyebrow: "The journal" }),
      p("<p>Hi {{first_name|there}}, here are our latest articles: style notes, leather care and stories from the workshop.</p>", { align: "center" }),
      ["divider", { style: "accent" }],
      ["blog", { count: 3, category: "", showImages: true, buttonLabel: "Read the article" }],
      btn("Read the journal", "/blog", { variant: "outline" }),
      footer,
    ],
  },
  {
    key: "new-arrivals",
    name: "New arrivals",
    description: "A product spotlight with the newest pieces in the shop.",
    subject: "Just landed at PAIRO",
    preheader: "The newest jackets in the collection.",
    blocks: [
      logo,
      h("Just landed", { eyebrow: "New arrivals" }),
      p("<p>A first look at the newest pieces in the collection.</p>", { align: "center" }),
      ["products", { source: "newest", count: 4, columns: 2, showPrice: true, buttonLabel: "View product" }],
      btn("See the full collection", "/shop"),
      footer,
    ],
  },
  {
    key: "restock",
    name: "Back in stock",
    description: "Tells subscribers that chosen products are available again. Pick the products first.",
    subject: "Back in stock",
    preheader: "Pieces you may have been waiting for are available again.",
    blocks: [
      logo,
      h("Back in stock", { eyebrow: "Restocked" }),
      p("<p>Hi {{first_name|there}}, good news: the pieces below are available to order again.</p>", { align: "center" }),
      ["products", { source: "manual", productIds: [], count: 4, columns: 2, showPrice: true, buttonLabel: "Order now" }],
      btn("Shop the collection", "/shop", { variant: "outline" }),
      footer,
    ],
  },
  {
    key: "offer",
    name: "Offer with coupon",
    description: "A discount code with a clear call to action. Create the code under Coupons first.",
    subject: "A code for your next order",
    preheader: "Use it at checkout. The details are inside.",
    blocks: [
      logo,
      h("A code for your next order", { eyebrow: "For you" }),
      p("<p>Hi {{first_name|there}}, thank you for being part of PAIRO. Here is a code you can use on your next order.</p>", { align: "center" }),
      ["coupon", { code: "YOURCODE", text: "Enter this code at checkout", note: "[Describe the offer and when it ends]" }],
      btn("Shop the collection", "/shop"),
      footer,
    ],
  },
  {
    key: "order-thank-you",
    name: "Thank you for your order",
    description: "Post-purchase thank you: what happens next, tracking and caring for leather.",
    subject: "Thank you for your order",
    preheader: "Here is what happens next with your order.",
    blocks: [
      logo,
      h("Thank you, {{first_name|there}}.", { eyebrow: "Order received" }),
      p("<p>We have your order and are getting it ready. You will get an email with the tracking details as soon as it ships.</p>", { align: "center" }),
      btn("Track your order", "/track-order"),
      ["columns", {
        panel: true,
        left: [h3("Caring for leather"), p("<p>Keep it away from direct heat, hang it on a wide hanger and condition it once or twice a year.</p>", { size: "sm" })],
        right: [h3("Questions?"), p(`<p>Write to ${SUPPORT} and include your order number.</p>`, { size: "sm" })],
      }],
      footer,
    ],
  },
  {
    key: "care-guide",
    name: "Leather care guide",
    description: "A short guide to looking after a leather jacket so it lasts for years.",
    subject: "How to care for your leather jacket",
    preheader: "A few simple habits that keep leather looking its best.",
    blocks: [
      logo,
      h("Caring for your leather", { eyebrow: "Guide" }),
      p("<p>Good leather gets better with age when it is looked after. A few simple habits keep your jacket looking its best for years.</p>"),
      p("<p><strong>1. Hang it well.</strong> Use a wide, padded hanger so the shoulders keep their shape. Avoid plastic covers: leather needs to breathe.</p>", { panel: true, size: "sm" }),
      p("<p><strong>2. Keep it dry.</strong> If it gets wet, blot it with a soft cloth and let it dry at room temperature, away from radiators and direct sun.</p>", { panel: true, size: "sm" }),
      p("<p><strong>3. Condition it.</strong> Once or twice a year, apply a leather conditioner with a soft cloth. Test it on a hidden spot first.</p>", { panel: true, size: "sm" }),
      p("<p><strong>4. Clean marks gently.</strong> Wipe light marks with a damp cloth. For stains, take it to a leather specialist rather than using household cleaners.</p>", { panel: true, size: "sm" }),
      btn("Shop the collection", "/shop", { variant: "outline" }),
      p(`<p>Questions about your jacket? Write to ${SUPPORT}.</p>`, { size: "sm", align: "center" }),
      footer,
    ],
  },
  {
    key: "win-back",
    name: "Win-back",
    description: "Reconnects with past customers by showing what is new, with no pressure.",
    subject: "It has been a while, {{first_name|there}}",
    preheader: "Here is what is new at PAIRO since your last order.",
    blocks: [
      logo,
      h("It has been a while", { eyebrow: "Catching up" }),
      p("<p>Hi {{first_name|there}}, we have added to the collection since your last order. Here are a few of the newest pieces.</p>", { align: "center" }),
      ["products", { source: "newest", count: 3, columns: 3, showPrice: true, buttonLabel: "View" }],
      btn("Shop the collection", "/shop"),
      p(`<p>Would you rather hear from us less often? You can <a href="{{preferences_url}}">change your email preferences</a> at any time.</p>`, { size: "sm", align: "center" }),
      footer,
    ],
  },
  {
    key: "lead-follow-up",
    name: "Lead follow-up",
    description: "For contact-form and enquiry leads: confirms the message arrived and shares useful links.",
    subject: "Thanks for getting in touch",
    preheader: "We have your message. Here are a few useful links in the meantime.",
    blocks: [
      logo,
      h("Thanks for reaching out, {{first_name|there}}.", { eyebrow: "We have your message", level: 2 }),
      p("<p>Thank you for contacting PAIRO Lifestyle. We have received your message and will reply by email.</p><p>In the meantime, these pages answer many common questions.</p>"),
      ["columns", {
        panel: true,
        left: [h3("The collection"), p("<p>Every jacket we make, with sizes and details.</p>", { size: "sm" }), link("Shop the collection", "/shop")],
        right: [h3("Custom jackets"), p("<p>Made to your measurements and your design.</p>", { size: "sm" }), link("Design your own", "/custom-jacket")],
      }],
      p(`<p>If anything is urgent, write to ${SUPPORT}.</p>`, { size: "sm" }),
      footer,
    ],
  },
  {
    key: "plain-letter",
    name: "Plain letter",
    description: "A simple, personal letter: just your logo and your words.",
    subject: "A note from PAIRO Lifestyle",
    preheader: "A short update from our team.",
    design: { radius: 6 },
    blocks: [
      ["logo", { layout: "mark_name", align: "left", size: 36 }],
      p(`<p>Hi {{first_name|there}},</p><p>[Write your message here. Plain, personal emails work well for updates, announcements and thank-you notes.]</p><p>Thank you for being part of PAIRO.</p><p>The PAIRO Lifestyle team<br>${SUPPORT}</p>`),
      footer,
    ],
  },
];

/** [{ key, name, description, subject, preheader, design, blocks }] */
export const STARTER_TEMPLATES = STARTERS.map((s) => ({
  key: s.key,
  name: s.name,
  description: s.description,
  subject: s.subject,
  preheader: s.preheader,
  design: { ...DEFAULT_DESIGN, ...(s.design || {}) },
  blocks: make(s.key, s.blocks),
}));
