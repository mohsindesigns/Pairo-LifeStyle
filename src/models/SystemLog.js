import mongoose from "mongoose";

// Background events no staff member performed: queued tasks, CRM deliveries, order events. Staff actions are in AuditLog
// (which needs a staff member, so these could never be saved there). Kept 90 days.
const SystemLogSchema = new mongoose.Schema({
  event: { type: String, required: true },
  referenceId: { type: String, default: "" },
  severity: { type: String, enum: ["info", "warn", "error"], default: "info" },
  message: { type: String, default: "" },
  metadata: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

SystemLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
SystemLogSchema.index({ referenceId: 1, createdAt: -1 });
SystemLogSchema.index({ event: 1, createdAt: -1 });

export default mongoose.models.SystemLog || mongoose.model("SystemLog", SystemLogSchema);
