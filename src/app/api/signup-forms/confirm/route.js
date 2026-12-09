import dbConnect from "@/lib/db";
import Submission from "@/models/Submission";
import { escapeHtml } from "@/lib/sanitize";
import { scheduleCapture } from "@/lib/marketing/capture-hook";
import {
  FormSignup,
  afterSignupTasks,
  bumpFormStat,
  confirmRedirectPath,
  loadForm,
  readConfirmToken,
  rewardCodeFor,
} from "@/lib/signupForms/server";

export const dynamic = "force-dynamic";

// GET /api/signup-forms/confirm?t=<signed token>: the link in a double opt-in email. Confirms the
// sign-up (subscribes the contact, adds lists / tags / automation, makes the reward code) and shows
// a small thank-you page, or sends them to the form's thank-you page when it redirects.

function page(title, body, status = 200) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f3efe7;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#4a2e1d}
.card{background:#fff;max-width:440px;margin:24px;padding:40px 32px;border-radius:16px;box-shadow:0 20px 50px -20px rgba(0,0,0,.25);text-align:center}
h1{margin:0 0 12px;font-size:22px;text-transform:uppercase;letter-spacing:.02em}p{margin:0 0 14px;color:#6f655b;line-height:1.6}
.code{display:inline-block;margin:4px 0 18px;padding:10px 18px;border:2px dashed #4a2e1d;border-radius:10px;font-weight:700;letter-spacing:.12em;font-size:18px;color:#4a2e1d}
a.btn{display:inline-block;background:#000;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase}</style></head>
<body><div class="card">${body}</div></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(req) {
  const token = new URL(req.url).searchParams.get("t") || "";
  const id = readConfirmToken(token);
  if (!id) {
    return page("Link expired", `<h1>This link has expired</h1><p>Confirmation links work for 7 days. Sign up again and we will send you a new one.</p><a class="btn" href="/">Back to the shop</a>`, 400);
  }
  try {
    await dbConnect();
    const signup = await FormSignup.findById(id).lean();
    if (!signup) return page("Not found", `<h1>We could not find that sign-up</h1><p>Please sign up again.</p><a class="btn" href="/">Back to the shop</a>`, 404);
    const form = await loadForm(signup.formId, { liveOnly: false });
    if (!form) return page("Not found", `<h1>We could not find that sign-up</h1><p>Please sign up again.</p><a class="btn" href="/">Back to the shop</a>`, 404);

    let done = signup;
    if (signup.status === "pending") {
      // Someone who already subscribed through this form keeps the code they were given (no new
      // personal code per confirmation) and is counted once, as without double opt-in.
      const previous = await FormSignup.findOne({ formId: signup.formId, email: signup.email, status: "subscribed", _id: { $ne: signup._id } })
        .sort({ createdAt: -1 })
        .select("rewardCode")
        .lean();
      let rewardCode = "";
      try {
        rewardCode = await rewardCodeFor(form, { email: signup.email, firstName: signup.firstName, previousCode: previous?.rewardCode });
      } catch (err) {
        console.error("[signup-forms] reward code failed:", err?.message || err);
      }
      // Only the first click confirms (a second click, or a link scanner, finds it done).
      const updated = await FormSignup.findOneAndUpdate(
        { _id: signup._id, status: "pending" },
        { $set: { status: "subscribed", confirmedAt: new Date(), rewardCode } },
        { returnDocument: "after" }
      ).lean();
      if (updated) {
        done = updated;
        if (!previous) await bumpFormStat(form._id, "signups");
        const existing = await Submission.exists({ email: signup.email, sourceForm: "Email Subscriber", isDeleted: false });
        if (!existing) {
          await Submission.create({
            name: signup.firstName || signup.email.split("@")[0],
            email: signup.email,
            message: "Newsletter subscription",
            sourceForm: "Email Subscriber",
            sourcePage: String(form.afterSignup?.sourceName || form.name).slice(0, 100),
            status: "Read",
            priority: "Low",
            ipAddress: signup.ip || undefined,
          });
        }
        scheduleCapture("sign-up form confirmation", async () => afterSignupTasks(form, updated));
      } else {
        done = (await FormSignup.findById(id).lean()) || signup;
      }
    }

    const success = form.afterSignup?.success || {};
    // A shop page only; the code goes along as ?code= (the visitor sees it nowhere else).
    const target = success.mode === "redirect" ? confirmRedirectPath(success.redirectUrl, done.rewardCode) : "";
    if (target) {
      return new Response(null, { status: 303, headers: { Location: target, "Cache-Control": "no-store" } });
    }
    const title = String(success.title || "").trim() || "You're subscribed";
    const text = String(success.text || "").trim() || "Thanks for confirming. Watch your inbox for our next email.";
    const code = done.rewardCode ? `<p>Your code:</p><div class="code">${escapeHtml(done.rewardCode)}</div>` : "";
    return page(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${code}<div><a class="btn" href="/shop">Start shopping</a></div>`);
  } catch (err) {
    console.error("[signup-forms:confirm]", err?.message || err);
    return page("Something went wrong", `<h1>Something went wrong</h1><p>Please try the link again in a minute.</p>`, 500);
  }
}
