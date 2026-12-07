import mongoose from "mongoose";

const { Schema } = mongoose;

// Single document (key "main") holding the email-marketing settings. Read it through
// getMarketingSettings() in src/lib/marketing/settings.js, which creates the defaults.
const MarketingSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "main" },
    fromName: { type: String, trim: true, maxlength: 120, default: "PAIRO Lifestyle" },
    fromEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    replyTo: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    physicalAddress: { type: String, trim: true, maxlength: 500, default: "" },
    footerText: { type: String, trim: true, maxlength: 1000, default: "" },
    deliveryMode: { type: String, enum: ["sandbox", "live"], default: "sandbox" },
    ratePerMinute: { type: Number, min: 1, max: 1000, default: 60 },
    testRecipients: { type: [String], default: [] },
    doubleOptIn: { type: Boolean, default: false },
    defaultUtm: {
      source: { type: String, trim: true, maxlength: 100, default: "email" },
      medium: { type: String, trim: true, maxlength: 100, default: "email" },
    },
    brand: {
      logoUrl: { type: String, trim: true, maxlength: 1000, default: "" },
      accent: { type: String, trim: true, maxlength: 20, default: "#4A2E1D" },
      ink: { type: String, trim: true, maxlength: 20, default: "#4A2E1D" },
      background: { type: String, trim: true, maxlength: 20, default: "#F3EFE7" },
    },
    // Bookkeeping written by runMarketingTick (read-only for the settings API).
    tick: {
      lockedUntil: Date,
      lockId: String,
      lastRunAt: Date,
      lastResult: { type: Schema.Types.Mixed, default: undefined },
    },
    // When syncAllContacts (src/lib/marketing/sync.js) last back-filled contacts; set by markSyncRun().
    lastSyncAt: Date,
    updatedBy: { type: Schema.Types.ObjectId, ref: "Staff" },
  },
  { timestamps: true, minimize: false }
);

delete mongoose.models.MarketingSettings;
export default mongoose.models.MarketingSettings || mongoose.model("MarketingSettings", MarketingSettingsSchema);
