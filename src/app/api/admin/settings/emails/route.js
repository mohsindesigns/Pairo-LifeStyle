import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import SiteConfig from "@/models/SiteConfig";
import { cleanEmailText, EMAIL_TEXT_BY_KEY } from "@/lib/emailText";
import { forgetSavedEmailText } from "@/lib/email";

export const dynamic = "force-dynamic";

// Settings > Emails: the saved wording of the customer emails (src/lib/emailText.js).
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await dbConnect();
  const doc = await SiteConfig.findOne({ key: "main" }).select("emailText").lean();
  return NextResponse.json({ success: true, emailText: cleanEmailText(doc?.emailText) });
}

/** { key, text: { subject, heading, intro } } saves one email; an empty field goes back to the default. */
export async function PUT(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const key = typeof body?.key === "string" ? body.key : "";
  if (!Object.hasOwn(EMAIL_TEXT_BY_KEY, key)) return NextResponse.json({ error: "Unknown email." }, { status: 400 });
  const cleaned = cleanEmailText({ [key]: body?.text || {} });
  try {
    await dbConnect();
    const update = cleaned[key]
      ? { $set: { [`emailText.${key}`]: cleaned[key] } }
      : { $unset: { [`emailText.${key}`]: "" } };
    const doc = await SiteConfig.findOneAndUpdate({ key: "main" }, update, { upsert: true, new: true }).select("emailText").lean();
    forgetSavedEmailText();
    return NextResponse.json({ success: true, emailText: cleanEmailText(doc?.emailText) });
  } catch (e) {
    console.error("[Email wording save]", e);
    return NextResponse.json({ error: "The wording could not be saved." }, { status: 500 });
  }
}
