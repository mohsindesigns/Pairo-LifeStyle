import { NextResponse } from "next/server";
import mongoose from "mongoose";
import MarketingContact from "@/models/MarketingContact";
import MarketingActivity from "@/models/MarketingActivity";
import MarketingList from "@/models/MarketingList";
import EmailMessage from "@/models/EmailMessage";
import { isSmtpConfigured } from "@/lib/email";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { addTags, removeTags, addToList, removeFromList, unsubscribeContact, resubscribeContact, normalizeTags, logActivity } from "@/lib/marketing/contacts";
import { ERASED_REASON } from "@/lib/marketing/segments";
import { manualConsentText } from "@/components/admin/marketing/audience/constants";
import { logAction } from "@/lib/audit";
import { requireMarketing, errorResponse, jsonError, readJson, cleanName, isObjectId, LAST_ACTIVITY_EXPR } from "../_lib/audience-server";
import { eraseContacts } from "../_lib/erase";

export const dynamic = "force-dynamic";

const MESSAGE_FIELDS = "kind status subject label to campaignId automationId sentAt createdAt scheduledFor openedAt openCount clickedAt clickCount sandbox skipReason error unsubscribedAt bouncedAt";

async function loadContact(id) {
  if (!isObjectId(id)) return null;
  const c = await MarketingContact.findById(id).lean();
  if (!c || c.unsubscribeReason === ERASED_REASON) return null;
  return c;
}

/** Names for campaign / automation ids, read through the raw collections (those models belong to other modules). */
async function namesFor(collection, ids) {
  const uniq = [...new Set(ids.filter(Boolean).map(String))].filter(isObjectId);
  if (!uniq.length) return {};
  try {
    const docs = await mongoose.connection
      .collection(collection)
      .find({ _id: { $in: uniq.map((i) => new mongoose.Types.ObjectId(i)) } }, { projection: { name: 1 } })
      .toArray();
    return Object.fromEntries(docs.map((d) => [String(d._id), d.name || ""]));
  } catch {
    return {};
  }
}

async function profilePayload(contact, { before } = {}) {
  const id = contact._id;
  const actFilter = { contactId: id };
  if (before && !Number.isNaN(new Date(before).getTime())) actFilter.at = { $lt: new Date(before) };
  const [activities, messages, lists, settings, [agg]] = await Promise.all([
    MarketingActivity.find(actFilter).sort({ at: -1, _id: -1 }).limit(101).lean(),
    EmailMessage.find({ $or: [{ contactId: id }, { to: contact.email }] }).select(MESSAGE_FIELDS).sort({ createdAt: -1 }).limit(50).lean(),
    contact.lists?.length ? MarketingList.find({ _id: { $in: contact.lists } }).select("name color type").lean() : [],
    getMarketingSettings().catch(() => null),
    MarketingContact.aggregate([{ $match: { _id: id } }, { $project: { lastActivityAt: LAST_ACTIVITY_EXPR } }]),
  ]);
  const [campaignNames, automationNames] = await Promise.all([
    namesFor("emailcampaigns", messages.map((m) => m.campaignId)),
    namesFor("emailautomations", messages.map((m) => m.automationId)),
  ]);
  const more = activities.length > 100;
  return {
    contact: {
      ...contact,
      _id: String(id),
      lists: lists.map((l) => ({ _id: String(l._id), name: l.name, color: l.color, type: l.type })),
      categories: [...new Set((contact.sources || []).map((s) => s.type))],
      lastActivityAt: agg?.lastActivityAt || contact.createdAt,
    },
    activities: activities.slice(0, 100).map((a) => ({ _id: String(a._id), type: a.type, data: a.data || {}, at: a.at })),
    moreActivities: more,
    messages: messages.map((m) => ({
      ...m,
      _id: String(m._id),
      campaignName: m.campaignId ? campaignNames[String(m.campaignId)] || "" : "",
      automationName: m.automationId ? automationNames[String(m.automationId)] || "" : "",
    })),
    delivery: {
      mode: settings?.deliveryMode || "sandbox",
      smtpConfigured: isSmtpConfigured(),
      physicalAddressSet: Boolean(settings?.physicalAddress),
    },
  };
}

