import mongoose from 'mongoose';

// A DHL Express courier pickup (MyDHL API /pickups): one courier visit collecting one or more labels. Booked from the
// order's DHL box (with the label, or later) or for a whole day's labels on Orders › DHL Pickups (src/lib/dhl/pickups-server.js).
const DhlPickupSchema = new mongoose.Schema({
  confirmationNumber: { type: String, required: true, index: true }, // DHL's dispatchConfirmationNumber
  environment: { type: String, enum: ['test', 'production'], default: 'test' }, // a Test pickup sends no courier
  status: { type: String, enum: ['booked', 'collected', 'cancelled'], default: 'booked', index: true },
  kind: { type: String, enum: ['label', 'order', 'day'], default: 'order' }, // with the label | one order | a day's labels
  date: { type: String, required: true },        // "YYYY-MM-DD", the shipper's day
  readyTime: { type: String, default: '' },      // "HH:mm"
  closeTime: { type: String, default: '' },      // "HH:mm"
  location: { type: String, default: '' },
  locationType: { type: String, default: 'business' },
  instructions: { type: String, default: '' },
  shipments: [{
    _id: false,
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    orderNumber: String,
    trackingNumber: String,
    parcels: Number,
    collectedAt: Date,      // DHL's first scan of this label (src/lib/dhl/pickupTracking.js)
    scan: String,           // what that scan said
  }],
  readyByTime: String,      // what DHL answered
  nextPickupDate: String,
  warnings: [String],
  collectedAt: Date,        // the first scan of any of its labels
  missedAt: Date,           // the window closed and labels without collectedAt had no scan
  checkStartedAt: Date,     // last automatic check (also the claim against checking twice)
  lastCheckedAt: Date,      // last time DHL answered for every label
  bookedBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
  changedAt: Date,
  changedBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
  cancelledAt: Date,
  cancelledBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
  cancelReason: String,
}, { timestamps: true });

DhlPickupSchema.index({ 'shipments.orderId': 1, status: 1 });
DhlPickupSchema.index({ date: -1 });

export default mongoose.models.DhlPickup || mongoose.model('DhlPickup', DhlPickupSchema);
