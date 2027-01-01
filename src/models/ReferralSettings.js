import mongoose from "mongoose";
import { DEFAULT_DESIGN } from "@/lib/referrals/designs";

// "Refer a friend" settings (Marketing › Refer a Friend): one document, key "main". See src/lib/referrals/service.js.
// Off until the store owner switches it on. `startFrom` is set the first time it is switched on: only orders delivered
// after that moment ever get an invite, so existing customers are never mass-emailed.
export const REFERRAL_DEFAULTS = Object.freeze({
  enabled: false,
  startFrom: null,
  delayDays: 14,
  friendPercent: 30,
  referrerPercent: 30,
  rewardWhen: "delivered",
  rewardValidDays: 90,
  friendMinPurchase: 0,
  emailSubject: "Give a friend {percent}% off, and get {rewardPercent}% off yourself",
  emailHeading: "Refer a friend",
  emailBody:
    "Hi {firstName},\n\nThank you for shopping with us! We hope you love your order.\n\nShare your personal code {code} with a friend: they get {percent}% off their first order.\n\nWhen your friend's order is complete, we will email you {rewardPercent}% off your next order as a thank you.",
  rewardEmailSubject: "Your friend used your code: here is {percent}% off",
  rewardEmailBody:
    "Hi {firstName},\n\nA friend just ordered with your referral code. Thank you for spreading the word!\n\nHere is your personal {percent}% off code for your next order: {code}",
  // The look of each email (Edit email design): "classic" = the built-in email from the texts above, or a visual
  // builder / HTML design (src/lib/referrals/designs.js).
  inviteDesign: DEFAULT_DESIGN,
  rewardDesign: DEFAULT_DESIGN,
});

const ReferralSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "main", unique: true },
    enabled: { type: Boolean, default: REFERRAL_DEFAULTS.enabled },
    startFrom: { type: Date, default: null },
    delayDays: { type: Number, default: REFERRAL_DEFAULTS.delayDays },
    friendPercent: { type: Number, default: REFERRAL_DEFAULTS.friendPercent },
    referrerPercent: { type: Number, default: REFERRAL_DEFAULTS.referrerPercent },
    rewardWhen: { type: String, enum: ["delivered", "paid"], default: REFERRAL_DEFAULTS.rewardWhen },
    rewardValidDays: { type: Number, default: REFERRAL_DEFAULTS.rewardValidDays },
    friendMinPurchase: { type: Number, default: REFERRAL_DEFAULTS.friendMinPurchase },
    emailSubject: { type: String, default: REFERRAL_DEFAULTS.emailSubject },
    emailHeading: { type: String, default: REFERRAL_DEFAULTS.emailHeading },
    emailBody: { type: String, default: REFERRAL_DEFAULTS.emailBody },
    rewardEmailSubject: { type: String, default: REFERRAL_DEFAULTS.rewardEmailSubject },
    rewardEmailBody: { type: String, default: REFERRAL_DEFAULTS.rewardEmailBody },
    inviteDesign: { type: mongoose.Schema.Types.Mixed, default: undefined },
    rewardDesign: { type: mongoose.Schema.Types.Mixed, default: undefined },
    updatedBy: { staffId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff" }, name: String },
  },
  { timestamps: true }
);

export default mongoose.models.ReferralSettings || mongoose.model("ReferralSettings", ReferralSettingsSchema);
