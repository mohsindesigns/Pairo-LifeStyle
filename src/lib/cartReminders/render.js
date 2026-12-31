import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import Product from "@/models/Product";
import { renderEmail } from "@/lib/marketing/render";
import { marketingBaseUrl } from "@/lib/marketing/tokens";
import { escapeHtmlValue } from "@/lib/marketing/merge";
import { resolveAuthoritativePrice, resolveVariantForItem } from "@/lib/productPricing";
import { isSoldOut } from "@/lib/stock";
import { issueRecoveryToken } from "@/lib/abandonedCartRecovery";
import { hasUnsubscribeTag, money } from "./content";

// Turns a reminder email + a cart into the final subject / preheader / HTML: current product
// prices, the items table, the discount, the restore-cart link. {{unsubscribe_link}} becomes the
// marketing pipeline's {{unsubscribe_url}}, replaced per message by personalize() in
// src/lib/marketing/merge.js when the EmailMessage is delivered.

const PRODUCT_FIELDS = "name slug price compareAtPrice images image categories productType attributes variantCombinations status isDeleted sku stock manageStock corporateGifting.enabled";
const TINTS = ["#f1ece4", "#e9e6e1", "#efe9df", "#e6e2da"];

// ── restore-cart link ──────────────────────────────────────────────────────────────────────────

/**
 * The {{checkout_link}}: Pairo's cross-device recovery link (/checkout?recover=<token>, see
 * src/lib/abandonedCartRecovery.js). Refills the bag on any device or browser and applies the
 * cart's latest reminder code. Only the hash of the token is stored on the cart.
 */
export async function restoreCartUrl(cartId) {
  const { token } = await issueRecoveryToken(cartId);
  return `${marketingBaseUrl()}/checkout?recover=${encodeURIComponent(token)}`;
}

// ── cart lines at today's prices ───────────────────────────────────────────────────────────────

