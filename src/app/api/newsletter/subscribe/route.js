import { NextResponse } from "next/server";
import dbConnect from "@/lib/db";
import Submission from "@/models/Submission";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { sanitizeText } from "@/lib/sanitize";
import { scheduleCapture } from "@/lib/marketing/capture-hook";

// Newsletter sign-ups: the footer, the blog and every sign-up form (Email Marketing › Sign-up
// forms, with `formId`). Honeypot, optional Turnstile and a per-IP rate limit guard all of them.
// Submitting is the opt-in, so it also re-subscribes someone who unsubscribed earlier.

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const clip = (v, max) => sanitizeText(typeof v === "string" ? v : "").slice(0, max).trim();

/** Keeps the "Email Subscriber" submission the admin has always seen for newsletter sign-ups. */
async function recordSubmission({ email, sourcePage, ip, userAgent, name }) {
  const existing = await Submission.findOne({ email, sourceForm: "Email Subscriber", isDeleted: false }).select("_id").lean();
  if (existing) return { id: String(existing._id), existed: true };
  const submission = await Submission.create({
    name: name || email.split("@")[0],
    email,
    message: "Newsletter subscription",
    sourceForm: "Email Subscriber",
    sourcePage,
    status: "Read",
    priority: "Low",
    ipAddress: ip,
    userAgent,
  });
  return { id: String(submission._id), existed: false };
}

