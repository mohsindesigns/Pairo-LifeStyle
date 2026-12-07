import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import SiteConfig from "@/models/SiteConfig";
import { cleanCookieConsent } from "@/lib/cookieConsentText";

export const dynamic = "force-dynamic";

// Settings > Notices & Consent: the cookie consent banner's wording.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await dbConnect();
  const doc = await SiteConfig.findOne({ key: "main" }).select("notices").lean();
  return NextResponse.json({ success: true, cookieConsent: cleanCookieConsent(doc?.notices?.cookieConsent) });
}

export async function PUT(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "settings.edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const cookieConsent = cleanCookieConsent(body?.cookieConsent);
  try {
    await dbConnect();
    await SiteConfig.findOneAndUpdate({ key: "main" }, { $set: { "notices.cookieConsent": cookieConsent } }, { upsert: true });
    revalidatePath("/", "layout");
    return NextResponse.json({ success: true, cookieConsent });
  } catch (e) {
    console.error("[Notices save]", e);
    return NextResponse.json({ error: "The notices could not be saved." }, { status: 500 });
  }
}
