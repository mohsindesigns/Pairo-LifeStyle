import mongoose from "mongoose";

// One person's journey through one automation. Unique per (automation, contact): an event that
// fires twice can never enrol the same person twice. Re-enrolment (reEnroll: "after_exit")
// resets this same document and bumps `cycle`.
//
// `currentStepId` is the step the engine runs next once `nextRunAt` is due. While someone sits
// in a wait step, `currentStepId` is that wait step, status is "waiting" and `context.wait`
// holds { stepId, until }.

const HistorySchema = new mongoose.Schema(
  {
    stepId: { type: String, default: null },
    stepType: { type: String, default: null },
    at: { type: Date, default: Date.now },
    // Short machine-readable outcome, e.g. "enrolled", "queued", "waiting", "yes", "no",
    // "tag_added", "completed", "exited", "skipped", "error", "moved".
    result: { type: String, default: "" },
    // Human-readable detail shown in the enrollment timeline.
    detail: { type: String, default: "" },
    messageId: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false }
);

const AutomationEnrollmentSchema = new mongoose.Schema(
  {
    automationId: { type: mongoose.Schema.Types.ObjectId, ref: "EmailAutomation", required: true, index: true },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "MarketingContact", required: true, index: true },
    email: { type: String, lowercase: true, trim: true, default: "" },
    status: { type: String, enum: ["active", "waiting", "completed", "exited", "failed"], default: "active", index: true },
    currentStepId: { type: String, default: null },
    nextRunAt: { type: Date, default: null, index: true },
    enrolledAt: { type: Date, default: Date.now },
    // Start of the current cycle (equal to enrolledAt unless re-enrolled).
    cycleStartedAt: { type: Date, default: Date.now },
    cycle: { type: Number, default: 1 },
    source: { type: String, default: "" }, // the event that enrolled them, or "manual" / "inactivity_scan"
    completedAt: { type: Date, default: null },
    exitedAt: { type: Date, default: null },
    exitReason: { type: String, default: null },
    error: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    lockedAt: { type: Date, default: null },
    lockId: { type: String, default: null },
    history: { type: [HistorySchema], default: [] },
    // Trigger payload kept for merge tags and goals: { cart: { id, total, recoveryUrl }, order: { id, number, total }, source, tag, wait }
    context: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, minimize: false }
);

AutomationEnrollmentSchema.index({ automationId: 1, contactId: 1 }, { unique: true });
AutomationEnrollmentSchema.index({ status: 1, nextRunAt: 1 });
AutomationEnrollmentSchema.index({ automationId: 1, status: 1, currentStepId: 1 });

delete mongoose.models.AutomationEnrollment;
export default mongoose.models.AutomationEnrollment || mongoose.model("AutomationEnrollment", AutomationEnrollmentSchema);
