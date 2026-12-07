import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import MarketingList from "@/models/MarketingList";
import { NOT_ERASED } from "@/lib/marketing/segments";
import { csvRow } from "@/components/admin/marketing/audience/csv";
import { logAction } from "@/lib/audit";
import { requireMarketing, buildContactFilter, errorResponse, jsonError, isObjectId } from "../_lib/audience-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HEADER = [
  "email", "first_name", "last_name", "phone", "status", "categories", "tags", "lists",
  "orders", "spent", "emails_sent", "opens", "clicks", "last_order_at", "consent_method", "consent_at",
  "unsubscribed_at", "created_at",
];

const iso = (d) => (d ? new Date(d).toISOString() : "");

async function streamCsv(req, session, filter, label) {
  const lists = await MarketingList.find({ type: "static" }).select("name").lean();
  const listName = new Map(lists.map((l) => [String(l._id), l.name]));
  const cursor = MarketingContact.find(filter)
    .select("email firstName lastName phone status sources.type tags lists stats consent.method consent.at unsubscribedAt createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .lean()
    .batchSize(1000)
    .cursor();
  const encoder = new TextEncoder();
  let count = 0;
  const stream = new ReadableStream({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode("﻿" + csvRow(HEADER)));
        let buf = "";
        for await (const c of cursor) {
          buf += csvRow([
            c.email, c.firstName, c.lastName, c.phone, c.status,
            [...new Set((c.sources || []).map((s) => s.type))].join(";"),
            (c.tags || []).join(";"),
            (c.lists || []).map((l) => listName.get(String(l))).filter(Boolean).join(";"),
            c.stats?.orders || 0, c.stats?.spent || 0, c.stats?.emailsSent || 0, c.stats?.opens || 0, c.stats?.clicks || 0,
            iso(c.stats?.lastOrderAt), c.consent?.method || "", iso(c.consent?.at), iso(c.unsubscribedAt), iso(c.createdAt),
          ]);
          count++;
          if (buf.length > 64 * 1024) {
            controller.enqueue(encoder.encode(buf));
            buf = "";
          }
        }
        if (buf) controller.enqueue(encoder.encode(buf));
        controller.close();
        logAction(req, session, "EXPORT_MARKETING_CONTACTS", "marketing", { message: `Exported ${count} contacts`, count, label });
      } catch (e) {
        console.error("[marketing:contacts.export]", e);
        controller.error(e);
      }
    },
    cancel() {
      cursor.close().catch(() => {});
    },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contacts-${label}-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function labelFor(input) {
  const get = (k) => (input instanceof URLSearchParams ? input.get(k) : input?.[k]);
  return String(get("category") || (get("segment") ? "segment" : get("list") ? "list" : "") || get("status") || "all").replace(/[^a-z_]/gi, "").slice(0, 30) || "all";
}

// GET /api/admin/marketing/contacts/export?q=&category=&status=&tag=&list=&segment=  -> CSV of every matching contact
export async function GET(req) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const sp = new URL(req.url).searchParams;
    const { filter } = await buildContactFilter(sp);
    return streamCsv(req, auth.session, filter, labelFor(sp));
  } catch (e) {
    return errorResponse(e, "contacts.export");
  }
}

// POST { ids: [...] } (the selected rows) or { filter: {...} }  -> CSV
export async function POST(req) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return jsonError("The request body must be JSON.", 400);
    if (Array.isArray(body.ids)) {
      const ids = [...new Set(body.ids.map(String))];
      if (!ids.length) return jsonError("Select at least one contact.", 400);
      if (ids.length > 50000 || ids.some((i) => !isObjectId(i))) return jsonError("Invalid selection.", 400);
      return streamCsv(req, auth.session, { $and: [NOT_ERASED, { _id: { $in: ids.map((i) => new mongoose.Types.ObjectId(i)) } }] }, "selection");
    }
    const { filter } = await buildContactFilter(body.filter || {});
    return streamCsv(req, auth.session, filter, labelFor(body.filter || {}));
  } catch (e) {
    return errorResponse(e, "contacts.export");
  }
}
