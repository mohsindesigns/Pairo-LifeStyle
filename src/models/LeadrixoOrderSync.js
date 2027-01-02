import mongoose from "mongoose";

// What Leadrixo has been told about each order (src/lib/leadrixoOrders.js). Kept apart from Order so sending never
// touches the order itself (its updatedAt drives the CRM sync) and no order screen or API can expose it.
const LeadrixoOrderSyncSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  orderNumber: String,
  value: Number,            // the order total as sent
  refunded: Number,         // the running refund total as sent
  sentAt: Date,             // last accepted delivery; empty = never accepted
  sendingSince: Date,       // short claim, so two processes never send the same order at once
  attempts: { type: Number, default: 0 },
  nextAttemptAt: Date,      // set after a failed delivery
  lastError: String,
});

export default mongoose.models.LeadrixoOrderSync || mongoose.model("LeadrixoOrderSync", LeadrixoOrderSyncSchema);
