import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import Discount from "@/models/Discount";
import { delayMinutes, discountSummary } from "./content";
import { getStoreCurrency } from "@/lib/storeCurrency-server";

// Shared helpers of the admin routes under /api/admin/abandoned-carts/reminders.
// Viewing needs orders.view (like the carts list); changing emails or settings needs orders.update.

export async function staff(permission) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return { res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!can(session.user, permission)) return { res: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { session };
}

export function errorResponse(err) {
  const status = err?.status || 500;
  if (status >= 500) console.error("[cart reminders]", err);
  return NextResponse.json({ error: status >= 500 ? "Something went wrong." : err.message }, { status });
}

export function staffName(session) {
  const u = session?.user || {};
  return String(u.name || u.email || "Admin").slice(0, 200);
}

/** Sorts reminders in sequence order and adds the list's "Discount" text. */
export async function withSummaries(reminders) {
  const sorted = [...reminders].sort((a, b) => delayMinutes(a.delay) - delayMinutes(b.delay) || new Date(a.createdAt) - new Date(b.createdAt));
  const couponIds = sorted.filter((r) => r.discount?.mode === "coupon" && r.discount.couponId).map((r) => r.discount.couponId);
  const coupons = couponIds.length ? await Discount.find({ _id: { $in: couponIds } }).select("code type value").lean() : [];
  const byId = new Map(coupons.map((c) => [String(c._id), c]));
  const currency = await getStoreCurrency();
  let earlierPersonal = false;
  return sorted.map((r) => {
    const out = { ...r, discountText: discountSummary(r, { earlierPersonal, coupon: byId.get(String(r.discount?.couponId)), currency }) };
    if (r.discount?.mode === "personal") earlierPersonal = true;
    return out;
  });
}
