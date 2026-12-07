import mongoose from "mongoose";

const { Schema } = mongoose;

// One email campaign (a one-off send to an audience). The per-recipient queue and log live in
// EmailMessage (kind "campaign", unique per campaignId + contactId); the numbers in `stats` are a
// cache refreshed from those messages (see campaignReport in src/lib/marketing/campaigns.js).
export const CAMPAIGN_STATUSES = ["draft", "scheduled", "sending", "sent", "paused", "cancelled", "failed"];

// `everyone` is the explicit "all eligible contacts" choice: with it off and nothing selected the
// audience is empty (never "everyone by accident").
const AudienceSchema = new Schema(
  {
    everyone: { type: Boolean, default: false },
    categories: { type: [String], default: [] },
    lists: { type: [Schema.Types.ObjectId], ref: "MarketingList", default: [] },
    segments: { type: [Schema.Types.ObjectId], ref: "MarketingList", default: [] },
    tags: { type: [String], default: [] },
    excludeLists: { type: [Schema.Types.ObjectId], ref: "MarketingList", default: [] },
    excludeSegments: { type: [Schema.Types.ObjectId], ref: "MarketingList", default: [] },
    excludeTags: { type: [String], default: [] },
    consentMode: { type: String, enum: ["opted_in", "all_eligible"], default: "opted_in" },
  },
  { _id: false }
);

const StatsSchema = new Schema(
  {
    recipients: { type: Number, default: 0 },
    queued: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    opens: { type: Number, default: 0 },
    uniqueOpens: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    uniqueClicks: { type: Number, default: 0 },
    unsubscribes: { type: Number, default: 0 },
    bounces: { type: Number, default: 0 },
  },
  { _id: false }
);

const EmailCampaignSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    subject: { type: String, default: "", trim: true, maxlength: 300 },
    preheader: { type: String, default: "", trim: true, maxlength: 300 },
    fromName: { type: String, default: "", trim: true, maxlength: 120 },
    fromEmail: { type: String, default: "", trim: true, lowercase: true, maxlength: 200 },
    replyTo: { type: String, default: "", trim: true, lowercase: true, maxlength: 200 },

    blocks: { type: Schema.Types.Mixed, default: () => [] },
    design: { type: Schema.Types.Mixed, default: () => ({}) },
    templateId: { type: Schema.Types.ObjectId, ref: "EmailTemplate" },

    audience: { type: AudienceSchema, default: () => ({}) },

    status: { type: String, enum: CAMPAIGN_STATUSES, default: "draft", index: true },
    scheduledAt: Date,
    startedAt: Date,
    sentAt: Date,
    cancelledAt: Date,

    // UTM parameters appended to links that point at the store. `enabled` is the wizard toggle.
    utm: {
      enabled: { type: Boolean, default: true },
      source: { type: String, default: "email", trim: true, maxlength: 100 },
      medium: { type: String, default: "email", trim: true, maxlength: 100 },
      campaign: { type: String, default: "", trim: true, maxlength: 150 },
    },

    stats: { type: StatsSchema, default: () => ({}) },

    // Enqueue bookkeeping so an interrupted start can be resumed from where it stopped.
    enqueue: {
      state: { type: String, enum: ["idle", "running", "done"], default: "idle" },
      lastContactId: { type: Schema.Types.ObjectId },
      heartbeatAt: Date,
      finishedAt: Date,
      inserted: { type: Number, default: 0 },
    },

    // Last test send, for the review checklist ("test email sent: recommended").
    lastTest: { to: String, at: Date },

    error: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "Staff" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "Staff" },
  },
  { timestamps: true, minimize: false }
);

EmailCampaignSchema.index({ status: 1, scheduledAt: 1 });
EmailCampaignSchema.index({ createdAt: -1 });

delete mongoose.models.EmailCampaign;
export default mongoose.models.EmailCampaign || mongoose.model("EmailCampaign", EmailCampaignSchema);
