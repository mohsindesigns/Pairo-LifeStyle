import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import Customer from "@/models/Customer";

export const dynamic = "force-dynamic";

// GET /api/signup-forms/context: what the storefront needs for the "Who" display rules that it
// cannot know by itself: the visitor's country (from the CDN header, the same one visitor
// analytics uses) and whether a signed-in customer already opted in to marketing emails.
export async function GET(req) {
  const country = String(req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || "")
    .slice(0, 2)
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  let customerOptedIn = false;
  try {
    const session = await getServerSession(authOptions);
    const u = session?.user;
    if (u?.id && !u.isStaff && !u.isAffiliate && mongoose.isValidObjectId(String(u.id))) {
      await dbConnect();
      const c = await Customer.findById(u.id).select("marketingOptIn").lean();
      customerOptedIn = Boolean(c?.marketingOptIn);
    }
  } catch {
    // no session: not opted in
  }
  return NextResponse.json({ country: country === "XX" || country === "T1" ? "" : country, customerOptedIn }, { headers: { "Cache-Control": "private, no-store" } });
}
