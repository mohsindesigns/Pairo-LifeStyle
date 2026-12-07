import dbConnect from "@/lib/db";
import AbandonedCart from "@/models/AbandonedCart";
import EmailMessage from "@/models/EmailMessage";

// "Last 30 days" numbers of the Reminder emails screen and the per-email Performance box.

const DAYS = 30;
const EMAIL_RE = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$";

/** { [reminderId]: { sent, opened, clicked, orders, revenue } } for the last 30 days. */
export async function reminderStats({ now = new Date(), ids } = {}) {
  await dbConnect();
  const since = new Date(now.getTime() - DAYS * 864e5);
  const match = { kind: "cart_reminder", status: "sent", sentAt: { $gte: since }, cartReminderId: { $exists: true } };
  if (ids) match.cartReminderId = { $in: ids };
  const [msgs, recovered] = await Promise.all([
    EmailMessage.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$cartReminderId",
          sent: { $sum: 1 },
          opened: { $sum: { $cond: [{ $ifNull: ["$openedAt", false] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $ifNull: ["$clickedAt", false] }, 1, 0] } },
        },
      },
    ]),
    AbandonedCart.aggregate([
      { $match: { "reminderRecovery.at": { $gte: since }, ...(ids ? { "reminderRecovery.reminderId": { $in: ids } } : {}) } },
      { $group: { _id: "$reminderRecovery.reminderId", orders: { $sum: 1 }, revenue: { $sum: "$reminderRecovery.total" } } },
    ]),
  ]);
  const out = {};
  const row = (id) => (out[String(id)] ||= { sent: 0, opened: 0, clicked: 0, orders: 0, revenue: 0 });
  for (const m of msgs) Object.assign(row(m._id), { sent: m.sent, opened: m.opened, clicked: m.clicked });
  for (const r of recovered) Object.assign(row(r._id), { orders: r.orders, revenue: Math.round((r.revenue || 0) * 100) / 100 });
  return out;
}

/**
 * The "Last 30 days" box: carts left, emails sent, orders and revenue recovered, recovery rate, and
 * why left carts were not emailed.
 */
export async function summaryStats({ now = new Date(), idleMinutes = 60, perReminder } = {}) {
  await dbConnect();
  const since = new Date(now.getTime() - DAYS * 864e5);
  const left = {
    "contact.email": { $regex: EMAIL_RE },
    updatedAt: { $gte: since, $lte: new Date(now.getTime() - idleMinutes * 60_000) },
    $or: [{ status: "active" }, { recoveredVia: { $exists: true } }],
  };
  const notEmailed = { ...left, "reminders.status": { $ne: "sent" } };
  const [cartsLeft, ordered, unsubscribed, excluded, frequency, notOptedIn] = await Promise.all([
    AbandonedCart.countDocuments(left),
    AbandonedCart.countDocuments({ ...notEmailed, recoveredVia: { $exists: true } }),
    AbandonedCart.countDocuments({ ...notEmailed, reminderSkip: "unsubscribed" }),
    AbandonedCart.countDocuments({ ...notEmailed, reminderSkip: "excluded" }),
    AbandonedCart.countDocuments({ ...notEmailed, reminderSkip: "frequency" }),
    AbandonedCart.countDocuments({ ...notEmailed, reminderSkip: "not_opted_in" }),
  ]);
  const rows = Object.values(perReminder || (await reminderStats({ now })));
  const emailsSent = rows.reduce((s, r) => s + r.sent, 0);
  const ordersRecovered = rows.reduce((s, r) => s + r.orders, 0);
  const revenue = Math.round(rows.reduce((s, r) => s + r.revenue, 0) * 100) / 100;
  return {
    cartsLeft,
    emailsSent,
    ordersRecovered,
    revenue,
    recoveryRate: cartsLeft ? Math.round((ordersRecovered / cartsLeft) * 1000) / 10 : 0,
    notEmailed: { ordered, unsubscribed, excluded, frequency, notOptedIn },
  };
}
