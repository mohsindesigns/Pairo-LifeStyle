import mongoose from "mongoose";

// An automated email flow ("funnel"): a trigger plus a tree of steps.
// Steps are stored flat; each one points at the step that follows it (`next`), and a condition
// points at the first step of its Yes and No branches (`yes` / `no`). The first step in the
// array is the entry point. A null pointer means "end of the flow" for that path.
// The engine lives in src/lib/marketing/automations.js.

export const TRIGGER_TYPES = [
  "contact.created",
  "contact.subscribed",
  "source.added",
  "order.placed",
  "cart.abandoned",
  "tag.added",
  "inactivity",
  "manual",
];

export const STEP_TYPES = ["email", "wait", "condition", "action", "exit"];

const StepSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: STEP_TYPES, required: true },
    // email:     { subject, preheader, blocks, design, templateId }
    // wait:      { mode: "duration", amount, unit: minutes|hours|days } | { mode: "until", weekdays: [0-6], time: "HH:MM", timezone }
    // condition: { kind: opened|clicked|has_tag|in_category|in_list|ordered_since_enrollment|status, value, emailStepId }
    // action:    { action: add_tag|remove_tag|add_to_list|remove_from_list, value }
    // exit:      { reason }
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    name: { type: String, default: "" },
    next: { type: String, default: null },
    yes: { type: String, default: null },
    no: { type: String, default: null },
  },
  { _id: false }
);

const EmailAutomationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    status: { type: String, enum: ["draft", "active", "paused"], default: "draft", index: true },
    trigger: {
      type: { type: String, enum: TRIGGER_TYPES, default: null },
      // contact.created / source.added: { categories: [sourceType] }
      // order.placed: { firstOrderOnly: Boolean }
      // tag.added: { tag }
      // inactivity: { days }
      config: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    steps: { type: [StepSchema], default: [] },
    consentMode: { type: String, enum: ["opted_in", "all_eligible"], default: "opted_in" },
    reEnroll: { type: String, enum: ["never", "after_exit"], default: "never" },
    // A goal ends the flow for a person as soon as it is met (checked on the event and before every step).
    goal: { type: String, enum: ["none", "order_placed"], default: "none" },
    // Which prebuilt recipe this flow was created from (informational).
    recipe: { type: String, default: null },
    // Where people sitting on a deleted step are sent: { [deletedStepId]: survivingStepId | null }.
    stepRedirects: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Cached counters, refreshed by the admin API (the source of truth is the enrollments and the message log).
    stats: {
      enrolled: { type: Number, default: 0 },
      active: { type: Number, default: 0 },
      completed: { type: Number, default: 0 },
      exited: { type: Number, default: 0 },
      emailsSent: { type: Number, default: 0 },
      opens: { type: Number, default: 0 },
      clicks: { type: Number, default: 0 },
    },
    // Daily scan bookkeeping for the inactivity trigger.
    lastScanAt: { type: Date, default: null },
    activatedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true, minimize: false }
);

EmailAutomationSchema.index({ status: 1, "trigger.type": 1 });

delete mongoose.models.EmailAutomation;
export default mongoose.models.EmailAutomation || mongoose.model("EmailAutomation", EmailAutomationSchema);
