import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import CustomJacketInquiry from "@/models/CustomJacketInquiry";
import { sendCustomJacketConfirmation, sendCustomJacketAdminNotification } from "@/lib/email";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { sanitizeObject, sanitizeText } from "@/lib/sanitize";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { scheduleCapture } from "@/lib/marketing/capture-hook";
import { resolveIpLocation } from "@/lib/geoIp";

export async function POST(req) {
  try {
    const ip = getClientIp(req);

    // 1. Rate Limiting (5 requests per minute per IP)
    const rateCheck = await checkRateLimit(req, { limit: 5, window: 60, keyPrefix: "CUSTOM_JACKET" });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: `Too many requests. Please wait ${rateCheck.resetIn} seconds before trying again.` },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    
    // 2. Cloudflare Turnstile Verification
    const turnstileCheck = await verifyTurnstileToken(rawBody.turnstileToken, ip);
    if (!turnstileCheck.success) {
      return NextResponse.json(
        { error: turnstileCheck.error || "Security check failed. Please verify the captcha." },
        { status: 400 }
      );
    }

    // 3. Anti-XSS & NoSQL Sanitization
    const body = sanitizeObject(rawBody);

    const {
      firstName, lastName, email, phone, country, city, address,
      jacketType, gender, preferredLeather, preferredColor, size,
      budget, deadline, referenceImages, additionalNotes
    } = body;

    // Required field validation
    if (!firstName?.trim()) return NextResponse.json({ error: "First name is required" }, { status: 400 });
    if (!lastName?.trim()) return NextResponse.json({ error: "Last name is required" }, { status: 400 });
    if (!email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Valid email is required" }, { status: 400 });
    }
    if (!phone?.trim()) return NextResponse.json({ error: "Phone number is required" }, { status: 400 });
    if (!jacketType?.trim()) return NextResponse.json({ error: "Jacket type is required" }, { status: 400 });
    if (!preferredLeather?.trim()) return NextResponse.json({ error: "Preferred leather is required" }, { status: 400 });
    if (typeof country !== "string" || !country.trim()) return NextResponse.json({ error: "Country is required" }, { status: 400 });
    if (typeof city !== "string" || !city.trim()) return NextResponse.json({ error: "City is required" }, { status: 400 });
    if (typeof address !== "string" || address.trim().length < 5) return NextResponse.json({ error: "Please enter your full address" }, { status: 400 });
    if (address.length > 300) return NextResponse.json({ error: "Address must be under 300 characters" }, { status: 400 });
    if (typeof additionalNotes !== "string" || additionalNotes.trim().length < 10) {
      return NextResponse.json({ error: "Please describe the customization you want" }, { status: 400 });
    }
    if (additionalNotes.length > 2000) return NextResponse.json({ error: "Customization details must be under 2000 characters" }, { status: 400 });

    await dbConnect();

    const userAgent = req.headers.get("user-agent") || "";
    // Where the shopper is (city, state, country, ISP, map pin), shown to staff on the inquiry.
    let ipLocation = null;
    try {
      ipLocation = await resolveIpLocation(ip);
    } catch (e) {
      console.error("[CustomJacketInquiry] IP location lookup failed:", e.message);
    }

    const inquiry = await CustomJacketInquiry.create({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      country: country.trim(),
      city: city.trim(),
      address: address.trim(),
      jacketType: jacketType.trim(),
      gender: gender || "",
      preferredLeather: preferredLeather.trim(),
      preferredColor: preferredColor?.trim() || "",
      size: size || "",
      budget: budget || "",
      deadline: deadline?.trim() || "",
      referenceImages: Array.isArray(referenceImages) ? referenceImages : [],
      additionalNotes: additionalNotes.trim(),
      ipAddress: ip,
      ...(ipLocation ? { ipLocation } : {}),
      userAgent
    });

    // Send emails (non-blocking)
    Promise.all([
      sendCustomJacketConfirmation(email, firstName, inquiry.toObject()),
      sendCustomJacketAdminNotification(inquiry.toObject())
    ]).catch(err => console.error("[CustomJacket Email Error]", err.message));

    // Marketing contact (after the response): a custom jacket lead, never subscribed by this form.
    scheduleCapture("custom jacket enquiry", (m) => m.captureLead({
      type: "custom_jacket",
      refId: String(inquiry._id),
      label: "Custom jacket enquiry",
      email: inquiry.email,
      firstName: inquiry.firstName,
      lastName: inquiry.lastName,
      phone: inquiry.phone,
    }));

    return NextResponse.json({ success: true, id: inquiry._id }, { status: 201 });
  } catch (err) {
    console.error("[CustomJacketInquiry POST Error]", err);
    return NextResponse.json({ error: "Failed to submit inquiry. Please try again." }, { status: 500 });
  }
}
