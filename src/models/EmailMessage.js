import mongoose from "mongoose";
import { MESSAGE_KINDS, MESSAGE_STATUSES } from "@/lib/marketing/sources";
import { newMessageToken } from "@/lib/marketing/tokens";

const { Schema } = mongoose;

/** Stored HTML is capped (the log must never balloon); a truncated message is never sent. */
export const MAX_HTML_BYTES = 300 * 1024;

function capHtml(v) {
  if (typeof v !== "string") return v;
  if (Buffer.byteLength(v, "utf8") <= MAX_HTML_BYTES) return v;
  // Flag the document (`this` is the doc on assignment; on a query update it is the Query, where
  // nothing is flagged and callers cap explicitly with truncateBytes).
  if (this && this.$isMongooseDocumentPrototype) this.htmlTruncated = true;
  return truncateBytes(v, MAX_HTML_BYTES);
}

/** Cuts a string to at most `max` UTF-8 bytes. */
export function truncateBytes(v, max) {
  if (typeof v !== "string") return v;
  if (Buffer.byteLength(v, "utf8") <= max) return v;
  let out = v.slice(0, max);
  while (out && Buffer.byteLength(out, "utf8") > max) out = out.slice(0, -1024);
  return out;
}

function capText(v) {
  return truncateBytes(v, 100 * 1024);
}

// The queue AND the log of every email the site sends: marketing (campaign / automation), one-off
// direct emails, admin test sends and every transactional email from src/lib/email.js.
const EmailMessageSchema = new Schema(
  {
    kind: { type: String, enum: MESSAGE_KINDS, required: true, index: true },
    campaignId: { type: Schema.Types.ObjectId, ref: "EmailCampaign", index: true },
    automationId: { type: Schema.Types.ObjectId, ref: "EmailAutomation", index: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: "AutomationEnrollment" },
    stepId: { type: String, maxlength: 100 },
    // Abandoned-cart reminders (kind "cart_reminder"): which reminder email and which cart.
    cartReminderId: { type: Schema.Types.ObjectId, ref: "CartReminder" },
    cartId: { type: Schema.Types.ObjectId, ref: "AbandonedCart" },
    contactId: { type: Schema.Types.ObjectId, ref: "MarketingContact", index: true },
    to: { type: String, required: true, lowercase: true, trim: true, maxlength: 320, index: true },
    subject: { type: String, maxlength: 1000, default: "" },
    preheader: { type: String, maxlength: 1000 },
    label: { type: String, maxlength: 300 },
    html: { type: String, set: capHtml },
    htmlTruncated: { type: Boolean },
    text: { type: String, set: capText },
    fromName: { type: String, maxlength: 200 },
    fromEmail: { type: String, maxlength: 320 },
    replyTo: { type: String, maxlength: 320 },
    status: { type: String, enum: MESSAGE_STATUSES, default: "queued", index: true },
    skipReason: { type: String, maxlength: 100 },
    error: { type: String, maxlength: 2000 },
    attempts: { type: Number, default: 0 },
    scheduledFor: { type: Date, default: Date.now, index: true },
    lockedAt: Date,
    // Claim id of the worker holding the message, and when it handed it to SMTP: a message stuck in
    // "sending" with sendStartedAt set may already have gone out, so it is never retried.
    lockId: { type: String, maxlength: 64 },
    sendStartedAt: Date,
    sentAt: { type: Date, index: true },
    sandbox: Boolean,
    providerMessageId: { type: String, maxlength: 500 },
    token: { type: String, unique: true, default: newMessageToken },
    openedAt: Date,
    openCount: { type: Number, default: 0 },
    lastOpenAt: Date,
    clickedAt: Date,
    clickCount: { type: Number, default: 0 },
    clicks: { type: [{ url: { type: String, maxlength: 2000 }, at: Date, _id: false }], default: undefined },
    unsubscribedAt: Date,
    bouncedAt: Date,
    staffId: { type: Schema.Types.ObjectId, ref: "Staff" },
    isSeed: { type: Boolean, sparse: true },
  },
  { timestamps: true }
);

// A campaign can never email the same contact twice.
EmailMessageSchema.index(
  { campaignId: 1, contactId: 1 },
  { unique: true, partialFilterExpression: { campaignId: { $exists: true } } }
);
EmailMessageSchema.index({ status: 1, scheduledFor: 1 });
EmailMessageSchema.index({ status: 1, lockedAt: 1 });
EmailMessageSchema.index({ createdAt: -1 });
EmailMessageSchema.index({ kind: 1, createdAt: -1 });
EmailMessageSchema.index({ campaignId: 1, status: 1 });
EmailMessageSchema.index({ contactId: 1, createdAt: -1 });
// Automation email steps look up "already sent this step in this cycle?" on every run.
EmailMessageSchema.index({ cartReminderId: 1, sentAt: -1 }, { partialFilterExpression: { cartReminderId: { $exists: true } } });
EmailMessageSchema.index({ enrollmentId: 1, stepId: 1, createdAt: -1 }, { partialFilterExpression: { enrollmentId: { $exists: true } } });

delete mongoose.models.EmailMessage;
export default mongoose.models.EmailMessage || mongoose.model("EmailMessage", EmailMessageSchema);
