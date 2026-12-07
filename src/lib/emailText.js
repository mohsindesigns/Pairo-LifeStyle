// The wording of the customer emails that staff can change (Settings > Emails): each email's
// subject, heading and intro line. Saved in SiteConfig.emailText as { [key]: { subject, heading,
// intro } }; an empty or missing field uses the default here, which is the wording the email has
// always had. Placeholders such as {name} and {orderNumber} are filled in per email, and **text**
// in the intro is shown in bold. Pure functions only: src/lib/email.js loads the saved wording.

import { escapeHtml } from "./sanitize";

export const EMAIL_TEXT_FIELDS = ["subject", "heading", "intro"];

// What each placeholder becomes, for the hints on Settings > Emails.
export const EMAIL_VAR_HELP = {
  name: "the customer's first name",
  orderNumber: "the order number",
  carrier: "the carrier, e.g. DHL",
  withCarrier: "\" with DHL\" when there is a carrier, otherwise nothing",
  product: "the product name",
  date: "the date the request was sent",
  value: "the discount, e.g. 15% off",
  percent: "the discount percent",
  store: "the store name",
};

export const EMAIL_TEXTS = [
  {
    key: "orderConfirmation",
    title: "Order confirmation",
    when: "Sent when a customer places an order.",
    vars: ["name", "orderNumber", "store"],
    defaults: {
      subject: "Order Confirmed: #{orderNumber}",
      heading: "Thank You For Your Order",
      intro: "Hi {name}, your order **#{orderNumber}** has been confirmed and is being prepared for dispatch.",
    },
  },
  {
    key: "shipment",
    title: "Order shipped",
    when: "Sent from Edit order > Shipment tracking with the tracking details.",
    vars: ["name", "orderNumber", "carrier", "withCarrier", "store"],
    defaults: {
      subject: "Your order #{orderNumber} has shipped",
      heading: "Your Order Is On Its Way",
      intro: "Hi {name}, your order **#{orderNumber}** has shipped{withCarrier}. Here are the tracking details.",
    },
  },
  {
    key: "invoice",
    title: "Order invoice",
    when: "Sent from Edit order > Send invoice.",
    vars: ["name", "orderNumber", "store"],
    defaults: { subject: "Invoice — Order #{orderNumber}", heading: "Your Invoice", intro: "" },
  },
  {
    key: "refundReceipt",
    title: "Refund receipt",
    when: "Sent when a refund is completed.",
    vars: ["name", "orderNumber", "store"],
    defaults: { subject: "Refund receipt — Order #{orderNumber}", heading: "Your refund is on its way", intro: "" },
  },
  {
    key: "customOrderConfirmation",
    title: "Custom order request received",
    when: "Sent when a customer submits a custom design order.",
    vars: ["name", "orderNumber", "product", "date", "store"],
    defaults: {
      subject: "PAIRO Bespoke Design Request Received: #{orderNumber}",
      heading: "Thank You, {name}!",
      intro: "We've received your custom design request for **{product}**. Your request ID is **#{orderNumber}**, submitted on {date}.",
    },
  },
  {
    key: "paymentLink",
    title: "Custom order payment link",
    when: "Sent from Edit order > Payment & invoice.",
    vars: ["name", "orderNumber", "product", "store"],
    defaults: {
      subject: "Complete Your Payment — Order #{orderNumber}",
      heading: "Hi {name}, Your Jacket Is Ready To Order!",
      intro: "Your bespoke **{product}** has been finalized. Please complete your payment below to confirm and begin production of order **#{orderNumber}**.",
    },
  },
  {
    key: "customJacketConfirmation",
    title: "Custom jacket inquiry received",
    when: "Sent when a customer sends the custom jacket form.",
    vars: ["name", "store"],
    defaults: {
      subject: "Your Custom Jacket Inquiry — We'll Be In Touch!",
      heading: "Thank You, {name}!",
      intro: "We've received your custom jacket inquiry and are thrilled to help you create something truly special. Our expert team will review your specifications and contact you within **24 hours**.",
    },
  },
  {
    key: "verification",
    title: "Account email verification",
    when: "Sent when a customer creates an account.",
    vars: ["name", "store"],
    defaults: {
      subject: "Verify your email — {store}",
      heading: "Verify Your Email",
      intro: "Hi {name}, welcome to {store}. Please verify your email address to activate your account and start shopping.",
    },
  },
  {
    key: "passwordReset",
    title: "Password reset",
    when: "Sent when a customer asks to reset their password.",
    vars: ["name", "store"],
    defaults: {
      subject: "Reset your password — PAIRO Lifestyle",
      heading: "Reset Your Password",
      intro: "Hi {name}, we received a request to reset the password for your PAIRO account. This link expires in **1 hour**.",
    },
  },
  {
    key: "questionReceived",
    title: "Product question received",
    when: "Sent when a customer asks a question on a product.",
    vars: ["name", "product", "store"],
    defaults: { subject: "We have received your question regarding {product}", heading: "We’ve Received Your Question", intro: "" },
  },
  {
    key: "questionAnswered",
    title: "Product question answered",
    when: "Sent when staff answer a product question.",
    vars: ["name", "product", "store"],
    defaults: { subject: "Answered: Your question regarding {product}", heading: "Your Question Has Been Answered", intro: "" },
  },
  {
    key: "couponAssigned",
    title: "Personal discount code",
    when: "Sent when a coupon is given to a specific customer.",
    vars: ["value", "store"],
    defaults: {
      subject: "A discount code just for you — {value}",
      heading: "You’ve Got A Discount Code",
      intro: "Hi there, we've set aside a special discount code just for you at {store}.",
    },
  },
  {
    key: "reviewReward",
    title: "Video review thank-you",
    when: "Sent with a discount code when a customer's video review is published.",
    vars: ["name", "percent", "store"],
    defaults: {
      subject: "Thank you! Here is {percent}% off your next order",
      heading: "Thanks For Your Video Review",
      intro: "Hi {name}, your video review is now live on {store}. It means a lot to us and helps other shoppers.",
    },
  },
];

