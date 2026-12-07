import dbConnect from "@/lib/db";
import AbandonedCart from "@/models/AbandonedCart";
import CartReminder from "@/models/CartReminder";
import { delayMinutes } from "./content";
import { getCartReminderSettings } from "./settings";

const EMAIL_RE = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$";

/**
 * Carts still in the reminder sequence (Orders › Abandoned Carts › Activity › "Waiting"): who is
 * next, which email they get and roughly when. The engine makes the final call at send time (it
 * also checks orders, unsubscribes, the frequency limit and each email's product conditions).
 */
export async function getWaitingCarts({ limit = 25, now = new Date() } = {}) {
  await dbConnect();
  const settings = await getCartReminderSettings();
  const reminders = (await CartReminder.find({ active: true }).select("name delay cartTotal").lean())
    .map((r) => ({ ...r, delayMin: delayMinutes(r.delay) }))
    .sort((a, b) => a.delayMin - b.delayMin || new Date(a.createdAt) - new Date(b.createdAt));

  const rows = await AbandonedCart.find({
    status: "active",
    isDeleted: { $ne: true },
    "contact.email": { $regex: EMAIL_RE },
    "recoveryEmail.sent": { $ne: true },
    reminderSkip: { $exists: false },
    updatedAt: { $gte: new Date(now.getTime() - settings.stopAfterDays * 864e5) },
  })
    .sort({ updatedAt: -1 })
    .limit(Math.max(1, Math.min(limit * 3, 300)))
    .select("contact shippingAddress items cartTotal updatedAt reminders")
    .lean();

  const out = [];
  for (const c of rows) {
    const entries = c.reminders || [];
    const done = new Set(entries.map((e) => String(e.reminderId)));
    const lastDelay = entries.length ? Math.max(...entries.map((e) => e.delayMinutes || 0)) : -1;
    const total = Number(c.cartTotal) || 0;
    const next = reminders.find((r) => {
      if (done.has(String(r._id)) || r.delayMin < lastDelay) return false;
      const ct = r.cartTotal || {};
      if (ct.amount != null && ct.amount !== "" && Number.isFinite(Number(ct.amount))) {
        if (ct.op === "at_most" ? total > Number(ct.amount) : total < Number(ct.amount)) return false;
      }
      return true;
    });
    if (!next) continue;
    const leftAt = new Date(c.updatedAt).getTime() + settings.idleMinutes * 60_000;
    let dueAt = leftAt + next.delayMin * 60_000;
    const lastSent = entries.filter((e) => e.sentAt).sort((a, b) => (a.delayMinutes || 0) - (b.delayMinutes || 0)).pop();
    if (lastSent) dueAt = Math.max(dueAt, new Date(lastSent.sentAt).getTime() + Math.max(0, next.delayMin - (lastSent.delayMinutes || 0)) * 60_000);
    const failed = [...entries].reverse().find((e) => e.status === "failed");
    out.push({
      _id: c._id,
      email: c.contact?.email || "",
      name: c.shippingAddress?.fullName || c.contact?.firstName || "",
      cartTotal: total,
      itemCount: (c.items || []).reduce((n, i) => n + (Number(i.quantity) || 1), 0),
      idleMinutes: Math.max(0, Math.floor((now.getTime() - new Date(c.updatedAt).getTime()) / 60000)),
      dueInMinutes: Math.max(0, Math.ceil((dueAt - now.getTime()) / 60000)),
      nextEmail: next.name,
      sentCount: entries.filter((e) => e.status === "sent").length,
      pending: entries.some((e) => e.status === "sending" || e.status === "queued"),
      lastError: failed?.note || "",
    });
    if (out.length >= limit) break;
  }
  out.sort((a, b) => a.dueInMinutes - b.dueInMinutes);
  return out;
}
