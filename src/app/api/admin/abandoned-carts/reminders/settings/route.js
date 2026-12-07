import { NextResponse } from "next/server";
import { staff, errorResponse } from "@/lib/cartReminders/admin";
import { getCartReminderSettings, updateCartReminderSettings, sendingStatus } from "@/lib/cartReminders/settings";
import { getMarketingSettings, updateMarketingSettings, liveModeBlockers } from "@/lib/marketing/settings";
import { isSmtpConfigured } from "@/lib/email";
import { logAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

const pick = (s) => ({
  enabled: s.enabled,
  idleMinutes: s.idleMinutes,
  audience: s.audience,
  frequency: s.frequency,
  stopAfterDays: s.stopAfterDays,
  exclude: s.exclude,
});

// The "Sending" section: sender details and test / live delivery (the email-marketing settings,
// edited here until Pairo has a Marketing › Settings screen).
const SENDER_KEYS = ["fromName", "fromEmail", "replyTo", "physicalAddress", "deliveryMode", "testRecipients"];
const pickSender = (m) => ({
  fromName: m.fromName,
  fromEmail: m.fromEmail,
  replyTo: m.replyTo,
  physicalAddress: m.physicalAddress,
  deliveryMode: m.deliveryMode,
  testRecipients: m.testRecipients,
  smtpConfigured: isSmtpConfigured(),
});

async function body() {
  const [s, m] = await Promise.all([getCartReminderSettings(), getMarketingSettings()]);
  return { settings: pick(s), sender: pickSender(m), status: await sendingStatus(s) };
}

export async function GET() {
  const { res } = await staff("orders.view");
  if (res) return res;
  try {
    return NextResponse.json(await body());
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req) {
  const { res, session } = await staff("orders.update");
  if (res) return res;
  try {
    const patch = await req.json().catch(() => null);
    const before = await body();
    if (patch?.sender && typeof patch.sender === "object") {
      const senderPatch = Object.fromEntries(Object.entries(patch.sender).filter(([k]) => SENDER_KEYS.includes(k)));
      // Live sending needs SMTP; the business address is asked for but not required (cart reminders
      // are not campaigns, and Pairo already sent them without one).
      if (senderPatch.deliveryMode === "live" && !isSmtpConfigured()) {
        return NextResponse.json({ error: `Live sending cannot be switched on yet: ${liveModeBlockers({ physicalAddress: "x" }).join("; ")}.` }, { status: 409 });
      }
      await updateMarketingSettings(senderPatch, { staffId: session.user.id, allowNoAddress: true });
    }
    const { sender: _sender, ...rest } = patch || {};
    void _sender;
    if (Object.keys(rest).length) await updateCartReminderSettings(rest);
    const after = await body();
    await logAction(req, session, "UPDATE_CART_REMINDER_SETTINGS", "abandoned-carts", { before: { ...before.settings, ...before.sender }, after: { ...after.settings, ...after.sender }, message: "Cart reminder settings updated" }).catch(() => {});
    return NextResponse.json(after);
  } catch (err) {
    return errorResponse(err);
  }
}
