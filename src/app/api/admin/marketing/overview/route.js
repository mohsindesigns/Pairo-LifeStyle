import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import dbConnect from "@/lib/db";
import { can } from "@/lib/rbac";
import { isSmtpConfigured } from "@/lib/email";
import { SOURCES, SOURCE_TYPES, CONTACT_STATUSES } from "@/lib/marketing/sources";
import { getMarketingSettings } from "@/lib/marketing/settings";
import { NOT_ERASED } from "@/lib/marketing/segments";
import MarketingContact from "@/models/MarketingContact";
import EmailMessage from "@/models/EmailMessage";
import EmailCampaign from "@/models/EmailCampaign";
import EmailAutomation from "@/models/EmailAutomation";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const DAY = 24 * 60 * 60 * 1000;
const GROWTH_DAYS = 90;
// Emails that count toward engagement KPIs: marketing sends. Tests and transactional mail are excluded.
const MARKETING_KINDS = ["campaign", "automation", "direct"];

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

function validTimeZone(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD of `date` in `timeZone`. */
function dayKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function pctChange(current, previous) {
  if (!previous) return current > 0 ? null : 0; // no baseline: a % change would be meaningless
  return ((current - previous) / previous) * 100;
}

function ratio(n, d) {
  return d > 0 ? n / d : null;
}

async function emailWindow(from, to) {
  const [row] = await EmailMessage.aggregate([
    { $match: { kind: { $in: MARKETING_KINDS }, status: "sent", sentAt: { $gte: from, $lt: to } } },
    {
      $group: {
        _id: null,
        sent: { $sum: 1 },
        sandbox: { $sum: { $cond: [{ $eq: ["$sandbox", true] }, 1, 0] } },
        opened: { $sum: { $cond: [{ $ifNull: ["$openedAt", false] }, 1, 0] } },
        clicked: { $sum: { $cond: [{ $ifNull: ["$clickedAt", false] }, 1, 0] } },
        unsubscribed: { $sum: { $cond: [{ $ifNull: ["$unsubscribedAt", false] }, 1, 0] } },
      },
    },
  ]);
  const r = row || { sent: 0, sandbox: 0, opened: 0, clicked: 0, unsubscribed: 0 };
  return {
    sent: r.sent,
    sandbox: r.sandbox,
    opened: r.opened,
    clicked: r.clicked,
    unsubscribed: r.unsubscribed,
    openRate: ratio(r.opened, r.sent),
    clickRate: ratio(r.clicked, r.sent),
    unsubscribeRate: ratio(r.unsubscribed, r.sent),
  };
}

function campaignRow(c) {
  const s = c.stats || {};
  const delivered = Number(s.sent) || 0;
  return {
    _id: String(c._id),
    name: c.name || "Untitled campaign",
    subject: c.subject || "",
    status: c.status || "draft",
    scheduledAt: c.scheduledAt || null,
    sentAt: c.sentAt || null,
    startedAt: c.startedAt || null,
    updatedAt: c.updatedAt || null,
    recipients: Number(s.recipients) || 0,
    sent: delivered,
    uniqueOpens: Number(s.uniqueOpens) || 0,
    uniqueClicks: Number(s.uniqueClicks) || 0,
    openRate: ratio(Number(s.uniqueOpens) || 0, delivered),
    clickRate: ratio(Number(s.uniqueClicks) || 0, delivered),
  };
}

function automationRow(a) {
  const s = a.stats || {};
  return {
    _id: String(a._id),
    name: a.name || "Untitled automation",
    status: a.status,
    triggerType: a.trigger?.type || null,
    enrolled: Number(s.enrolled) || 0,
    active: Number(s.active) || 0,
    completed: Number(s.completed) || 0,
    emailsSent: Number(s.emailsSent) || 0,
    opens: Number(s.opens) || 0,
    clicks: Number(s.clicks) || 0,
    updatedAt: a.updatedAt || null,
  };
}

// GET /api/admin/marketing/overview?tz=Europe/London
// -> { generatedAt, kpis, growth, categories, statuses, campaigns, automations, checklist, queue, deliveryMode, smtpConfigured }
export async function GET(req) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.isStaff) return json({ error: "Unauthorized" }, 401);
  if (!can(session.user, "marketing.view")) {
    return json({ error: 'Forbidden: your role needs the "marketing.view" permission.' }, 403);
  }

  try {
    await dbConnect();
    const timeZone = validTimeZone(new URL(req.url).searchParams.get("tz"));
    const now = new Date();
    const d30 = new Date(now.getTime() - 30 * DAY);
    const d60 = new Date(now.getTime() - 60 * DAY);
    const growthStart = new Date(now.getTime() - (GROWTH_DAYS - 1) * DAY);
    growthStart.setUTCHours(0, 0, 0, 0);
    const growthFrom = new Date(growthStart.getTime() - DAY); // a day of slack for time zones ahead of UTC

    const live = NOT_ERASED;

    const [
      settings,
      total,
      statusRows,
      new30,
      newPrev30,
      subscribedNew30,
      categoryRows,
      uncategorised,
      growthRows,
      email30,
      emailPrev30,
      transactional30,
      queued,
      campaignDocs,
      sentCampaigns,
      campaignTotal,
      automationDocs,
      automationTotal,
      syncedContacts,
    ] = await Promise.all([
      getMarketingSettings(),
      MarketingContact.countDocuments(live),
      MarketingContact.aggregate([{ $match: live }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      MarketingContact.countDocuments({ ...live, createdAt: { $gte: d30 } }),
      MarketingContact.countDocuments({ ...live, createdAt: { $gte: d60, $lt: d30 } }),
      MarketingContact.countDocuments({ ...live, createdAt: { $gte: d30 }, status: "subscribed" }),
      MarketingContact.aggregate([
        { $match: live },
        { $project: { status: 1, types: { $setUnion: [{ $ifNull: ["$sources.type", []] }, []] } } },
        { $unwind: "$types" },
        {
          $group: {
            _id: "$types",
            count: { $sum: 1 },
            subscribed: { $sum: { $cond: [{ $eq: ["$status", "subscribed"] }, 1, 0] } },
          },
        },
      ]),
      MarketingContact.countDocuments({ ...live, $or: [{ sources: { $exists: false } }, { sources: { $size: 0 } }] }),
      MarketingContact.aggregate([
        { $match: { ...live, createdAt: { $gte: growthFrom } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: timeZone } },
            count: { $sum: 1 },
            subscribed: { $sum: { $cond: [{ $eq: ["$status", "subscribed"] }, 1, 0] } },
          },
        },
      ]),
      emailWindow(d30, now),
      emailWindow(d60, d30),
      EmailMessage.countDocuments({ kind: "transactional", createdAt: { $gte: d30 } }),
      EmailMessage.countDocuments({ status: { $in: ["queued", "sending"] } }),
      EmailCampaign.find({})
        .sort({ sentAt: -1, startedAt: -1, scheduledAt: -1, updatedAt: -1 })
        .limit(5)
        .select("name subject status scheduledAt sentAt startedAt updatedAt stats")
        .lean(),
      EmailCampaign.countDocuments({ status: "sent" }),
      EmailCampaign.countDocuments({}),
      EmailAutomation.find({ status: "active" }).sort({ updatedAt: -1 }).limit(6).select("name status trigger stats updatedAt").lean(),
      EmailAutomation.countDocuments({}),
      MarketingContact.countDocuments({ ...live, "sources.type": { $in: ["customer", "order"] } }),
    ]);

    const statusMap = Object.fromEntries(statusRows.map((r) => [r._id, r.count]));
    const statuses = CONTACT_STATUSES.map((s) => ({ status: s, count: statusMap[s] || 0 }));
    const subscribed = statusMap.subscribed || 0;

    const catMap = Object.fromEntries(categoryRows.map((r) => [r._id, r]));
    const categories = SOURCE_TYPES.map((type) => ({
      type,
      label: SOURCES[type].label,
      count: catMap[type]?.count || 0,
      subscribed: catMap[type]?.subscribed || 0,
    }));

    // Daily series in the viewer's time zone, every day present (zeros included).
    const growthMap = Object.fromEntries(growthRows.map((r) => [r._id, r]));
    const growth = [];
    const seen = new Set();
    for (let i = GROWTH_DAYS - 1; i >= 0; i -= 1) {
      const key = dayKey(new Date(now.getTime() - i * DAY), timeZone);
      if (seen.has(key)) continue;
      seen.add(key);
      growth.push({ date: key, count: growthMap[key]?.count || 0, subscribed: growthMap[key]?.subscribed || 0 });
    }
    const growthTotal = growth.reduce((sum, d) => sum + d.count, 0);

    const smtpConfigured = isSmtpConfigured();
    const automations = automationDocs.map(automationRow);
    const activeAutomationCount = automations.length
      ? await EmailAutomation.countDocuments({ status: "active" })
      : 0;
    const lastSyncAt = settings.lastSyncAt || settings.sync?.lastRunAt || null;

    const checklist = [
      {
        id: "address",
        label: "Add your physical mailing address",
        description: "Required in the footer of every marketing email (CAN-SPAM).",
        done: Boolean(String(settings.physicalAddress || "").trim()),
        href: "/admin/marketing/settings#sender",
        cta: "Add address",
      },
      {
        id: "from",
        label: "Set the sender email",
        description: "The address your emails come from and replies go to.",
        done: Boolean(String(settings.fromEmail || "").trim()),
        href: "/admin/marketing/settings#sender",
        cta: "Set sender",
      },
      {
        id: "smtp",
        label: "Connect an SMTP provider",
        description: "Mail credentials on the server (environment variables).",
        done: smtpConfigured,
        href: "/admin/marketing/settings#smtp",
        cta: "How to connect",
      },
      {
        id: "live",
        label: "Switch delivery to live",
        description: "Sandbox mode simulates every send; live mode delivers.",
        done: settings.deliveryMode === "live",
        href: "/admin/marketing/settings#delivery",
        cta: "Delivery mode",
      },
      {
        id: "sync",
        label: "Sync existing customers and leads",
        description: "Pulls customers, buyers and every form lead into Contacts.",
        done: Boolean(lastSyncAt) || syncedContacts > 0,
        href: "/admin/marketing/contacts",
        cta: "Sync contacts",
        action: "sync",
      },
      {
        id: "campaign",
        label: "Send your first campaign",
        description: "Design an email and send it to a list or category.",
        done: sentCampaigns > 0,
        href: "/admin/marketing/campaigns/new",
        cta: "New campaign",
      },
      {
        id: "automation",
        label: "Turn on your first automation",
        description: "A welcome series or post-purchase flow that runs on its own.",
        done: activeAutomationCount > 0,
        href: "/admin/marketing/automations",
        cta: "Automations",
      },
    ];

    return json({
      generatedAt: now.toISOString(),
      timeZone,
      deliveryMode: settings.deliveryMode,
      smtpConfigured,
      kpis: {
        totalContacts: total,
        subscribed,
        subscribedRate: ratio(subscribed, total),
        newContacts30: new30,
        newContactsPrev30: newPrev30,
        newContactsDelta: pctChange(new30, newPrev30),
        newSubscribed30: subscribedNew30,
        emailsSent30: email30.sent,
        emailsSentPrev30: emailPrev30.sent,
        emailsSentDelta: pctChange(email30.sent, emailPrev30.sent),
        sandboxSent30: email30.sandbox,
        transactional30,
        openRate: email30.openRate,
        clickRate: email30.clickRate,
        unsubscribeRate: email30.unsubscribeRate,
        openRatePrev: emailPrev30.openRate,
        clickRatePrev: emailPrev30.clickRate,
        unsubscribeRatePrev: emailPrev30.unsubscribeRate,
        opened30: email30.opened,
        clicked30: email30.clicked,
        unsubscribed30: email30.unsubscribed,
      },
      growth: { days: GROWTH_DAYS, total: growthTotal, series: growth },
      categories,
      uncategorised,
      statuses,
      campaigns: { total: campaignTotal, sent: sentCampaigns, recent: campaignDocs.map(campaignRow) },
      automations: { total: automationTotal, active: activeAutomationCount, list: automations },
      checklist,
      queue: { pending: queued, lastTickAt: settings.tick?.lastRunAt || null },
    });
  } catch (err) {
    console.error("[marketing overview]", err);
    return json({ error: "Could not load the marketing overview. Please try again." }, 500);
  }
}