export const EMAIL_TEXT_BY_KEY = Object.fromEntries(EMAIL_TEXTS.map((e) => [e.key, e]));

const MAX = { subject: 200, heading: 200, intro: 1500 };

/** The saved wording cleaned for storage: known emails and fields only, trimmed strings. */
export function cleanEmailText(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const e of EMAIL_TEXTS) {
    const saved = input[e.key];
    if (!saved || typeof saved !== "object") continue;
    const row = {};
    for (const f of EMAIL_TEXT_FIELDS) {
      if (typeof saved[f] === "string" && saved[f].trim()) row[f] = saved[f].replace(/\r\n/g, "\n").trim().slice(0, MAX[f]);
    }
    if (Object.keys(row).length) out[e.key] = row;
  }
  return out;
}

const fill = (template, vars, esc) =>
  String(template || "").replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : esc(String(vars[k]))));

/**
 * The wording for one email: { subject (plain text), heading (HTML), intro (HTML) }, the saved
 * text where there is some, else the default, with the placeholders filled in.
 */
export function resolveEmailText(saved, key, vars = {}) {
  const def = EMAIL_TEXT_BY_KEY[key];
  if (!def) throw new Error(`Unknown email: ${key}`);
  const row = (saved && typeof saved === "object" && saved[key]) || {};
  const pick = (f) => (typeof row[f] === "string" && row[f].trim() ? row[f] : def.defaults[f] || "");
  const asHtml = (text) =>
    fill(escapeHtml(text), vars, escapeHtml)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br/>");
  return {
    subject: fill(pick("subject"), vars, (s) => s).replace(/\s+/g, " ").trim(),
    heading: asHtml(pick("heading")),
    intro: asHtml(pick("intro")),
  };
}