export async function POST(req) {
  try {
    const ip = getClientIp(req);

    // 1. Rate Limiting (5 newsletter requests per minute per IP)
    const rateCheck = await checkRateLimit(req, { limit: 5, window: 60, keyPrefix: "NEWSLETTER" });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: `Too many requests. Please wait ${rateCheck.resetIn} seconds before trying again.` },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { hp_field, turnstileToken } = body;
    const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";

    // 2. Honeypot check for bots
    if (hp_field) {
      return NextResponse.json({ message: "You're now on the list. Welcome!" }, { status: 201 });
    }

    // 3. Turnstile check if token provided
    if (turnstileToken) {
      const turnstileCheck = await verifyTurnstileToken(turnstileToken, ip);
      if (!turnstileCheck.success) {
        return NextResponse.json(
          { error: turnstileCheck.error || "Captcha verification failed. Please try again." },
          { status: 400 }
        );
      }
    }

    if (!email || !EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }

    await dbConnect();

    const cleanEmail = sanitizeText(email);
    const userAgent = req.headers.get("user-agent");

    // ── A sign-up form ──
    if (body.formId) {
      const { loadForm } = await import("@/lib/signupForms/server");
      const form = await loadForm(String(body.formId));
      if (!form || form.kind === "announcement") {
        return NextResponse.json({ error: "This sign-up form is no longer available." }, { status: 404 });
      }
      return await formSignup(form, { body, email: cleanEmail, ip, userAgent });
    }

    // ── The plain newsletter boxes (footer, blog) ──
    const sourcePage = sanitizeText(body.sourcePage || "Footer");

    // Marketing contact (after the response). Submitting this form IS the opt-in, so it also
    // re-subscribes someone who unsubscribed earlier and is signing up again.
    const captureNewsletter = (refId) => scheduleCapture("newsletter", async (m) => m.captureLead({
      type: "newsletter",
      refId,
      label: `Newsletter form (${sourcePage})`.slice(0, 300),
      email: cleanEmail,
      consent: await m.optInConsent("newsletter", ip, sourcePage),
    }));

    const rec = await recordSubmission({ email: cleanEmail, sourcePage, ip, userAgent });
    captureNewsletter(rec.id);
    if (rec.existed) return NextResponse.json({ message: "You're already subscribed! Thank you." });
    return NextResponse.json({ message: "You're now on the list. Welcome!" }, { status: 201 });
  } catch (error) {
    console.error("[Newsletter Subscribe Error]", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

async function formSignup(form, { body, email, ip, userAgent }) {
  const srv = await import("@/lib/signupForms/server");
  const { FormSignup } = srv;
  const firstName = clip(body.firstName, 100);
  const phone = clip(body.phone, 50);
  const birthday = clip(body.birthday, 20);
  const gender = clip(body.gender, 40);
  const pagePath = clip(body.pagePath, 300);
  const consentChecked = body.consent === true;
  // A drag & drop form's required fields and a consent box that must be ticked: enforced here too, not only in the browser.
  if (form.contentMode === "blocks") {
    const { consentBlockOf, missingRequiredField } = await import("@/lib/signupForms/blocks");
    const missing = missingRequiredField(form.blocks, { first_name: firstName, phone, birthday, gender });
    if (missing) {
      return NextResponse.json({ error: missing.message, field: missing.type }, { status: 400 });
    }
    const c = consentBlockOf(form.blocks);
    if (c && c.props?.checkbox !== false && c.props?.required !== false && !consentChecked) {
      return NextResponse.json({ error: "Please tick the box to agree to receive our emails.", field: "consent" }, { status: 400 });
    }
  }
  const consentText = srv.consentTextFor(form, { consentChecked });
  const a = form.afterSignup || {};
  const keptIp = ip && ip !== "unknown" ? ip : "";

  // Double opt-in: nothing is subscribed until the link in the email is clicked.
  if (a.doubleOptIn) {
    // Signing up again before confirming updates the waiting sign-up (latest details and wording).
    const details = { ...(firstName ? { firstName } : {}), ...(phone ? { phone } : {}), ...(birthday ? { birthday } : {}), ...(gender ? { gender } : {}) };
    let pending = await FormSignup.findOneAndUpdate(
      { formId: form._id, email, status: "pending" },
      { $set: { ...details, consentText, pagePath, ...(keptIp ? { ip: keptIp } : {}) } },
      { sort: { createdAt: -1 }, returnDocument: "after" }
    ).lean();
    if (!pending) {
      pending = await FormSignup.create({ formId: form._id, email, firstName, phone, birthday, gender, status: "pending", consentText, ip: keptIp, pagePath });
    }
    const confirmUrl = `${srv.storeBaseUrl()}/api/signup-forms/confirm?t=${encodeURIComponent(srv.makeConfirmToken(pending._id))}`;
    const { sendSignupConfirmEmail } = await import("@/lib/email");
    // Not sent (email sending not set up, or the mail server refused it): say so rather than "check your inbox".
    const sent = await sendSignupConfirmEmail({ to: email, confirmUrl, formName: form.name });
    if (!sent) {
      return NextResponse.json({ error: "We could not send the confirmation email just now. Please try again in a few minutes." }, { status: 503 });
    }
    return NextResponse.json({ pending: true, message: "Almost there: check your inbox and click the link to confirm." }, { status: 202 });
  }

  const previous = await FormSignup.findOne({ formId: form._id, email, status: "subscribed" }).sort({ createdAt: -1 }).select("rewardCode").lean();
  let rewardCode = "";
  try {
    rewardCode = await srv.rewardCodeFor(form, { email, firstName, previousCode: previous?.rewardCode });
  } catch (err) {
    console.error("[signup-forms] reward code failed:", err?.message || err);
  }

  const signup = previous
    ? await FormSignup.findOneAndUpdate(
        { _id: previous._id },
        { $set: { rewardCode, ...(firstName ? { firstName } : {}), ...(phone ? { phone } : {}), ...(birthday ? { birthday } : {}), ...(gender ? { gender } : {}) } },
        { returnDocument: "after" }
      ).lean()
    : (await FormSignup.create({ formId: form._id, email, firstName, phone, birthday, gender, status: "subscribed", rewardCode, consentText, ip: keptIp, pagePath })).toObject();

  if (!previous) await srv.bumpFormStat(form._id, "signups");
  await recordSubmission({ email, sourcePage: String(form.afterSignup?.sourceName || form.name).slice(0, 100), ip, userAgent, name: firstName || undefined });

  scheduleCapture("sign-up form", async () => srv.afterSignupTasks(form, signup));

  return NextResponse.json(
    { message: previous ? "You're already subscribed! Thank you." : "You're now on the list. Welcome!", couponCode: rewardCode || "", firstName },
    { status: previous ? 200 : 201 }
  );
}
