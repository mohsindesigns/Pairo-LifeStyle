// GET  /api/admin/marketing/campaigns  list (status tab, search, pagination) + counts per status
// POST /api/admin/marketing/campaigns  create a draft (defaults from Marketing settings)
import dbConnect from "@/lib/db";
import EmailCampaign, { CAMPAIGN_STATUSES } from "@/models/EmailCampaign";
import { getMarketingSettings } from "@/lib/marketing/settings";
import {
  countCampaignAudience, publicCampaign, sanitizeCampaignPatch, statsForCampaigns,
} from "@/lib/marketing/campaigns";
import { guard, ok, bad, readJson, serverError } from "./_lib/http";

export const dynamic = "force-dynamic";

const LIST_FIELDS = "name subject preheader status scheduledAt startedAt sentAt cancelledAt createdAt updatedAt stats audience error enqueue.state";

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(req) {
  const g = await guard("marketing.view");
  if (g.res) return g.res;
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status") || "all";
  if (status !== "all" && !CAMPAIGN_STATUSES.includes(status)) return bad("Unknown status filter");
  const q = String(sp.get("q") || "").trim().slice(0, 100);
  const page = Math.max(1, parseInt(sp.get("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(sp.get("pageSize") || "20", 10) || 20));
  const sort = sp.get("sort") === "name" ? { name: 1, _id: 1 } : { updatedAt: -1, _id: -1 };

  try {
    await dbConnect();
    const base = {};
    if (q) {
      const rx = { $regex: escapeRegex(q), $options: "i" };
      base.$or = [{ name: rx }, { subject: rx }];
    }
    const match = status === "all" ? base : { ...base, status };
    const [rows, total, grouped] = await Promise.all([
      EmailCampaign.find(match).select(LIST_FIELDS).sort(sort).skip((page - 1) * pageSize).limit(pageSize).lean(),
      EmailCampaign.countDocuments(match),
      EmailCampaign.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);
    const counts = { all: 0 };
    for (const s of CAMPAIGN_STATUSES) counts[s] = 0;
    for (const r of grouped) {
      counts[r._id] = r.n;
      counts.all += r.n;
    }

    const started = rows.filter((r) => !["draft", "scheduled"].includes(r.status)).map((r) => r._id);
    const stats = await statsForCampaigns(started);
    const campaigns = await Promise.all(rows.map(async (r) => {
      const c = publicCampaign(r);
      const s = stats.get(String(r._id));
      // Editable = draft / scheduled, or failed before a single message was created.
      c.editable = ["draft", "scheduled"].includes(r.status) || (r.status === "failed" && !(s?.total > 0));
      if (s) {
        c.metrics = { recipients: s.total, delivered: s.delivered, openRate: s.openRate, clickRate: s.clickRate, uniqueOpens: s.uniqueOpens, uniqueClicks: s.uniqueClicks, pending: s.queued + s.sending };
      } else if (["draft", "scheduled", "failed"].includes(r.status)) {
        let audienceSize = null;
        try { audienceSize = await countCampaignAudience(r.audience); } catch { audienceSize = null; }
        c.metrics = { recipients: audienceSize, estimated: true };
      } else {
        c.metrics = { recipients: r.stats?.recipients || 0 };
      }
      return c;
    }));
    return ok({ campaigns, total, page, pageSize, counts });
  } catch (err) {
    return serverError(err, "list");
  }
}

export async function POST(req) {
  const g = await guard("marketing.create");
  if (g.res) return g.res;
  const body = await readJson(req);
  if (!body) return bad("Send the campaign details as a JSON object.", 400);
  const { patch, errors } = sanitizeCampaignPatch(body);
  if (Object.keys(errors).length) return bad(Object.values(errors)[0], 400, { errors });
  try {
    const settings = await getMarketingSettings();
    const stamp = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const doc = await EmailCampaign.create({
      name: patch.name || `Untitled campaign · ${stamp}`,
      subject: patch.subject || "",
      preheader: patch.preheader || "",
      fromName: patch.fromName ?? settings.fromName ?? "",
      fromEmail: patch.fromEmail ?? settings.fromEmail ?? "",
      replyTo: patch.replyTo ?? settings.replyTo ?? "",
      blocks: patch.blocks || [],
      design: patch.design || {},
      templateId: patch.templateId || undefined,
      audience: patch.audience || { consentMode: "opted_in" },
      utm: patch.utm || {
        enabled: true,
        source: settings.defaultUtm?.source || "email",
        medium: settings.defaultUtm?.medium || "email",
        campaign: "",
      },
      status: "draft",
      createdBy: g.staffId,
      updatedBy: g.staffId,
    });
    return ok({ campaign: publicCampaign(doc.toObject()) }, 201);
  } catch (err) {
    return serverError(err, "create");
  }
}
