import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { can } from "@/lib/rbac";
import dbConnect from "@/lib/db";
import EmailMessage from "@/models/EmailMessage";
import MarketingContact from "@/models/MarketingContact";

// GET /api/admin/marketing/messages/[id]: one logged email with its final HTML (for the preview),
// its clicks, and short summaries of the contact and the campaign / automation it belongs to.
// The token and the worker lock are never returned.

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(session.user, "marketing.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(String(id || ""))) return NextResponse.json({ error: "Invalid message id" }, { status: 400 });

  try {
    await dbConnect();
    const message = await EmailMessage.findById(id).select("-lockId").lean();
    if (!message) return NextResponse.json({ error: "Message not found" }, { status: 404 });
    // The sent HTML embeds the token in its unsubscribe / preferences / click / pixel URLs. Anyone
    // holding it can unsubscribe or *resubscribe* the person on the public preferences page, so it
    // is blanked out here (the preview's links then just lead to the home page).
    const { token } = message;
    delete message.token;
    if (token) {
      for (const k of ["html", "text"]) {
        if (typeof message[k] === "string") message[k] = message[k].split(token).join("redacted");
      }
    }

    const db = mongoose.connection;
    const [contact, campaign, automation] = await Promise.all([
      message.contactId ? MarketingContact.findById(message.contactId).select("email firstName lastName status").lean() : null,
      message.campaignId ? db.collection("emailcampaigns").findOne({ _id: message.campaignId }, { projection: { name: 1, status: 1 } }) : null,
      message.automationId ? db.collection("emailautomations").findOne({ _id: message.automationId }, { projection: { name: 1, status: 1 } }) : null,
    ]);
    if (Array.isArray(message.clicks) && message.clicks.length > 100) message.clicks = message.clicks.slice(-100);

    return NextResponse.json({ message, contact, campaign, automation }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[marketing] message detail failed:", err);
    return NextResponse.json({ error: "Could not load the message" }, { status: 500 });
  }
}
