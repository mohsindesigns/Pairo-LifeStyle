// Abandoned-cart reminder emails: merge tags, the three starter templates (HTML and visual builder
// versions), the emails created on first load, and the labels the admin list shows.
// Client-safe: no database, no Node APIs (the admin screens import it too).
//
// Copy rules: no invented urgency or numbers (an expiry line only ever comes from a real code's end
// date). Everything here is a starting point the store owner can edit.

import { defaultProps } from "@/components/admin/marketing/builder/blocks";
import { formatPriceFixed } from "@/lib/money";

export const MERGE_TAGS = [
  { tag: "{{first_name|there}}", meaning: "Shopper’s first name, or “there” if unknown" },
  { tag: "{{cart_items}}", meaning: "Table of items: picture, name, size / colour, qty, price" },
  { tag: "{{cart_total}}", meaning: "Cart subtotal, e.g. $207.00" },
  { tag: "{{discount_code}}", meaning: "This shopper’s code, e.g. SARAH15" },
  { tag: "{{discount_label}}", meaning: "What the code gives, e.g. “15% off”" },
  { tag: "{{discount_expires}}", meaning: "When the code stops working, e.g. “in 48 hours”" },
  { tag: "{{checkout_link}}", meaning: "Back to checkout with the cart restored, on any device" },
  { tag: "{{store_name}}", meaning: "PAIRO Lifestyle" },
  { tag: "{{store_address}}", meaning: "Your business address (required by US law)" },
  { tag: "{{unsubscribe_link}}", meaning: "Stops reminder emails to this address (required)" },
];

/** True when HTML content carries the required unsubscribe tag. */
export function hasUnsubscribeTag(html) {
  return /\{\{\s*unsubscribe_(link|url)\s*\}\}/i.test(String(html || ""));
}

export const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 };

export function delayMinutes(delay) {
  const v = Number(delay?.value);
  const unit = UNIT_MINUTES[delay?.unit] ? delay.unit : "hours";
  return Math.max(0, Number.isFinite(v) ? v : 0) * UNIT_MINUTES[unit];
}