/** "Size M · Color Black" from the line's chosen options. */
function optionsText(item) {
  const o = item?.selectedOptions && typeof item.selectedOptions === "object" ? item.selectedOptions : {};
  return Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k} ${v}`)
    .join(" · ");
}

function shortCode(name) {
  const first = String(name || "").trim().split(/[\s-]+/)[0] || "";
  return first.replace(/[^A-Za-z0-9+]/g, "").slice(0, 4).toUpperCase() || "•";
}

// The first usable picture as a full web address: our own are stored as "/uploads/...", which an inbox can't open.
// ?em=1 lets webmail apps past the hotlink guard in src/middleware.js.
function firstWebImage(...list) {
  for (const s of list.flat()) {
    const src = typeof s === "string" ? s.trim() : "";
    if (!/^(https?:\/\/|\/(?!\/))/i.test(src)) continue;
    try {
      const base = new URL(marketingBaseUrl());
      const url = new URL(src, base);
      if (url.origin === base.origin && url.pathname.startsWith("/uploads/")) url.searchParams.set("em", "1");
      return url.href;
    } catch { /* not an address: try the next picture */ }
  }
  return "";
}

/**
 * The cart's items that can still be bought (product exists, published, options still valid), at
 * today's prices. Items whose product is gone or sold out are left out. Made-to-measure / gifting lines keep
 * the price they had in the cart (their measurements or picks are not stored, so they cannot be
 * re-priced), and are marked custom.
 * @returns {Promise<Array<{ product, productId, name, size, quantity, unitPrice, lineTotal, image, selectedOptions, custom }>>}
 */
export async function loadCartLines(cart) {
  await dbConnect();
  const items = Array.isArray(cart?.items) ? cart.items : [];
  const ids = [...new Set(items.map((i) => String(i.productId || "")).filter((id) => mongoose.Types.ObjectId.isValid(id) && /^[a-f0-9]{24}$/i.test(id)))];
  if (!ids.length) return [];
  const products = await Product.find({ _id: { $in: ids }, status: "Published", isDeleted: { $ne: true } }).select(PRODUCT_FIELDS).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const lines = [];
  for (const item of items) {
    const product = byId.get(String(item.productId || ""));
    if (!product) continue;
    const quantity = Math.max(1, Math.min(99, Math.round(Number(item.quantity) || 1)));
    const lineItem = { selectedOptions: item.selectedOptions || {} };
    const custom = Boolean(item.custom || product.productType === "gifting" || product.corporateGifting?.enabled);
    // A variable product's line must still match a real variant (that is where its price lives).
    const variant = product.variantCombinations?.length ? resolveVariantForItem(product, lineItem) : null;
    if (product.variantCombinations?.length && !variant && !custom) continue;
    // Sold out (the product, or the shopper's variant): the restore link would leave it out too.
    if (!custom && product.manageStock !== false && (variant ? !(Number(variant.stock) > 0) : isSoldOut(product))) continue;
    const unitPrice = custom && Number.isFinite(Number(item.price)) ? Number(item.price) : Number(resolveAuthoritativePrice(product, lineItem));
    if (!Number.isFinite(unitPrice)) continue;
    lines.push({
      product,
      productId: String(product._id),
      name: product.name || item.name || "Product",
      size: [optionsText(item), custom ? "Custom" : ""].filter(Boolean).join(" · "),
      custom,
      quantity,
      unitPrice,
      lineTotal: Math.round(unitPrice * quantity * 100) / 100,
      image: firstWebImage(variant?.image, item.image, product.images || [], product.image),
      selectedOptions: item.selectedOptions || null,
    });
  }
  return lines;
}

export function linesTotal(lines) {
  return Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
}

/** The {{cart_items}} table (email-safe HTML, inline styles). savings: from cartSavings() in ./pricing.js, or null. */
export function cartItemsHtml(lines, savings = null, currency = "USD") {
  const rows = lines.map((l, i) => {
    const thumb = l.image
      ? `<img src="${escapeHtmlValue(l.image)}" width="52" alt="" style="display:block;width:52px;height:auto;border-radius:8px;border:0;">`
      : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="52" height="52" align="center" valign="middle" style="width:52px;height:52px;border-radius:8px;background:${TINTS[i % TINTS.length]};font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;color:#4A2E1D;">${escapeHtmlValue(shortCode(l.name))}</td></tr></table>`;
    const detail = [l.size ? escapeHtmlValue(l.size).replace(/ · /g, " &middot; ") : "", `Qty ${l.quantity}`].filter(Boolean).join(" &middot; ");
    return `<tr><td width="64" style="padding:14px 0;border-top:1px solid #E3DACB;width:64px;vertical-align:middle;">${thumb}</td><td style="padding:14px 8px;border-top:1px solid #E3DACB;vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#4A2E1D;"><div style="font-weight:700;">${escapeHtmlValue(l.name)}</div><div style="color:#6F655B;font-size:13px;margin-top:3px;">${detail}</div></td><td align="right" style="padding:14px 0;border-top:1px solid #E3DACB;vertical-align:middle;text-align:right;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#4A2E1D;white-space:nowrap;">${money(l.lineTotal, currency)}</td></tr>`;
  });
  rows.push(`<tr><td style="border-top:1px solid #4A2E1D;"></td><td style="padding:14px 8px;border-top:1px solid #4A2E1D;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#4A2E1D;">Subtotal</td><td align="right" style="padding:14px 0;border-top:1px solid #4A2E1D;text-align:right;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#4A2E1D;white-space:nowrap;">${money(linesTotal(lines), currency)}</td></tr>`);
  if (savings) {
    const font = "font-family:Arial,Helvetica,sans-serif;";
    for (const r of savings.rows) {
      rows.push(`<tr><td></td><td style="padding:0 8px 10px;${font}font-size:14px;color:#9A5B2B;">${escapeHtmlValue(r.label)}</td><td align="right" style="padding:0 0 10px;text-align:right;${font}font-size:14px;font-weight:700;color:#9A5B2B;white-space:nowrap;">-${money(r.amount, currency)}</td></tr>`);
    }
    rows.push(`<tr><td style="border-top:1px solid #E3DACB;"></td><td style="padding:14px 8px;border-top:1px solid #E3DACB;${font}font-size:17px;font-weight:700;color:#4A2E1D;">Your price</td><td align="right" style="padding:14px 0;border-top:1px solid #E3DACB;text-align:right;${font}font-size:17px;font-weight:700;color:#4A2E1D;white-space:nowrap;">${money(savings.total, currency)}</td></tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${rows.join("")}</table>`;
}

/** "in 48 hours", "in 30 minutes", "on Dec 4". */
export function expiresText(expiresAt, now = new Date()) {
  if (!expiresAt) return "";
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (!Number.isFinite(ms)) return "";
  if (ms <= 60_000) return "now";
  if (ms < 90 * 60_000) return `in ${Math.max(1, Math.round(ms / 60_000))} minutes`;
  const hours = Math.round(ms / 3_600_000);
  if (hours <= 72) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `on ${new Date(expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}`;
}

// ── merge tags ─────────────────────────────────────────────────────────────────────────────────

/**
 * Replaces the cart reminder merge tags. `tags` values are plain text (escaped here), except
 * cart_items (HTML). Unknown tags are left for personalize(). A tag alone in a paragraph, like the
 * visual builder's <p>{{cart_items}}</p>, is unwrapped so the table is not inside a <p>.
 */
export function applyCartTags(html, tags, { escape = true } = {}) {
  if (typeof html !== "string" || !html.includes("{{")) return html;
  let out = html;
  if (escape && tags.cart_items != null) {
    out = out.replace(/<p\b[^>]*>\s*\{\{\s*cart_items\s*\}\}\s*<\/p>/gi, () => tags.cart_items);
  }
  return out.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (whole, rawName, fallback) => {
    const name = rawName.toLowerCase();
    if (name === "unsubscribe_link") return "{{unsubscribe_url}}";
    if (!Object.prototype.hasOwnProperty.call(tags, name)) return whole;
    if (name === "cart_items") return escape ? tags.cart_items : tags.cart_items_text || "";
    let v = tags[name];
    if (v === "" || v == null) v = (fallback ?? "").trim();
    return escape ? escapeHtmlValue(v) : String(v);
  });
}

