import mongoose from "mongoose";

// One "Refer a friend" invite per customer email, ever (referrerEmail is unique). Holds the customer's personal
// referral code (a Discount with source "referral"). `sending` is a short claim while the email is going out, so two
// overlapping scans never mail the same customer twice. See src/lib/referrals/service.js.
const ReferralInviteSchema = new mongoose.Schema(
  {
    referrerEmail: { type: String, required: true, unique: true, lowercase: true, trim: true },
    referrerCustomerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    firstName: { type: String, default: "" },
    discountId: { type: mongoose.Schema.Types.ObjectId, ref: "Discount", default: null },
    code: { type: String, default: "", index: true },
    sourceOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    status: { type: String, enum: ["sending", "sent", "failed", "skipped"], default: "sending", index: true },
    error: { type: String, default: "" },
    attempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    sendingSince: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    messageId: { type: String, default: "" },
  },
  { timestamps: true }
);

ReferralInviteSchema.index({ createdAt: -1 });

export default mongoose.models.ReferralInvite || mongoose.model("ReferralInvite", ReferralInviteSchema);
