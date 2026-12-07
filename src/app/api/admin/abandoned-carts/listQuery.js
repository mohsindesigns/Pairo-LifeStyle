// Query builders for the admin Abandoned Carts list (GET /api/admin/abandoned-carts).
// Kept free of DB/Next imports so the filter logic can be unit-tested.
import { STOP_FILTERS, stopQuery } from "@/lib/journeyStage";

// "errors": carts whose shopper hit an error at checkout, completed or not.
export const ABANDONED_CART_VIEWS = ["active", "errors", "recovered", "all", "trash"];

// Why a checkout attempt failed (src/lib/checkoutErrors.js). Kept here, not imported, so this stays DB-free.
export const ERROR_REASON_FILTERS = ["card_declined", "order_refused", "form", "security", "connection", "site_error", "too_many"];

const NOT_DELETED = { isDeleted: { $ne: true } };

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchClause(search) {
  const term = String(search || "").trim();
  if (!term) return null;
  const rx = { $regex: escapeRegex(term), $options: "i" };
  return {
    $or: [
      { "contact.email": rx },
      { "contact.firstName": rx },
      { "contact.lastName": rx },
      { "contact.phone": rx },
      { "shippingAddress.fullName": rx },
    ],
  };
}

/** @param {{ view?: string, search?: string, reason?: string, stop?: string }} p */
export function buildAbandonedCartQuery({ view = "active", search = "", reason = "", stop = "" } = {}) {
  const v = ABANDONED_CART_VIEWS.includes(view) ? view : "active";
  const and = [v === "trash" ? { isDeleted: true } : NOT_DELETED];
  if (v === "active" || v === "recovered") and.push({ status: v });
  if (v === "errors") and.push({ errorCount: { $gt: 0 } });
  if (ERROR_REASON_FILTERS.includes(reason)) and.push({ "checkoutErrors.reason": reason });
  if (STOP_FILTERS.includes(stop)) and.push(stopQuery(stop));
  const s = searchClause(search);
  if (s) and.push(s);
  return { $and: and };
}

/** One aggregation returning the count for every view tab (respects search). */
export function buildAbandonedCartCountsPipeline(search) {
  const s = searchClause(search);
  const live = { $ne: ["$isDeleted", true] };
  const countIf = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });
  return [
    ...(s ? [{ $match: s }] : []),
    {
      $group: {
        _id: null,
        active: countIf({ $and: [live, { $eq: ["$status", "active"] }] }),
        errors: countIf({ $and: [live, { $gt: [{ $ifNull: ["$errorCount", 0] }, 0] }] }),
        recovered: countIf({ $and: [live, { $eq: ["$status", "recovered"] }] }),
        all: countIf(live),
        trash: countIf({ $eq: ["$isDeleted", true] }),
      },
    },
  ];
}

export function emptyAbandonedCartCounts() {
  return Object.fromEntries(ABANDONED_CART_VIEWS.map((k) => [k, 0]));
}
