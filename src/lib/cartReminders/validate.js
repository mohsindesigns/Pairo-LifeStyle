import mongoose from "mongoose";
import { normalizeBlocks } from "@/components/admin/marketing/builder/blocks";

// Cleans a reminder email sent by the admin editor. Throws an Error with status 400 on bad input.
// HTML code is stored exactly as written (it is never run in the admin: previews use a sandboxed
// iframe without scripts).

const MAX_HTML = 290 * 1024;

function bad(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

const ids = (list) => (Array.isArray(list) ? list : []).map(String).filter((v) => mongoose.Types.ObjectId.isValid(v) && /^[a-f0-9]{24}$/i.test(v)).slice(0, 200);
const num = (v, { min = 0, max = 1e6, label, allowEmpty = false } = {}) => {
  if (allowEmpty && (v === "" || v === null || v === undefined)) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label} must be a number from ${min} to ${max}.`);
  return Math.round(n * 100) / 100;
};

export function cleanReminder(body) {
  if (!body || typeof body !== "object") throw bad("Invalid email.");
  const name = String(body.name || "").trim().slice(0, 200);
  if (!name) throw bad("Give the email a name.");
  const unit = ["minutes", "hours", "days"].includes(body.delay?.unit) ? body.delay.unit : "hours";
  const delayValue = num(body.delay?.value, { min: 0, max: unit === "minutes" ? 525600 : unit === "hours" ? 8760 : 365, label: "The delay" });
  const op = body.cartTotal?.op === "at_most" ? "at_most" : "at_least";
  const amount = num(body.cartTotal?.amount, { min: 0, max: 1e6, label: "The cart total", allowEmpty: true });
  const pmode = ["any", "products", "categories"].includes(body.products?.mode) ? body.products.mode : "any";
  const productIds = ids(body.products?.productIds);
  const categoryIds = ids(body.products?.categoryIds);
  if (pmode === "products" && !productIds.length) throw bad("Choose at least one product, or set “Products in cart” to Any product.");
  if (pmode === "categories" && !categoryIds.length) throw bad("Choose at least one category, or set “Products in cart” to Any product.");

  const dmode = ["none", "personal", "coupon"].includes(body.discount?.mode) ? body.discount.mode : "none";
  const p = body.discount?.personal || {};
  const ptype = ["percent", "fixed"].includes(p.type) ? p.type : "percent";
  const personal = {
    type: ptype,
    amount: num(p.amount, { min: 0, max: ptype === "percent" ? 100 : 100000, label: "The discount" }),
    expiresHours: Math.round(num(p.expiresHours, { min: 1, max: 8760, label: "“Code expires”" })),
    minOrder: num(p.minOrder || 0, { min: 0, max: 1e6, label: "The minimum order" }),
    reuseEarlier: Boolean(p.reuseEarlier),
  };
  if (dmode === "personal" && !(personal.amount > 0)) throw bad("Enter the discount amount.");
  const couponId = ids([body.discount?.couponId])[0] || null;
  if (dmode === "coupon" && !couponId) throw bad("Choose a coupon, or pick another discount option.");

  const contentMode = body.contentMode === "html" ? "html" : "visual";
  const html = typeof body.html === "string" ? body.html : "";
  if (Buffer.byteLength(html, "utf8") > MAX_HTML) throw bad("The HTML is larger than 290 KB.");
  const blocks = normalizeBlocks(Array.isArray(body.blocks) ? body.blocks : []);
  const subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  if (!subject) throw bad("Add a subject.");
  if (contentMode === "html" && !html.trim()) throw bad("The HTML code is empty.");

  return {
    name,
    active: Boolean(body.active),
    delay: { value: delayValue, unit },
    cartTotal: { op, amount },
    products: { mode: pmode, productIds, categoryIds },
    discount: { mode: dmode, personal, couponId: dmode === "coupon" ? couponId : null },
    subject,
    preheader: String(body.preheader || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300),
    contentMode,
    html,
    blocks,
    design: body.design && typeof body.design === "object" && !Array.isArray(body.design) ? body.design : {},
  };
}
