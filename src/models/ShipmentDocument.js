import mongoose from 'mongoose';

// A carrier document for an order's shipment (DHL label, commercial invoice…), kept out of the Order document so
// order lists stay light. Served to staff by /api/admin/orders/[id]/dhl/document.
const ShipmentDocumentSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
  carrier: { type: String, default: 'DHL' },
  trackingNumber: { type: String, index: true },
  typeCode: { type: String, required: true },   // 'label' | 'invoice' | 'receipt' | 'waybillDoc' …
  format: { type: String, default: 'PDF' },
  content: { type: Buffer, required: true },
}, { timestamps: true });

export default mongoose.models.ShipmentDocument || mongoose.model('ShipmentDocument', ShipmentDocumentSchema);
