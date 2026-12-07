import mongoose from "mongoose";

// Daily counters per sign-up form: views (the form was shown) and sign-ups. One document per form
// per UTC day, incremented with upserts; the list page sums the last 30 days.
const SignupFormStatSchema = new mongoose.Schema(
  {
    formId: { type: mongoose.Schema.Types.ObjectId, ref: "SignupForm", required: true },
    day: { type: String, required: true }, // "YYYY-MM-DD" (UTC)
    views: { type: Number, default: 0 },
    signups: { type: Number, default: 0 },
  },
  { timestamps: false }
);

SignupFormStatSchema.index({ formId: 1, day: 1 }, { unique: true });
SignupFormStatSchema.index({ day: 1 });

delete mongoose.models.SignupFormStat;
export default mongoose.models.SignupFormStat || mongoose.model("SignupFormStat", SignupFormStatSchema);
