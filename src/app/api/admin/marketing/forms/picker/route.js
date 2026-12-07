import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import SignupForm from "@/models/SignupForm";

export const dynamic = "force-dynamic";

// GET /api/admin/marketing/forms/picker?type=footer|section -> { forms: [{ _id, name, type, status }] }
// The "Use form" pickers in Settings › General › Footer and in the page builder. Staff who can
// open either screen may list the forms' names (nothing else of them).
export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const u = session.user;
  if (!(can(u, "marketing.view") || can(u, "settings.view") || can(u, "pages.view"))) {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }
  try {
    await dbConnect();
    const type = new URL(req.url).searchParams.get("type");
    const q = { isDeleted: { $ne: true } };
    if (["popup", "slidein", "topbar", "footer", "section"].includes(type)) q.type = type;
    const forms = await SignupForm.find(q).select("name type status").sort({ name: 1 }).lean();
    return NextResponse.json({ forms: forms.map((f) => ({ _id: String(f._id), name: f.name, type: f.type, status: f.status })) });
  } catch (e) {
    console.error("[signup-forms:picker]", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
