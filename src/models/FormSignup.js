import mongoose from "mongoose";

// One sign-up through a sign-up form (the form's "Sign-ups" tab). The person themselves lives in
// MarketingContact; this keeps which form captured them, what they filled in (birthday and gender
// have no place on the contact) and the reward code they were given.
// status: "pending" = double opt-in email sent, not confirmed yet; "subscribed" = done.
const FormSignupSchema = new mongoose.Schema(
  {
    formId: { type: mongoose.Schema.Types.ObjectId, ref: "SignupForm", required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    firstName: { type: String, trim: true, maxlength: 100, default: "" },
    phone: { type: String, trim: true, maxlength: 50, default: "" },
    birthday: { type: String, trim: true, maxlength: 20, default: "" },
    gender: { type: String, trim: true, maxlength: 40, default: "" },
    status: { type: String, enum: ["pending", "subscribed"], default: "subscribed", index: true },
    rewardCode: { type: String, default: "" },
    consentText: { type: String, maxlength: 1000, default: "" },
    ip: { type: String, maxlength: 100, default: "" },
    pagePath: { type: String, maxlength: 300, default: "" },
    confirmedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

FormSignupSchema.index({ formId: 1, createdAt: -1 });
FormSignupSchema.index({ formId: 1, email: 1 });

delete mongoose.models.FormSignup;
export default mongoose.models.FormSignup || mongoose.model("FormSignup", FormSignupSchema);
