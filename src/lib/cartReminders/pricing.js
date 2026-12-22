import Order from "@/models/Order";
import { resolveCartDiscounts } from "@/lib/cartDiscounts";
import { linesTotal } from "./render";

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * What checkout would take off this cart right now (the site-wide sale, promotions, or a code an earlier reminder sent
 * that the restore link applies), for the rows under the items in a reminder email. Worked out by the same code
 * checkout charges with, so the email never promises a price the shopper won't get; a sale that ended just isn't there.
 * @returns {Promise<null | { rows: Array<{ label, amount }>, total }>} null = nothing to show
 */
export async function cartSavings(cart, lines, { email = null } = {}) {
  if (!lines.length) return null;
  try {
    const code = [...(cart?.reminders || [])].filter((r) => r.code && r.status !== "skipped").pop()?.code || cart?.recoveryEmail?.voucherCode || null;
    const ordered = email
      ? await Order.exists({ "customer.email": email, status: { $nin: ["Cancelled", "Refunded"] } })
      : null;
    const result = await resolveCartDiscounts({
      items: lines.map((l) => ({ id: l.productId, productId: l.productId, name: l.name, price: l.unitPrice, quantity: l.quantity, selectedOptions: l.selectedOptions || {} })),
      code,
      email,
      customerType: ordered ? "returning" : email ? "new" : "guest",
    });
    const subtotal = linesTotal(lines);
    // Made-to-measure and gifting lines keep their cart price: if the two subtotals differ, no figure is better than a wrong one.
    if (round2(result.subtotal) !== subtotal || !(result.discountTotal > 0)) return null;
    const rows = result.appliedPromotions
      .filter((p) => Number(p.discountAmount) > 0)
      .map((p) => {
        const title = String(p.title || "Discount").trim();
        const percent = p.isLegacy && p.type === "percentage" && Number(p.value) > 0 && !title.includes("%") ? ` (${Number(p.value)}% off)` : "";
        return { label: title + percent, amount: round2(Number(p.discountAmount)) };
      });
    if (round2(rows.reduce((s, r) => s + r.amount, 0)) !== round2(result.discountTotal)) return null;
    return { rows, total: round2(Math.max(0, subtotal - result.discountTotal)) };
  } catch (err) {
    console.error("[cart reminders] could not work out the sale price:", err?.message || err);
    return null;
  }
}
