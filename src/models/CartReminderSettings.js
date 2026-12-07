import mongoose from "mongoose";

const { Schema } = mongoose;

// Settings of the abandoned-cart reminder emails (Store › Abandoned Carts › Settings): one document,
// key "main". Also holds the run lock and the result of the last check by the cron route.
const CartReminderSettingsSchema = new Schema(
  {
    key: { type: String, default: "main", unique: true },
    // Master switch. Off until the store owner turns it on, so nothing reaches real customers first.
    enabled: { type: Boolean, default: false },
    idleMinutes: { type: Number, default: 60 },
    audience: { type: String, enum: ["everyone", "opted_in"], default: "everyone" },
    frequency: {
      count: { type: Number, default: 1 },
      days: { type: Number, default: 7 },
    },
    stopAfterDays: { type: Number, default: 7 },
    // One address or @domain per entry.
    exclude: { type: [String], default: [] },

    // The three starter emails are created once; deleting them later never brings them back.
    seeded: { type: Boolean, default: false },

    run: {
      lockedUntil: Date,
      lockId: String,
    },
    lastRun: {
      at: Date,
      ms: Number,
      sent: Number,
      skipped: Number,
      failed: Number,
      enabled: Boolean,
      error: String,
    },
  },
  { timestamps: true }
);

export default mongoose.models.CartReminderSettings || mongoose.model("CartReminderSettings", CartReminderSettingsSchema);
