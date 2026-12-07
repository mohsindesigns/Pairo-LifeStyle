import mongoose from "mongoose";
import { SOURCE_TYPES, CONTACT_STATUSES, CONSENT_METHODS } from "@/lib/marketing/sources";

const { Schema } = mongoose;

export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

// One person in the marketing audience, keyed on email. Written by captureContact()
// (src/lib/marketing/contacts.js); never write status directly from a form, see the consent rules.
const SourceSchema = new Schema(
  {
    type: { type: String, enum: SOURCE_TYPES, required: true },
    refId: { type: String, trim: true, maxlength: 200 },
    label: { type: String, trim: true, maxlength: 300 },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ConsentSchema = new Schema(
  {
    marketing: { type: Boolean, default: false },
    method: { type: String, enum: CONSENT_METHODS },
    text: { type: String, maxlength: 1000 },
    ip: { type: String, maxlength: 100 },
    at: Date,
  },
  { _id: false }
);

const StatsSchema = new Schema(
  {
    orders: { type: Number, default: 0 },
    spent: { type: Number, default: 0 },
    firstOrderAt: Date,
    lastOrderAt: Date,
    emailsSent: { type: Number, default: 0 },
    opens: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    lastEmailedAt: Date,
    lastOpenAt: Date,
    lastClickAt: Date,
  },
  { _id: false }
);

const MarketingContactSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
      maxlength: 254,
      validate: { validator: (v) => EMAIL_RE.test(v), message: "Invalid email address" },
    },
    firstName: { type: String, trim: true, maxlength: 100, default: "" },
    lastName: { type: String, trim: true, maxlength: 100, default: "" },
    phone: { type: String, trim: true, maxlength: 50, default: "" },
    status: { type: String, enum: CONTACT_STATUSES, default: "not_subscribed", index: true },
    sources: { type: [SourceSchema], default: [] },
    consent: { type: ConsentSchema, default: () => ({}) },
    tags: { type: [String], default: [], index: true },
    lists: { type: [{ type: Schema.Types.ObjectId, ref: "MarketingList" }], default: [], index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", index: true, sparse: true },
    stats: { type: StatsSchema, default: () => ({}) },
    // Order refIds already counted into stats, so re-capturing the same order never double counts.
    orderRefs: { type: [String], default: undefined, select: false },
    unsubscribedAt: Date,
    unsubscribeReason: { type: String, maxlength: 500 },
    bouncedAt: Date,
    notes: { type: String, maxlength: 5000, default: "" },
    isSeed: { type: Boolean, index: true, sparse: true },
  },
  { timestamps: true, minimize: false }
);

MarketingContactSchema.index({ "sources.type": 1 });
MarketingContactSchema.index({ createdAt: -1 });
MarketingContactSchema.index({ status: 1, createdAt: -1 });

delete mongoose.models.MarketingContact;
export default mongoose.models.MarketingContact || mongoose.model("MarketingContact", MarketingContactSchema);