// GET /api/admin/marketing/contacts/[id]?before=<ISO>  (before pages the activity timeline)
export async function GET(req, { params }) {
  const auth = await requireMarketing("view");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const contact = await loadContact(id);
    if (!contact) return jsonError("Contact not found.", 404);
    const before = new URL(req.url).searchParams.get("before");
    if (before) {
      const p = await profilePayload(contact, { before });
      return NextResponse.json({ activities: p.activities, moreActivities: p.moreActivities });
    }
    return NextResponse.json(await profilePayload(contact));
  } catch (e) {
    return errorResponse(e, "contacts.get");
  }
}

// PATCH /api/admin/marketing/contacts/[id]
// { firstName?, lastName?, phone?, notes?, tags?: string[] (the full set), lists?: id[] (full set of static lists),
//   action?: "unsubscribe" | "subscribe", attest?: true, reason? }
export async function PATCH(req, { params }) {
  const auth = await requireMarketing("edit");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const contact = await loadContact(id);
    if (!contact) return jsonError("Contact not found.", 404);
    const body = await readJson(req);
    const staffEmail = auth.session.user.email || "an admin";

    const set = {};
    for (const k of ["firstName", "lastName"]) if (typeof body[k] === "string") set[k] = cleanName(body[k]);
    if (typeof body.phone === "string") set.phone = cleanName(body.phone, 50);
    if (typeof body.notes === "string") {
      if (body.notes.length > 5000) return jsonError("Notes can be at most 5,000 characters.", 400, { field: "notes" });
      set.notes = body.notes.trim();
    }
    if (Object.keys(set).length) await MarketingContact.updateOne({ _id: contact._id }, { $set: set });
    if (set.notes !== undefined && set.notes !== (contact.notes || "") && set.notes) {
      await logActivity(contact._id, "note", { text: set.notes.slice(0, 300), by: staffEmail });
    }

    if (Array.isArray(body.tags)) {
      const next = normalizeTags(body.tags);
      const cur = contact.tags || [];
      const add = next.filter((t) => !cur.includes(t));
      const remove = cur.filter((t) => !next.includes(t));
      if (add.length) await addTags([contact._id], add);
      if (remove.length) await removeTags([contact._id], remove);
    }

    if (Array.isArray(body.lists)) {
      const next = [...new Set(body.lists.map(String))];
      if (next.some((l) => !isObjectId(l))) return jsonError("Invalid list.", 400, { field: "lists" });
      const cur = (contact.lists || []).map(String);
      for (const l of next.filter((x) => !cur.includes(x))) await addToList([contact._id], l);
      for (const l of cur.filter((x) => !next.includes(x))) {
        try {
          await removeFromList([contact._id], l);
        } catch (e) {
          // the list was deleted meanwhile: just drop the dangling id
          if (e?.status === 404) await MarketingContact.updateOne({ _id: contact._id }, { $pull: { lists: new mongoose.Types.ObjectId(l) } });
          else throw e;
        }
      }
    }

    if (body.action === "unsubscribe") {
      await unsubscribeContact(contact._id, { reason: cleanName(body.reason, 300) || `Unsubscribed by ${staffEmail}`, method: "admin" });
    } else if (body.action === "subscribe") {
      if (body.attest !== true) return jsonError("Confirm that this person gave permission to be emailed.", 400, { field: "attest" });
      await resubscribeContact(contact._id, { method: "manual", text: manualConsentText(staffEmail) });
    } else if (body.action !== undefined) {
      return jsonError(`Unknown action "${String(body.action)}".`, 400);
    }

    const fresh = await loadContact(id);
    return NextResponse.json({ success: true, ...(await profilePayload(fresh)) });
  } catch (e) {
    return errorResponse(e, "contacts.patch");
  }
}

// DELETE /api/admin/marketing/contacts/[id]  -> GDPR erase (see eraseContact).
export async function DELETE(req, { params }) {
  const auth = await requireMarketing("delete");
  if (auth.response) return auth.response;
  try {
    const { id } = await params;
    const contact = await loadContact(id);
    if (!contact) return jsonError("Contact not found.", 404);
    const result = await eraseContacts([contact]);
    await logAction(req, auth.session, "ERASE_MARKETING_CONTACT", "marketing", { message: "Contact erased (GDPR)", count: 1 }, String(contact._id));
    return NextResponse.json({ success: true, ...result });
  } catch (e) {
    return errorResponse(e, "contacts.delete");
  }
}
