// GET /api/admin/marketing/campaigns/[id]/recipients/export?filter=opened&q=  → CSV of the recipients
import dbConnect from "@/lib/db";
import EmailCampaign from "@/models/EmailCampaign";
import EmailMessage from "@/models/EmailMessage";
import MarketingContact from "@/models/MarketingContact";
import { recipientsQuery, RECIPIENT_FILTERS } from "@/lib/marketing/campaigns";
import { guard, bad, idFrom, serverError } from "../../../_lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const COLUMNS = ["email", "first_name", "last_name", "status", "skip_reason", "error", "sent_at", "opened_at", "opens", "clicked_at", "clicks", "unsubscribed_at"];

// Quote every cell; neutralise spreadsheet formulas (CSV injection).
function cell(v) {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function slug(s) {
  return String(s || "campaign").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "campaign";
}

export async function GET(req, { params }) {
  const g = await guard("marketing.edit");
  if (g.res) return g.res;
  const id = await idFrom(params);
  if (!id) return bad("Invalid campaign id");
  const sp = new URL(req.url).searchParams;
  const filter = sp.get("filter") || "all";
  if (!RECIPIENT_FILTERS[filter]) return bad("Unknown recipient filter");

  try {
    await dbConnect();
    const campaign = await EmailCampaign.findById(id).select("name").lean();
    if (!campaign) return bad("Campaign not found", 404);
    const match = recipientsQuery(id, { filter, q: sp.get("q") || "" });
    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode("﻿" + COLUMNS.join(",") + "\r\n"));
          let lastId = null;
          for (;;) {
            const q = lastId ? { ...match, _id: { $gt: lastId } } : match;
            const rows = await EmailMessage.find(q)
              .select("to contactId status skipReason error sentAt openedAt openCount clickedAt clickCount unsubscribedAt")
              .sort({ _id: 1 }).limit(1000).lean();
            if (!rows.length) break;
            const contacts = await MarketingContact.find({ _id: { $in: rows.map((r) => r.contactId).filter(Boolean) } }).select("firstName lastName").lean();
            const byId = new Map(contacts.map((c) => [String(c._id), c]));
            let chunk = "";
            for (const r of rows) {
              const c = byId.get(String(r.contactId)) || {};
              chunk += [r.to, c.firstName, c.lastName, r.status, r.skipReason, r.error, r.sentAt, r.openedAt, r.openCount || 0, r.clickedAt, r.clickCount || 0, r.unsubscribedAt].map(cell).join(",") + "\r\n";
            }
            controller.enqueue(encoder.encode(chunk));
            lastId = rows[rows.length - 1]._id;
            if (rows.length < 1000) break;
          }
          controller.close();
        } catch (err) {
          console.error("[campaigns api] export:", err);
          controller.error(err);
        }
      },
    });

    const date = new Date().toISOString().slice(0, 10);
    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug(campaign.name)}-${filter}-recipients-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return serverError(err, "export");
  }
}