const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? "" : "s"}`;

/** "1 hour", "24 hours", "3 days". */
export function delayText(delay) {
  const v = Number(delay?.value) || 0;
  const unit = UNIT_MINUTES[delay?.unit] ? delay.unit : "hours";
  return plural(v, unit.replace(/s$/, ""));
}

// "$207.00" (USD, as before) or "Rs 39,200". `currency` is the store currency.
export function money(n, currency = "USD") {
  return formatPriceFixed(Number(n) || 0, currency);
}

/** What a personal code gives: "15% off", "$10.00 off". */
export function personalOfferLabel(personal, currency = "USD") {
  const p = personal || {};
  if (p.type === "fixed") return `${money(p.amount, currency)} off`;
  return `${Number(p.amount) || 0}% off`;
}

/** What a Discount (coupon) gives. */
export function couponOfferLabel(coupon, currency = "USD") {
  if (!coupon) return "";
  if (coupon.type === "percentage") return `${Number(coupon.value) || 0}% off`;
  return `${money(coupon.value, currency)} off`;
}

/**
 * The "Discount" column of the list. `earlierPersonal` = an email earlier in the sequence also makes
 * a personal code, so this one (with "reuse" ticked) sends that same code.
 */
export function discountSummary(reminder, { earlierPersonal = false, coupon = null, currency = "USD" } = {}) {
  const d = reminder?.discount || {};
  if (d.mode === "personal") {
    if (d.personal?.reuseEarlier && earlierPersonal) return "Same code as the earlier email";
    const p = d.personal || {};
    const what = p.type === "fixed" ? `${money(p.amount, currency)}` : `${Number(p.amount) || 0}%`;
    return `${what} personal code, valid ${plural(Number(p.expiresHours) || 0, "hour")}`;
  }
  if (d.mode === "coupon") return coupon ? `Coupon ${coupon.code} (${couponOfferLabel(coupon, currency)})` : "Coupon (not found)";
  return "None";
}

// ── starter content ────────────────────────────────────────────────────────────────────────────
// Pairo's look: warm cream page, white card, leather-brown ink and buttons, tan accents (the same
// palette as the store's other emails in src/lib/email.js).

const INK = "#4A2E1D";
const ACCENT = "#B98A4E";
const PAGE = "#F3EFE7";
const SURFACE = "#F6F2EA";
const LINE = "#E3DACB";
const MUTED = "#6F655B";
const SAVED = "Your cart is saved. Sizes and colours are kept just as you chose them.";

function htmlShell({ heading, intro, discountBox = false, lastChance = false }) {
  const box = discountBox
    ? `
          <tr><td style="padding:22px 0 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${INK};border-radius:14px;">
              <tr><td align="center" style="padding:22px 20px 6px;color:${ACCENT};font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${lastChance ? "Your code is still active" : "Exclusive for you"}</td></tr>
              <tr><td align="center" style="padding:0 20px;color:#ffffff;font-size:40px;font-weight:800;line-height:1.1;">{{discount_label}}</td></tr>
              <tr><td align="center" style="padding:14px 20px 8px;">
                <span style="display:inline-block;background:#ffffff;border:2px dashed ${ACCENT};border-radius:8px;padding:10px 24px;font-family:'Courier New',monospace;font-size:20px;font-weight:800;letter-spacing:3px;color:${INK};">{{discount_code}}</span>
              </td></tr>
              <tr><td align="center" style="padding:0 20px 22px;color:rgba(255,255,255,0.8);font-size:13px;line-height:1.5;">${lastChance ? "Ends" : "Expires"} {{discount_expires}} &middot; applied for you when you use the button below</td></tr>
            </table>
          </td></tr>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{store_name}}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};font-family:Arial,Helvetica,sans-serif;color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;">
      <tr><td align="center" style="padding:26px 28px 6px;font-size:18px;font-weight:800;letter-spacing:5px;text-transform:uppercase;color:${INK};">{{store_name}}</td></tr>
      <tr><td style="padding:18px 28px 28px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" style="padding:0 0 12px;"><h1 style="margin:0;font-size:28px;line-height:1.2;color:${INK};">${heading}</h1></td></tr>
          <tr><td align="center" style="padding:0 0 20px;font-size:16px;line-height:1.55;color:${MUTED};">${intro}</td></tr>
          <tr><td style="background:${SURFACE};border:1px solid ${LINE};border-radius:12px;padding:0 14px;">{{cart_items}}</td></tr>${box}
          <tr><td style="padding:24px 0 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background:${INK};border-radius:12px;">
              <a href="{{checkout_link}}" style="display:block;padding:18px 24px;font-size:15px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#ffffff;text-decoration:none;">Complete my order &rarr;</a>
            </td></tr></table>
          </td></tr>
          <tr><td align="center" style="padding:16px 0 0;font-size:13px;line-height:1.5;color:${MUTED};">${SAVED}</td></tr>
        </table>
      </td></tr>
      <tr><td align="center" style="border-top:1px solid ${LINE};padding:18px 28px 22px;font-size:12px;line-height:1.6;color:${MUTED};">
        You're receiving this because you started a checkout at {{store_name}} with this email address.<br>
        {{store_address}}<br>
        <a href="{{unsubscribe_link}}" style="color:${MUTED};text-decoration:underline;">Unsubscribe from cart reminders</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>
