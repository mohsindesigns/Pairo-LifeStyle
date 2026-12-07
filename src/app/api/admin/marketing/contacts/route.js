import { NextResponse } from "next/server";
import MarketingContact from "@/models/MarketingContact";
import { SOURCE_TYPES, CONTACT_STATUSES } from "@/lib/marketing/sources";
import { isEmailSuppressed, NOT_ERASED } from "@/lib/marketing/segments";
import { captureContact, addToList, normalizeEmail, logActivity } from "@/lib/marketing/contacts";
import { manualConsentText } from "@/components/admin/marketing/audience/constants";
import {
  requireMarketing, buildContactFilter, andOf, SORTS, LAST_ACTIVITY_EXPR, ROW_PROJECTION, shapeRow,
  errorResponse, jsonError, readJson, cleanName, cleanTags, isObjectId,
} from "./_lib/audience-server";

export const dynamic = "force-dynamic";

const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

// GET /api/admin/marketing/contacts?q=&category=&status=&tag=&list=&segment=&sort=&page=&pageSize=&withTags=1
// -> { contacts, total, page, pageSize, counts: { categories: { all, <type>... }, statuses: { all, <status>... } }, tags? }
// Category counts honour every filter except the category; status counts every filter except the status.
export async function GET(req) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const sp = new URL(req.url).searchParams;
    const { filter, parts } = await buildContactFilter(sp);
    const pageSize = Math.min(100, Math.max(5, int(sp.get("pageSize"), 25)));
    const page = Math.min(100000, Math.max(1, int(sp.get("page"), 1)));
    const sortKey = Object.prototype.hasOwnProperty.call(SORTS, sp.get("sort")) ? sp.get("sort") : "newest";

    const rowsPipeline = [{ $match: filter }];
    if (sortKey.includes("activity")) rowsPipeline.push({ $addFields: { lastActivityAt: LAST_ACTIVITY_EXPR } });
    rowsPipeline.push(
      { $sort: SORTS[sortKey] },
      { $skip: (page - 1) * pageSize },
      { $limit: pageSize },
      { $project: { ...ROW_PROJECTION, lastActivityAt: LAST_ACTIVITY_EXPR } }
    );

    const statusMatch = parts.status ? [{ $match: parts.status }] : [];
    const categoryValue = parts.category ? parts.category["sources.type"] : null;
    const countsPipeline = [
      { $match: andOf(parts.base) },
      { $project: { status: 1, types: { $setUnion: [{ $ifNull: ["$sources.type", []] }, []] } } },
      {
        $facet: {
          categories: [...statusMatch, { $unwind: "$types" }, { $group: { _id: "$types", n: { $sum: 1 } } }],
          categoryAll: [...statusMatch, { $count: "n" }],
          statuses: [...(categoryValue ? [{ $match: { types: categoryValue } }] : []), { $group: { _id: "$status", n: { $sum: 1 } } }],
        },
      },
    ];

    const [rows, [facets], tags] = await Promise.all([
      MarketingContact.aggregate(rowsPipeline).allowDiskUse(true),
      MarketingContact.aggregate(countsPipeline).allowDiskUse(true),
      sp.get("withTags") === "1"
        ? MarketingContact.aggregate([
            { $match: { ...NOT_ERASED, "tags.0": { $exists: true } } },
            { $unwind: "$tags" },
            { $group: { _id: "$tags", n: { $sum: 1 } } },
            { $sort: { n: -1, _id: 1 } },
            { $limit: 300 },
          ])
        : null,
    ]);

    const categories = { all: facets?.categoryAll?.[0]?.n || 0 };
    for (const t of SOURCE_TYPES) categories[t] = 0;
    for (const c of facets?.categories || []) if (c._id in categories) categories[c._id] = c.n;
    const statuses = { all: 0 };
    for (const s of CONTACT_STATUSES) statuses[s] = 0;
    for (const s of facets?.statuses || []) {
      if (s._id in statuses) statuses[s._id] = s.n;
      statuses.all += s.n;
    }
    const total = categoryValue ? categories[categoryValue] : categories.all;

    return NextResponse.json({
      contacts: rows.map(shapeRow),
      total,
      page,
      pageSize,
      sort: sortKey,
      counts: { categories, statuses },
      ...(tags ? { tags: tags.map((t) => ({ tag: t._id, count: t.n })) } : {}),
    });
  } catch (e) {
    return errorResponse(e, "contacts.list");
  }
}

// POST /api/admin/marketing/contacts  { email, firstName, lastName, phone, tags, listIds, subscribe, attest, notes }
// Manual add. "subscribe" requires attest === true (the admin confirms the person gave permission).
export async function POST(req) {
  const auth = await requireMarketing("create");
  if (auth.response) return auth.response;
  try {
    const body = await readJson(req);
    const email = normalizeEmail(String(body.email || ""));
    if (!email) return jsonError("Enter a valid email address.", 400, { field: "email" });
    const subscribe = body.subscribe === true;
    if (subscribe && body.attest !== true) {
      return jsonError("Tick the box confirming this person gave permission to be emailed, or add them as not subscribed.", 400, { field: "attest" });
    }
    const listIds = (Array.isArray(body.listIds) ? body.listIds : []).map(String);
    if (listIds.some((id) => !isObjectId(id))) return jsonError("Invalid list.", 400, { field: "listIds" });

    if (await isEmailSuppressed(email)) {
      return jsonError("This address was erased at the person's request and is suppressed. It can't be added again.", 409, { code: "suppressed" });
    }
    const existing = await MarketingContact.findOne({ email }).select("_id").lean();
    if (existing) return jsonError("A contact with this email already exists.", 409, { code: "exists", contactId: String(existing._id) });

    const staffEmail = auth.session.user.email || "an admin";
    const { contact } = await captureContact({
      email,
      firstName: cleanName(body.firstName),
      lastName: cleanName(body.lastName),
      phone: cleanName(body.phone, 50),
      source: { type: "manual", label: `Added by ${staffEmail}` },
      consent: subscribe ? { method: "manual", text: manualConsentText(staffEmail) } : undefined,
      tags: cleanTags(body.tags),
    });

    for (const id of listIds) {
      try {
        await addToList([contact._id], id);
      } catch (e) {
        if (e?.status !== 404 && e?.status !== 400) throw e;
      }
    }
    const notes = String(body.notes || "").trim().slice(0, 5000);
    if (notes) {
      await MarketingContact.updateOne({ _id: contact._id }, { $set: { notes } });
      await logActivity(contact._id, "note", { text: notes.slice(0, 300), by: staffEmail });
    }
    return NextResponse.json({ success: true, contact: { _id: String(contact._id), email: contact.email } }, { status: 201 });
  } catch (e) {
    if (e?.code === 11000) return jsonError("A contact with this email already exists.", 409, { code: "exists" });
    return errorResponse(e, "contacts.create");
  }
}

