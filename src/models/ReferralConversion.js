import mongoose from "mongoose";

// A friend's order placed with someone's referral code (one per order: friendOrderId is unique). Stays "pending"
// until that order is delivered (or paid, per ReferralSettings.rewardWhen); then the referrer gets a one-time reward
// code and the row becomes "rewarded". A friend order cancelled / refunded / trashed first makes it "cancelled".
const ReferralConversionSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, index: true },
    discountId: { type: mongoose.Schema.Types.ObjectId, ref: "Discount", index: true },
    referrerEmail: { type: String, lowercase: true, trim: true, index: true },
    friendOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
    friendOrderNumber: { type: String, default: "" },
    friendEmail: { type: String, lowercase: true, trim: true, default: "" },
    orderTotal: { type: Number, default: 0 },
    status: { type: String, enum: ["pending", "rewarded", "cancelled"], default: "pending", index: true },
    rewardDiscountId: { type: mongoose.Schema.Types.ObjectId, ref: "Discount", default: null },
    rewardCode: { type: String, default: "" },
    rewardedAt: { type: Date, default: null },
    rewardEmailSentAt: { type: Date, default: null },
    rewardEmailSendingSince: { type: Date, default: null },
    rewardEmailAttempts: { type: Number, default: 0 },
    rewardEmailError: { type: String, default: "" },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

ReferralConversionSchema.index({ createdAt: -1 });

export default mongoose.models.ReferralConversion || mongoose.model("ReferralConversion", ReferralConversionSchema);