`;
}

function visualBlocks(key, list) {
  return [...list, ["footer", {}]].map(([type, props = {}], i) => ({ id: `${key}-${i + 1}`, type, props: { ...defaultProps(type), ...props } }));
}

const logo = ["logo", { layout: "mark_name", align: "center", size: 40 }];
const heading = (text) => ["heading", { text, level: 1, align: "center", eyebrow: "" }];
const text = (html, extra = {}) => ["text", { html, align: "left", size: "md", panel: false, ...extra }];
const button = ["button", { label: "Complete my order", url: "{{checkout_link}}", align: "center", color: "", variant: "solid", fullWidth: true }];
const items = text("<p>{{cart_items}}</p>");
const notes = text(`<p>${SAVED}</p>`, { size: "sm", align: "center" });

export const STARTERS = [
  {
    key: "simple",
    name: "Simple reminder",
    description: "Cart items and a checkout button.",
    subject: "You left something in your cart",
    preheader: "We saved it for you. Pick up right where you left off.",
    html: htmlShell({
      heading: "Your next favourite jacket is waiting.",
      intro: "Hi {{first_name|there}}, you left it in your cart, so we saved it for you.",
    }),
    blocks: visualBlocks("simple", [
      logo,
      heading("Your next favourite jacket is waiting."),
      text("<p>Hi {{first_name|there}}, you left it in your cart, so we saved it for you. Pick up right where you left off.</p>", { align: "center" }),
      items,
      button,
      notes,
    ]),
  },
  {
    key: "discount",
    name: "Reminder with discount",
    description: "Adds the code box and expiry.",
    subject: "Your cart is waiting, with {{discount_label}} for you",
    preheader: "Your personal code is applied for you at checkout.",
    html: htmlShell({
      heading: "Your next favourite jacket is waiting.",
      intro: "Hi {{first_name|there}}, you left it in your cart. We saved it, and added {{discount_label}} to help you decide.",
      discountBox: true,
    }),
    blocks: visualBlocks("discount", [
      logo,
      heading("Your next favourite jacket is waiting."),
      text("<p>Hi {{first_name|there}}, you left it in your cart. We saved it, and added {{discount_label}} to help you decide.</p>", { align: "center" }),
      items,
      ["coupon", { code: "{{discount_code}}", text: "{{discount_label}} with your personal code", note: "Expires {{discount_expires}} · applied for you when you use the button below" }],
      button,
      notes,
    ]),
  },
  {
    key: "last_chance",
    name: "Last nudge",
    description: "A short final reminder; the code is still active.",
    subject: "Still thinking it over?",
    preheader: "Your cart is still saved, and your {{discount_label}} code ends {{discount_expires}}.",
    html: htmlShell({
      heading: "Still thinking it over?",
      intro: "Hi {{first_name|there}}, your cart is still saved. This is our last nudge: your code ends {{discount_expires}}.",
      discountBox: true,
      lastChance: true,
    }),
    blocks: visualBlocks("last", [
      logo,
      heading("Still thinking it over?"),
      text("<p>Hi {{first_name|there}}, your cart is still saved. This is our last nudge: your code ends {{discount_expires}}. After that, your cart stays saved at the regular price.</p>", { align: "center" }),
      ["coupon", { code: "{{discount_code}}", text: "{{discount_label}} with your code", note: "Ends {{discount_expires}} · applied for you when you use the button below" }],
      items,
      button,
      notes,
    ]),
  },
];

export function starterByKey(key) {
  return STARTERS.find((s) => s.key === key) || null;
}

// Pairo's emails before this sequence existed: a personal 15% code valid 48 hours, sent once the
// checkout went quiet, then one reminder 24 hours later with the same code.
const PERSONAL_15 = { type: "percent", amount: 15, expiresHours: 48, minOrder: 0, reuseEarlier: true };

/** The emails created the first time the Reminder emails screen loads: the same two emails Pairo already sent, plus one spare. */
export const SEED_REMINDERS = [
  {
    seedKey: "seed-first",
    name: "Your cart is waiting, with 15% off",
    active: true,
    delay: { value: 0, unit: "minutes" },
    cartTotal: { op: "at_least", amount: null },
    products: { mode: "any", productIds: [], categoryIds: [] },
    discount: { mode: "personal", personal: PERSONAL_15, couponId: null },
    subject: "Your cart is waiting, with {{discount_label}} for you",
    preheader: "Your personal code is applied for you at checkout.",
    contentMode: "html",
    starter: "discount",
  },
  {
    seedKey: "seed-24h",
    name: "Still thinking it over? (24 hours later)",
    active: true,
    delay: { value: 24, unit: "hours" },
    cartTotal: { op: "at_least", amount: null },
    products: { mode: "any", productIds: [], categoryIds: [] },
    discount: { mode: "personal", personal: PERSONAL_15, couponId: null },
    subject: "Still thinking it over?",
    preheader: "Your cart is still saved, and your {{discount_label}} code ends {{discount_expires}}.",
    contentMode: "html",
    starter: "last_chance",
  },
  {
    seedKey: "seed-simple",
    name: "Reminder without a discount",
    active: false,
    delay: { value: 3, unit: "days" },
    cartTotal: { op: "at_least", amount: null },
    products: { mode: "any", productIds: [], categoryIds: [] },
    discount: { mode: "none", personal: { ...PERSONAL_15 }, couponId: null },
    subject: "You left something in your cart",
    preheader: "We saved it for you. Pick up right where you left off.",
    contentMode: "visual",
    starter: "simple",
  },
];

/** A seed definition -> the CartReminder document to insert (both content versions filled in). */
export function seedDocument(seed) {
  const s = starterByKey(seed.starter);
  const { starter, ...rest } = seed;
  void starter;
  return { ...rest, html: s.html, blocks: s.blocks, design: {} };
}

/** Defaults for "Add New Email". */
export function blankReminder() {
  const s = starterByKey("simple");
  return {
    name: "",
    active: false,
    delay: { value: 24, unit: "hours" },
    cartTotal: { op: "at_least", amount: null },
    products: { mode: "any", productIds: [], categoryIds: [] },
    discount: { mode: "none", personal: { ...PERSONAL_15 }, couponId: null },
    subject: s.subject,
    preheader: s.preheader,
    contentMode: "visual",
    blocks: s.blocks,
    design: {},
    html: s.html,
  };
}
