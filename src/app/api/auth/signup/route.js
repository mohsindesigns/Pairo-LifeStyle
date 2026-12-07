import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Customer from "@/models/Customer";
import bcrypt from "bcryptjs";
import { sendEmailVerification } from "@/lib/email";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { sanitizeText } from "@/lib/sanitize";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { newEmailToken } from "@/lib/authTokens";
import { scheduleCapture } from "@/lib/marketing/capture-hook";

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    const ip = getClientIp(req);

    // 1. Rate Limiting (5 signups per minute per IP)
    const rateCheck = await checkRateLimit(req, { limit: 5, window: 60, keyPrefix: "SIGNUP" });
    if (!rateCheck.success) {
      return NextResponse.json(
        { message: `Too many attempts. Please wait ${rateCheck.resetIn} seconds before trying again.` },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { password, hp_field, turnstileToken } = body;
    const name = sanitizeText(body.name);
    const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
    // The sign-up page's "email me offers" box: only an explicit true counts as an opt-in.
    const marketingOptIn = body.marketingOptIn === true;
    // Marketing contact (after the response): a customer lead, subscribed only if they ticked the box.
    const captureSignup = (customer) => scheduleCapture("sign-up", async (m) => m.captureLead({
      type: "customer",
      refId: String(customer._id),
      label: "Account sign-up",
      email: customer.email,
      ...m.splitName(customer.name),
      customerId: String(customer._id),
      consent: marketingOptIn ? await m.optInConsent("signup", ip) : undefined,
    }));

    // 2. Honeypot check
    if (hp_field) {
      return NextResponse.json({
        message: "Account created. Please check your email to verify your account.",
        pendingVerification: true
      }, { status: 201 });
    }

    // 3. Cloudflare Turnstile Verification
    const turnstileCheck = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstileCheck.success) {
      return NextResponse.json(
        { message: turnstileCheck.error || "Captcha verification failed. Please try again." },
        { status: 400 }
      );
    }

    if (!name || !email || !password) {
      return NextResponse.json({ message: "Missing required fields" }, { status: 400 });
    }

    if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
      return NextResponse.json({ message: "Please provide a valid email address." }, { status: 400 });
    }

    if (password.length < 8) {
      return NextResponse.json({ message: "Password must be at least 8 characters" }, { status: 400 });
    }

    const conn = await dbConnect();
    if (!conn) {
      return NextResponse.json({
        message: "Database connection error",
        error: "Database configuration is missing in environment variables."
      }, { status: 500 });
    }

    // Check existing
    const existingCustomer = await Customer.findOne({ email });
    if (existingCustomer) {
      // Never verified: whoever signed up before never proved the address was theirs, so this
      // signup's name and password replace theirs (otherwise someone could create an account with
      // your email and a password they know, and get in once you verify it). A new link is sent.
      if (!existingCustomer.emailVerified) {
        const { token, hash } = newEmailToken();
        const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
        existingCustomer.name = name;
        existingCustomer.password = await bcrypt.hash(password, 12);
        existingCustomer.passwordChangedAt = new Date();
        existingCustomer.verificationToken = hash;
        existingCustomer.verificationTokenExpiry = expiry;
        if (marketingOptIn) existingCustomer.marketingOptIn = true;
        await existingCustomer.save();
        captureSignup(existingCustomer);

        const siteUrl = process.env.NEXTAUTH_URL || "https://pairolifestyle.com";
        const verificationUrl = `${siteUrl}/verify-email?token=${token}`;
        let emailSent = false;
        try {
          await sendEmailVerification(email, existingCustomer.name || name, verificationUrl);
          emailSent = true;
          console.log(`[Signup] ✅ Verification email resent to ${email}`);
        } catch (emailError) {
          console.error("[Signup] ⚠️ Failed to resend verification email:", emailError.message);
          console.log(`[Signup] Verification URL for ${email}: ${verificationUrl}`);
        }

        return NextResponse.json({
          message: emailSent
            ? "Verification email resent. Please check your inbox."
            : "We've generated a new verification link. Please check your inbox shortly or contact support if it does not arrive.",
          resent: true,
          pendingVerification: true,
          warning: emailSent ? undefined : "email_delayed"
        }, { status: 200 });
      }
      return NextResponse.json({ message: "An account with this email already exists." }, { status: 400 });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Generate verification token (the email gets the token, the database its hash)
    const { token: verificationToken, hash: verificationTokenHash } = newEmailToken();
    const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

    // Create unverified customer
    const customer = await Customer.create({
      name,
      email,
      password: hashedPassword,
      emailVerified: false,
      verificationToken: verificationTokenHash,
      verificationTokenExpiry,
      marketingOptIn,
    });
    console.log(`[Signup] ✨ Customer created (unverified): ${customer._id}`);

    captureSignup(customer);

    // Send verification email
    const siteUrl = process.env.NEXTAUTH_URL || "https://pairolifestyle.com";
    const verificationUrl = `${siteUrl}/verify-email?token=${verificationToken}`;
    let emailSent = false;
    try {
      await sendEmailVerification(email, name, verificationUrl);
      emailSent = true;
      console.log(`[Signup] ✅ Verification email dispatched to ${email}`);
    } catch (emailError) {
      console.error("[Signup] ⚠️ Failed to send verification email:", emailError.message);
      console.log(`[Signup] Verification URL for ${email}: ${verificationUrl}`);
    }

    return NextResponse.json({
      message: "Account created. Please check your email to verify your account.",
      pendingVerification: true,
      warning: emailSent ? undefined : "email_delayed"
    }, { status: 201 });

  } catch (error) {
    console.error("[Signup] ❌ CRITICAL ERROR:", error);
    return NextResponse.json({
      message: "Internal server error",
      error: error.message,
    }, { status: 500 });
  }
}
