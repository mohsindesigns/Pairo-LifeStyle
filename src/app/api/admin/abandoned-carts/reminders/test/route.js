import { NextResponse } from "next/server";
import { staff, errorResponse } from "@/lib/cartReminders/admin";
import { renderSample } from "@/lib/cartReminders/sample";
import { sendTestEmail } from "@/lib/marketing/mailer";

export const dynamic = "force-dynamic";

/**
 * POST { to, email: {...} }: sends the email with sample cart data to one address (kind "test",
 * subject prefixed "[Test]"). Without SMTP on the server it is recorded but not delivered.
 */
export async function POST(req) {
  const { res, session } = await staff("orders.update");
  if (res) return res;
  try {
    const { to, email } = await req.json().catch(() => ({}));
    const { subject, preheader, html, settings } = await renderSample(email || {});
    const r = await sendTestEmail({
      to,
      subject: subject || "(no subject)",
      preheader,
      html,
      staffId: session.user?.id,
      fromName: settings.fromName,
      fromEmail: settings.fromEmail,
      replyTo: settings.replyTo,
    });
    return NextResponse.json(r);
  } catch (err) {
    return errorResponse(err);
  }
}
