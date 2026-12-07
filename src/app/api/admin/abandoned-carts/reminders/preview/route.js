import { NextResponse } from "next/server";
import { staff, errorResponse } from "@/lib/cartReminders/admin";
import { renderSample } from "@/lib/cartReminders/sample";
import { personalize } from "@/lib/marketing/merge";

export const dynamic = "force-dynamic";

/**
 * POST { ...email }: the email as a shopper would get it, with sample cart data. The admin shows
 * the HTML only inside a sandboxed iframe (no scripts).
 */
export async function POST(req) {
  const { res } = await staff("orders.view");
  if (res) return res;
  try {
    const body = await req.json().catch(() => ({}));
    const { subject, preheader, html, settings } = await renderSample(body);
    const contact = { email: "sarah.m@example.com", firstName: "Sarah" };
    return NextResponse.json({
      subject,
      preheader,
      html: personalize(html, { contact, settings }),
      from: `${settings.fromName || "PAIRO Lifestyle"}`,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
