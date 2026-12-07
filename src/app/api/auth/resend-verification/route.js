import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Customer from "@/models/Customer";
import { sendEmailVerification } from "@/lib/email";
import { checkRateLimit } from "@/lib/rateLimit";
import { newEmailToken } from "@/lib/authTokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The answer is the same whether or not the email has an account (or is already verified), so this
// can't be used to find out who shops here. Limited per IP and per email so it can't flood an inbox.
const SENT = "If an account with this email is waiting for verification, we've sent a new link. Please check your inbox and spam folder.";

export async function POST(req) {
  try {
    const ipLimit = await checkRateLimit(req, { limit: 5, window: 600, keyPrefix: "RESEND_VERIFY" });
    if (!ipLimit.success) {
      return NextResponse.json({ message: "Too many requests. Please wait a few minutes and try again." }, { status: 429 });
    }
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ message: "Please provide a valid email address." }, { status: 400 });
    }
    const emailLimit = await checkRateLimit(req, { limit: 3, window: 3600, keyPrefix: "RESEND_VERIFY_EMAIL", identifier: email });
    if (!emailLimit.success) return NextResponse.json({ success: true, message: SENT });

    await dbConnect();
    const customer = await Customer.findOne({ email });
    if (customer && !customer.emailVerified && !customer.isDeleted) {
      const { token, hash } = newEmailToken();
      customer.verificationToken = hash;
      customer.verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
      await customer.save();
      const siteUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://pairolifestyle.com";
      try {
        await sendEmailVerification(customer.email, customer.name || "Customer", `${siteUrl}/verify-email?token=${token}`);
      } catch (err) {
        console.error("[ResendVerification] Email failed:", err.message);
      }
    }
    return NextResponse.json({ success: true, message: SENT });
  } catch (err) {
    console.error("[ResendVerification] ❌ Error:", err);
    return NextResponse.json({ message: "Failed to resend verification email." }, { status: 500 });
  }
}
