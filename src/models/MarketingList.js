import mongoose from "mongoose";

// A marketing audience. Two kinds:
// - "static": a hand-curated list; membership lives on the contact (MarketingContact.lists).
// - "segment": a saved rule set ({ match, conditions }) that is re-evaluated every time it is used
//   (see src/lib/marketing/segments.js). contactCount is only a cached figure for display.
const MarketingListSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    type: { type: String, enum: ["static", "segment"], default: "static", index: true },
    rules: { type: mongoose.Schema.Types.Mixed, default: undefined },
    color: { type: String, trim: true, default: "#2271b1" },
    contactCount: { type: Number, default: 0 },
    countedAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff" },
  },
  { timestamps: true }
);

MarketingListSchema.index({ name: 1 });

delete mongoose.models.MarketingList;
export default mongoose.models.MarketingList || mongoose.model("MarketingList", MarketingListSchema);
