// GET /api/admin/marketing/campaigns/[id]/preview?contactId=  → { html, subject, preheader, from }
// The campaign rendered for a sample (or a chosen) contact; links are not tracked, unsubscribe is inert.
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import EmailCampaign from "@/models/EmailCampaign";
import MarketingContact from "@/models/MarketingContact";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { renderCampaignFor } from "@/lib/marketing/campaigns";
import { guard, ok, bad, idFrom, serverError } from "../../_lib/http";

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const contactId = new URL(req.url).searchParams.get("contactId");
  if (contactId && !mongoose.isValidObjectId(contactId)) return bad("Invalid contact id");
  try {
    await dbConnect();
    const campaign = await EmailCampaign.findById(id).lean();
    if (!campaign) return bad("Campaign not found", 404);
    const settings = await getMarketingSettings();
    const contact = contactId ? await MarketingContact.findById(contactId).select("email firstName lastName").lean() : null;
    const r = await renderCampaignFor(campaign, { contact: contact || undefined, settings, baseUrl: new URL(req.url).origin });
    return ok({
      html: r.html,
      subject: r.subject,
      preheader: campaign.preheader || "",
      from: { name: campaign.fromName || settings.fromName || "", email: campaign.fromEmail || settings.fromEmail || "" },
      contact: { email: r.contact.email, name: [r.contact.firstName, r.contact.lastName].filter(Boolean).join(" ") },
    });
  } catch (err) {
    return serverError(err, "preview");
  }
}
