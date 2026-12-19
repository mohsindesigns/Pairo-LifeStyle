import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import { remindersForCart, sendNextReminderNow } from "@/lib/cartReminders/engine";
import { withSummaries } from "@/lib/cartReminders/admin";
import { delayText } from "@/lib/cartReminders/content";
import { sendingStatus } from "@/lib/cartReminders/settings";

export const dynamic = "force-dynamic";

// GET /api/admin/abandoned-carts/<cartId>/send : the active reminder emails for the "Send reminder" popup, with what this
// cart already got.
export async function GET(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "orders.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Cart not found" }, { status: 404 });
  try {
    const data = await remindersForCart(id);
    if (!data) return NextResponse.json({ error: "Cart not found" }, { status: 404 });
    const summaries = new Map((await withSummaries(data.emails.map((e) => e.reminder))).map((r) => [String(r._id), r.discountText]));
    const { deliveryMode, smtpConfigured } = await sendingStatus();
    return NextResponse.json({
      success: true,
      to: String(data.cart.contact?.email || ""),
      deliveryMode,
      smtpConfigured,
      emails: data.emails.map(({ reminder, fits, status, sentAt }) => ({
        id: String(reminder._id),
        name: reminder.name,
        subject: reminder.subject || "",
        delay: delayText(reminder.delay),
        discount: summaries.get(String(reminder._id)) || "",
        fits,
        status,
        sentAt,
      })),
    });
  } catch (err) {
    console.error("[/api/admin/abandoned-carts/[id]/send GET]", err);
    return NextResponse.json({ error: "The reminder emails could not be loaded." }, { status: 500 });
  }
}

// POST /api/admin/abandoned-carts/<cartId>/send { reminderId? } : sends the chosen reminder email now; without one
// ("Send now" in Activity), the cart's next email without waiting for its delay.
export async function POST(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(can(session.user, "orders.update") || can(session.user, "orders.edit"))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "Cart not found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const reminderId = body?.reminderId ?? null;
  if (reminderId !== null && !(typeof reminderId === "string" && mongoose.isValidObjectId(reminderId))) {
    return NextResponse.json({ error: "Choose a reminder email." }, { status: 400 });
  }

  const REASONS = {
    not_active: "That email is no longer active. Choose another one.",
    no_content: "That email has no content to send yet. Edit it under Reminder emails.",
    conditions: "This cart doesn't meet that email's conditions (cart total or products).",
    ordered: "This shopper already placed an order, so no email was sent.",
    excluded: "This address is on the Exclude list (Settings).",
    unsubscribed: "This shopper unsubscribed from cart reminders.",
    not_opted_in: "This shopper did not agree to marketing emails, and Settings only emails those who did.",
    frequency: "This shopper was already emailed about another cart recently (Settings › frequency).",
    empty_cart: "Nothing left in this cart can still be bought.",
    invalid_email: "This cart has no valid email address.",
    no_active_emails: "No reminder email is active. Turn one on under Reminder emails.",
    coupon_unavailable: "The next email's coupon is switched off, expired or used up.",
    previous_pending: "The previous email to this cart is still being delivered. Try again in a few minutes.",
    already_claimed: "Another check is sending to this cart right now.",
  };
  try {
    const result = await sendNextReminderNow(id, { staffId: session.user.id, reminderId });
    if (result.reason === "Cart not found") return NextResponse.json({ error: "Cart not found" }, { status: 404 });
    if (result.result === "done") return NextResponse.json({ success: false, error: REASONS[result.reason] || "Every active reminder email has already gone to this cart.", result }, { status: 409 });
    if (result.result === "failed" || result.result === "error") {
      return NextResponse.json({ success: false, error: `The email could not be sent: ${result.reason || "unknown error"}`, result }, { status: 502 });
    }
    if (result.result === "queued") {
      return NextResponse.json({ success: true, queued: true, message: `The mail server did not accept it yet (${result.reason || "temporary error"}); it is retried automatically.`, result });
    }
    if (result.result !== "sent") {
      const message = REASONS[result.reason] || result.reason || "The email could not be sent.";
      return NextResponse.json({ success: false, error: message, result }, { status: 409 });
    }
    return NextResponse.json({ success: true, result });
  } catch (err) {
    console.error("[/api/admin/abandoned-carts/[id]/send]", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
