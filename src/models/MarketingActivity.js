import mongoose from "mongoose";

const { Schema } = mongoose;

// The timeline of a marketing contact. Types in use are listed in ACTIVITY_TYPES
// (src/lib/marketing/sources.js): created, source_added, subscribed, unsubscribed, resubscribed,
// bounced, complained, email_sent, email_opened, email_clicked, email_failed, tag_added,
// tag_removed, list_added, list_removed, order_placed, form_submitted, imported, note.
// Not enum-restricted on purpose so newer features can add types without a schema change.
const MarketingActivitySchema = new Schema(
  {
    contactId: { type: Schema.Types.ObjectId, ref: "MarketingContact", required: true, index: true },
    type: { type: String, required: true, trim: true, maxlength: 60, index: true },
    data: { type: Schema.Types.Mixed, default: undefined },
    at: { type: Date, default: Date.now, index: true },
    isSeed: { type: Boolean, sparse: true },
  },
  { versionKey: false }
);

MarketingActivitySchema.index({ contactId: 1, at: -1 });

delete mongoose.models.MarketingActivity;
export default mongoose.models.MarketingActivity || mongoose.model("MarketingActivity", MarketingActivitySchema);
