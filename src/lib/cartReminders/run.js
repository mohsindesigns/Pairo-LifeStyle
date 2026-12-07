import { runCartReminders } from "./engine";
import { getCartReminderSettings } from "./settings";
import { sendAbandonedCartReminderEmails } from "@/lib/abandonedCartService";

/**
 * One check of the abandoned-cart emails, as run by the built-in scheduler (every 5 minutes), the
 * cron route and "Check now": the reminder sequence, plus, while automatic emails are on, the
 * 24-hour follow-up of carts that got Pairo's earlier first email before the sequence existed.
 * That follow-up only goes out within 72 hours of the first email, so it ends by itself.
 */
export async function runAbandonedCartEmails({ trigger = "scheduler" } = {}) {
  const out = await runCartReminders({ trigger });
  let legacy = null;
  try {
    const settings = await getCartReminderSettings();
    if (settings.enabled) legacy = await sendAbandonedCartReminderEmails();
  } catch (err) {
    console.error("[cart reminders] earlier follow-ups failed:", err?.message || err);
  }
  return { ...out, legacy };
}