function preheaderHtml(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtmlValue(t)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>`;
}

/** The email's HTML before the cart merge tags: visual builder output or the HTML code as written. */
export async function baseHtml(reminder, { settings, preheader } = {}) {
  if (reminder.contentMode === "html") {
    const html = String(reminder.html || "");
    const ph = preheaderHtml(preheader ?? reminder.preheader);
    if (!ph) return html;
    return /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, (m) => `${m}\n${ph}`) : ph + html;
  }
  const { html } = await renderEmail({
    blocks: reminder.blocks || [],
    design: reminder.design || {},
    subject: reminder.subject || "",
    preheader: preheader ?? reminder.preheader ?? "",
    settings,
  });
  return html;
}

/** Whether this reminder may be sent at all (an HTML email needs {{unsubscribe_link}}). */
export function isSendable(reminder) {
  if (reminder.contentMode === "html") return hasUnsubscribeTag(reminder.html);
  return Array.isArray(reminder.blocks);
}

/**
 * The tag values for one cart.
 * @param {{ cart, lines, discount: { code, label, expiresAt } | null, savings, settings, checkoutUrl, now }} o
 */
// `currency`: the store currency (getStoreCurrency()); USD when left out.
export function buildTags({ cart, lines, discount, savings = null, settings, checkoutUrl, now = new Date(), currency = "USD" }) {
  const m = (n) => money(n, currency);
  const fullName = String(cart?.shippingAddress?.fullName || "").trim();
  const firstName = String(cart?.contact?.firstName || "").trim() || fullName.split(/\s+/)[0] || "";
  return {
    first_name: firstName,
    cart_items: cartItemsHtml(lines, savings, currency),
    cart_items_text: lines.map((l) => `${l.name}${l.size ? ` (${l.size})` : ""} x ${l.quantity}: ${m(l.lineTotal)}`).join("\n") + `\nSubtotal: ${m(linesTotal(lines))}` + (savings ? savings.rows.map((r) => `\n${r.label}: -${m(r.amount)}`).join("") + `\nYour price: ${m(savings.total)}` : ""),
    cart_total: m(linesTotal(lines)),
    discount_code: discount?.code || "",
    discount_label: discount?.label || "",
    discount_expires: discount?.expiresAt ? expiresText(discount.expiresAt, now) : "",
    checkout_link: checkoutUrl,
    store_name: String(settings?.fromName || "").trim() || "PAIRO Lifestyle",
    store_address: String(settings?.physicalAddress || "").trim().replace(/\s*\n\s*/g, ", "),
  };
}

/** Final { subject, preheader, html } for one cart (tags filled, unsubscribe left for delivery). */
export async function renderForCart(reminder, { tags, settings }) {
  const subject = applyCartTags(String(reminder.subject || ""), tags, { escape: false }).replace(/[\r\n]+/g, " ").trim();
  const preheader = applyCartTags(String(reminder.preheader || ""), tags, { escape: false }).trim();
  const html = applyCartTags(await baseHtml(reminder, { settings, preheader }), tags);
  return { subject, preheader, html };
}

// ── sample data (preview and test sends) ───────────────────────────────────────────────────────

/** Two published products as a sample cart (preview and test sends). */
export async function sampleCart() {
  await dbConnect();
  const products = await Product.find({ status: "Published", isDeleted: { $ne: true } }).select(PRODUCT_FIELDS).sort({ createdAt: 1 }).limit(2).lean();
  const items = products.map((p, i) => {
    const v = (p.variantCombinations || [])[0];
    // The first variant's options, by attribute name (variant titles are "M / Black").
    const parts = v ? String(v.title || "").split(" / ") : [];
    const opts = Object.fromEntries((p.attributes || []).map((a, k) => [a.name, parts[k]]).filter(([, val]) => val));
    return {
      productId: p._id,
      name: p.name,
      quantity: i === 0 ? 2 : 1,
      selectedOptions: Object.keys(opts).length ? opts : null,
    };
  });
  return {
    _id: new mongoose.Types.ObjectId(),
    items,
    contact: { firstName: "Sarah", email: "sarah.m@example.com" },
    shippingAddress: {},
  };
}

/** A sample discount matching the reminder's discount settings. */
export function sampleDiscount(reminder, { coupon = null, now = new Date(), currency = "USD" } = {}) {
  const d = reminder?.discount || {};
  if (d.mode === "personal") {
    const p = d.personal || {};
    const label = p.type === "fixed" ? `${money(p.amount, currency)} off` : `${Number(p.amount) || 0}% off`;
    return { code: p.type === "fixed" ? `SARAH${Number(p.amount) || 0}OFF` : `SARAH${Number(p.amount) || 0}`, label, expiresAt: new Date(now.getTime() + (Number(p.expiresHours) || 48) * 3_600_000) };
  }
  if (d.mode === "coupon" && coupon) {
    const label = coupon.type === "percentage" ? `${Number(coupon.value) || 0}% off` : `${money(coupon.value, currency)} off`;
    return { code: coupon.code, label, expiresAt: coupon.endDate || null };
  }
  return null;
}
