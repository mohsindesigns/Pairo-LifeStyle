import { NextResponse } from "next/server";
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import SignupForm from "@/models/SignupForm";
import { checkRateLimit } from "@/lib/rateLimit";
import { bumpFormStat } from "@/lib/signupForms/server";

export const dynamic = "force-dynamic";

// POST /api/signup-forms/view { formId }: the storefront showed this sign-up form once. Counted per
// form per day for the Views / Rate columns. Rate-limited per IP; unknown or draft forms are ignored.
export async function POST(req) {
  try {
    const rate = await checkRateLimit(req, { limit: 40, window: 60, keyPrefix: "SIGNUP_FORM_VIEW" });
    if (!rate.success) return NextResponse.json({ ok: false }, { status: 429 });
    const body = await req.json().catch(() => ({}));
    const formId = String(body?.formId || "");
    if (!mongoose.isValidObjectId(formId)) return NextResponse.json({ ok: false }, { status: 400 });
    await dbConnect();
    const live = await SignupForm.exists({ _id: formId, status: "live", isDeleted: { $ne: true } });
    if (live) await bumpFormStat(formId, "views");
    return NextResponse.json({ ok: Boolean(live) });
  } catch (err) {
    console.error("[signup-forms:view]", err?.message || err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
