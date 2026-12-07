// GET  /api/admin/marketing/campaigns/audience?consentMode=opted_in
//      → the choices for the audience step with live eligible counts: categories, lists, segments, tags
// POST /api/admin/marketing/campaigns/audience  { audience }
//      → { count, optedIn, suppressed, sample } for the live recipient counter
import mongoose from "mongoose";
import dbConnect from "@/lib/db";
import MarketingContact from "@/models/MarketingContact";
import MarketingList from "@/models/MarketingList";
import { SOURCES, SOURCE_TYPES, SUPPRESSED_STATUSES } from "@/lib/marketing/sources";
import { buildAudienceFilter, consentFilter } from "@/lib/marketing/segments";
import { campaignAudienceFilter, hasAudienceSelection, sanitizeCampaignPatch } from "@/lib/marketing/campaigns";
import { guard, ok, bad, readJson, serverError } from "../_lib/http";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const mode = new URL(req.url).searchParams.get("consentMode") === "all_eligible" ? "all_eligible" : "opted_in";
  try {
    await dbConnect();
    const gate = consentFilter(mode);
    const [byType, tagRows, lists, total, totalAll] = await Promise.all([
      MarketingContact.aggregate([
        { $match: gate },
        { $project: { types: { $setUnion: [{ $ifNull: ["$sources.type", []] }, []] } } },
        { $unwind: "$types" },
        { $group: { _id: "$types", n: { $sum: 1 } } },
      ]),
      MarketingContact.aggregate([
        { $match: { ...gate, "tags.0": { $exists: true } } },
        { $unwind: "$tags" },
        { $group: { _id: "$tags", n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 200 },
      ]),
      MarketingList.find({}).select("name description type color contactCount").sort({ name: 1 }).limit(200).lean(),
      MarketingContact.countDocuments(gate),
      MarketingContact.countDocuments({ status: { $in: ["subscribed", "not_subscribed"] } }),
    ]);
    const typeCounts = new Map(byType.map((r) => [r._id, r.n]));
    const listCounts = await Promise.all(lists.map(async (l) => {
      try {
        return await MarketingContact.countDocuments(await buildAudienceFilter({ lists: [String(l._id)], consentMode: mode }));
      } catch {
        return null;
      }
    }));
    const shaped = lists.map((l, i) => ({
      _id: String(l._id), name: l.name, description: l.description || "", type: l.type === "segment" ? "segment" : "static",
      color: l.color || "", count: listCounts[i],
    }));
    return ok({
      consentMode: mode,
      total,
      totalAllEligible: totalAll,
      categories: SOURCE_TYPES.map((type) => ({ type, label: SOURCES[type].label, description: SOURCES[type].description, count: typeCounts.get(type) || 0 })),
      lists: shaped.filter((l) => l.type === "static"),
      segments: shaped.filter((l) => l.type === "segment"),
      tags: tagRows.map((t) => ({ tag: t._id, count: t.n })),
    });
  } catch (err) {
    return serverError(err, "audience options");
  }
}

function sameFilter(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function POST(req) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const body = await readJson(req);
  if (!body) return bad("Send { audience }");
  const { patch, errors } = sanitizeCampaignPatch({ audience: body.audience || {} });
  if (Object.keys(errors).length) return bad(Object.values(errors)[0], 400, { errors });
  const audience = patch.audience;
  const limit = Math.min(25, Math.max(1, Number(body.limit) || 8));
  try {
    await dbConnect();
    const selected = audience.everyone || hasAudienceSelection(audience);
    if (!selected) return ok({ count: 0, optedIn: 0, suppressed: 0, sample: [], selected: false });

    const filter = await campaignAudienceFilter(audience);
    const optedInFilter = await campaignAudienceFilter({ ...audience, consentMode: "opted_in" });
    const [count, optedIn, sample] = await Promise.all([
      MarketingContact.countDocuments(filter),
      MarketingContact.countDocuments(optedInFilter),
      MarketingContact.find(filter).select("email firstName lastName status sources.type tags").sort({ createdAt: -1 }).limit(limit).lean(),
    ]);

    // How many people in the selection are left out because they unsubscribed, bounced or
    // complained: the selection without its consent gate, restricted to those statuses.
    let suppressed = null;
    try {
      const raw = await buildAudienceFilter(audience);
      const gate = consentFilter(audience.consentMode);
      let rest = null;
      if (sameFilter(raw, gate)) rest = {};
      else if (Array.isArray(raw?.$and) && sameFilter(raw.$and[0], gate)) rest = raw.$and.length === 2 ? raw.$and[1] : { $and: raw.$and.slice(1) };
      if (rest) suppressed = await MarketingContact.countDocuments({ $and: [rest, { status: { $in: SUPPRESSED_STATUSES } }] });
    } catch {
      suppressed = null;
    }

    return ok({
      selected: true,
      count, optedIn, notOptedIn: Math.max(0, count - optedIn), suppressed,
      sample: sample.map((c) => ({
        _id: String(c._id), email: c.email, name: [c.firstName, c.lastName].filter(Boolean).join(" "), status: c.status,
        categories: [...new Set((c.sources || []).map((s) => s.type))], tags: c.tags || [],
      })),
    });
  } catch (err) {
    if (err?.status === 400 || err instanceof mongoose.Error.CastError) return bad(err.message);
    return serverError(err, "audience preview");
  }
}
