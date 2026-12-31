import { randomInt } from "crypto";
import dbConnect from "@/lib/db";
import Discount from "@/models/Discount";
import { personalCodeBase } from "@/lib/abandonedCartService";
import { personalOfferLabel, couponOfferLabel } from "./content";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

// Discount codes for reminder emails: a personal one-time code (works once, only for the shopper's
// email, until N hours after the email is sent) or an existing coupon.
//
// Personal codes keep Pairo's style: the shopper's first name and the offer, e.g. SARAH15 (15% off)
// or SARAH10OFF ($10 off), with a letter added when the name is taken (SARAH15A...).

// Same source as Pairo's earlier abandoned-cart codes, so existing reports and rules still apply.
export const PERSONAL_SOURCE = "abandoned-cart";
const RANDOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomSuffix = (length) => Array.from({ length }, () => RANDOM_ALPHABET[randomInt(RANDOM_ALPHABET.length)]).join("");

async function createPersonalCode({ cart, email, personal, expiresAt }) {
  const fixed = personal?.type === "fixed";
  const amount = Math.max(0, Number(personal?.amount) || 0);
  const base = `${personalCodeBase(cart, email)}${Math.round(amount)}${fixed ? "OFF" : ""}`;
  const suffixes = ["", ..."ABCDEFGHJKLMNPQRSTUVWXYZ".split(""), ...Array.from({ length: 30 }, () => randomSuffix(2)), ...Array.from({ length: 30 }, () => randomSuffix(3))];
  for (const suffix of suffixes) {
    const code = base + suffix;
    try {
      await Discount.create({
        code,
        type: fixed ? "fixed" : "percentage",
        value: amount,
        minPurchase: Math.max(0, Number(personal?.minOrder) || 0),
        startDate: new Date(Date.now() - 60_000),
        endDate: expiresAt,
        usageLimit: 1,
        usagePerUserLimit: 1,
        specificCustomerEmails: [email],
        // Customer-specific codes cannot be represented in Stripe; local-only like Pairo's other personal codes.
        stripeSyncStatus: "unsupported",
        source: PERSONAL_SOURCE,
        isActive: true,
      });
      return code;
    } catch (err) {
      if (err?.code === 11000) continue; // taken: try the next suffix
      throw err;
    }
  }
  throw new Error("Could not create a unique discount code");
}

/**
 * The discount for one reminder sent to one cart.
 * @returns {Promise<{ code, label, expiresAt } | null | { unavailable: true }>}
 *   null = the email has no discount; unavailable = its coupon no longer exists or is switched off.
 */
export async function resolveDiscount(reminder, cart, email, now = new Date()) {
  await dbConnect();
  const currency = await getStoreCurrency();
  const d = reminder?.discount || {};
  if (d.mode === "coupon") {
    if (!d.couponId) return { unavailable: true };
    const c = await Discount.findOne({ _id: d.couponId, isActive: true, isDeleted: { $ne: true } }).lean();
    if (!c || (c.endDate && new Date(c.endDate) < now) || (c.usageLimit && (c.usageCount || 0) >= c.usageLimit)) return { unavailable: true };
    return { code: c.code, label: couponOfferLabel(c, currency), expiresAt: c.endDate || null };
  }
  if (d.mode !== "personal") return null;
  const personal = d.personal || {};
  const hours = Math.max(1, Number(personal.expiresHours) || 48);
  const expiresAt = new Date(now.getTime() + hours * 3_600_000);

  // "Reuse the code from an earlier reminder for the same cart": the last code this cart was sent,
  // while it is unused. Its expiry moves to this email's "expires N hours after the email is sent"
  // when that is later, so the code in a "last chance" email always still works.
  // The same email sent again by staff always keeps its own code (a first send's entry has none yet).
  const coded = (cart?.reminders || []).filter((r) => r.code && r.reminderId);
  const own = coded.find((r) => String(r.reminderId) === String(reminder._id));
  if (own || personal.reuseEarlier) {
    const earlier = own || coded.pop();
    if (earlier) {
      const prev = await Discount.findOne({ code: earlier.code, source: PERSONAL_SOURCE, isActive: true, isDeleted: { $ne: true }, usageCount: { $lt: 1 } }).lean();
      if (prev) {
        const end = prev.endDate && new Date(prev.endDate) > expiresAt ? new Date(prev.endDate) : expiresAt;
        await Discount.updateOne({ _id: prev._id }, { $set: { endDate: end } });
        const label = couponOfferLabel(prev, currency);
        return { code: prev.code, label, expiresAt: end, reused: true };
      }
    }
  }
  const code = await createPersonalCode({ cart, email, personal, expiresAt });
  return { code, label: personalOfferLabel(personal, currency), expiresAt };
}
