import mongoose from 'mongoose';

// One refund (or refund request) against this order. Requests from staff without "orders.refund" wait as Pending
// until an admin approves them; only then is Stripe called. Completed entries are the proof behind the refund receipt.
const RefundSchema = new mongoose.Schema({
  receiptNumber: { type: String },
  status: { type: String, enum: ['Pending', 'Processing', 'Completed', 'Rejected', 'Failed'], default: 'Pending' },
  source: { type: String, enum: ['Admin', 'Stripe'], default: 'Admin' },
  items: [{
    orderItemId: { type: mongoose.Schema.Types.ObjectId },
    name: String,
    variantTitle: String,
    sku: String,
    unitPrice: Number,
    quantity: Number,
    amount: Number,
  }],
  amounts: {
    items: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    shipping: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  amountOverridden: { type: Boolean, default: false },
  reason: String,
  note: String,
  restock: { type: Boolean, default: false },
  restockedAt: Date,
  notifyCustomer: { type: Boolean, default: true },
  requestedBy: { staffId: mongoose.Schema.Types.ObjectId, name: String, roleName: String },
  requestedAt: { type: Date, default: Date.now },
  reviewedBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
  reviewedAt: Date,
  reviewNote: String,
  stripeRefundId: String,
  cardBrand: String,
  cardLast4: String,
  completedAt: Date,
  failureReason: String,
  receiptSentAt: Date,
  receiptSentCount: { type: Number, default: 0 },
});

const OrderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true },
  status: { 
    type: String, 
    enum: ['Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled', 'Refunded'],
    default: 'Pending',
    index: true
  },
  
  items: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: String,
    slug: String,
    sku: String,
    image: String,
    priceAtPurchase: Number,
    quantity: Number,
    // Units of this line refunded through the item refund flow (src/lib/refunds). quantity - refundedQuantity is
    // what still ships; quantity itself is never reduced so the original order stays on record.
    refundedQuantity: { type: Number, default: 0 },
    selectedVariant: {
      title: String,
      options: mongoose.Schema.Types.Mixed // e.g., { Size: 'M', Color: 'Black' }
    },
    // Made to Measure customization data
    madeToMeasure: {
      enabled: { type: Boolean, default: false },
      surcharge: { type: Number, default: 25 },
      unit: { type: String, enum: ['inches', 'cm'], default: 'inches' },
      measurements: { type: mongoose.Schema.Types.Mixed }, // all 12 fields
      notes: { type: String },
      measurementsLater: { type: Boolean },
      // Optional artwork / logos, same spots as Customize Product (only our own /uploads files; see cleanMadeToMeasure)
      artwork: {
        leftChest: { url: String, name: String },
        rightChest: { url: String, name: String },
        leftArm: { url: String, name: String },
        rightArm: { url: String, name: String },
        back: { url: String, name: String },
        other: { url: String, name: String },
      }
    },
    // Customize Product bespoke request data
    customization: {
      enabled: { type: Boolean, default: false },
      leatherColor: { type: String },
      leatherColorNote: { type: String },
      leatherType: { type: String },
      leatherTypeNote: { type: String },
      innerLining: { type: String },
      innerLiningNote: { type: String },
      hardwareColor: { type: String },
      hardwareColorNote: { type: String },
      fur: {
        type: { type: String },
        typeNote: { type: String },
        color: { type: String },
        placement: [{ type: String }],
        density: { type: String },
        removable: { type: Boolean }
      },
      artwork: {
        leftChest:  { url: String, name: String },
        rightChest: { url: String, name: String },
        leftArm:    { url: String, name: String },
        rightArm:   { url: String, name: String },
        back:       { url: String, name: String },
        other:      { url: String, name: String, note: String }
      }
    },
    // Corporate Gifting selection data — which configurable items the shopper picked
    // for this line, with a snapshot of each item's name/price and the uploaded logo/artwork.
    corporateGifting: {
      enabled: { type: Boolean, default: false },
      minSelections: { type: Number, default: 3 },
      selections: [{
        itemId: { type: mongoose.Schema.Types.ObjectId },
        name: { type: String },
        image: { type: String },
        priceDelta: { type: Number, default: 0 },
        artwork: { url: String, name: String }
      }]
    }
  }],

  financials: {
    subtotal: Number,
    shippingCost: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    discountTotal: { type: Number, default: 0 },
    affiliateDiscountType: { type: String, enum: ['Percentage', 'Fixed', 'None'], default: 'None' },
    affiliateDiscountValue: { type: Number, default: 0 },
    affiliateDiscountAmount: { type: Number, default: 0 },
    total: Number,
    currency: { type: String, default: 'USD' },
    promoCode: String, // Keep for legacy/simple reference
    appliedPromotions: [{
      promotionId: mongoose.Schema.Types.Mixed, // Use Mixed to avoid casting issues between different model versions
      code: String,
      title: String,
      type: { type: String },
      value: mongoose.Schema.Types.Mixed,
      discountAmount: Number,
      explanation: String,
      rulesSnapshot: mongoose.Schema.Types.Mixed
    }]
  },
  
  payment: {
    method: { type: String, enum: ['Cash on Delivery', 'Card', 'Custom Inquiry', 'Custom Order', 'Manual/Gift'], default: 'Cash on Delivery' },
    // 'Cancelled' = the order was cancelled before any money was taken (nothing to collect or refund).
    status: { type: String, enum: ['Pending', 'Paid', 'Failed', 'Refunded', 'Partially Refunded', 'Cancelled'], default: 'Pending' },
    provider: { type: String, default: null },
    stripePaymentIntentId: { type: String, index: true, sparse: true },
    stripeChargeId: String,
    receiptUrl: { type: String, default: null },
    paidAt: Date,
    refundedAmount: { type: Number, default: 0 },
    transactionId: String
  },

  // Set when this order originated from a converted Custom Jacket Inquiry
  customJacketInquiryId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomJacketInquiry', index: true, sparse: true },
  // Read-only snapshot of the inquiry's specs, captured at conversion time for display on the order
  customJacketSnapshot: {
    type: {
      jacketType: String,
      gender: String,
      preferredLeather: String,
      preferredColor: String,
      size: String,
      budget: String,
      deadline: String,
      referenceImages: [{ type: String }],
      additionalNotes: String
    },
    default: undefined
  },

  // Stripe Payment Link generated for admin-initiated (Custom Order) payment collection
  paymentLink: {
    url: String,
    stripePaymentLinkId: String,
    stripePriceId: String,
    stripeProductId: String,
    active: { type: Boolean, default: true },
    createdAt: Date,
    sentAt: Date,
    sentCount: { type: Number, default: 0 }
  },

  invoice: {
    sentAt: Date,
    sentCount: { type: Number, default: 0 }
  },

  customer: {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', index: true },
    email: { type: String, index: true },
    isGuest: { type: Boolean, default: false },
    ipAddress: String,
    ipLocation: {
      city: String,
      state: String,
      county: String,
      country: String,
      countryCode: String,
      postal: String,
      lat: Number,
      lon: Number,
      mapsUrl: String,
      isp: String,
      timezone: String,
      isLocal: Boolean
    }
  },

  shippingAddress: {
    fullName: String,
    street: String,
    city: String,
    state: String,
    county: String,
    zip: String,
    country: String,
    phone: String
  },

  idempotencyKey: { type: String },
  customerNote: String,
  // Ticked "email me about new arrivals and offers" at checkout (a marketing opt-in).
  marketingOptIn: { type: Boolean, default: false },
  adminNotes: [String],

  // ─── Shipping Snapshot ─────────────────────────────────────────────────────
  // Immutable capture of the shipping choice at order time. Never mutated after
  // creation — changes to zones/methods do not affect historical orders.
  shippingSnapshot: {
    version:    { type: Number, default: 1 },                                    // schema version guard for future migrations
    zoneId:     { type: mongoose.Schema.Types.Mixed },
    zoneName:   String,
    methodId:   { type: mongoose.Schema.Types.Mixed },
    methodName: String,
    provider:   String,
    cost:       { type: Number, default: 0 },
    currency:   String,                                                          // store currency at time of order
    settings:   mongoose.Schema.Types.Mixed,                                     // full provider settings snapshot
    conditions: mongoose.Schema.Types.Mixed,                                     // conditions snapshot
    capturedAt: { type: Date, default: Date.now }
  },

  affiliateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Affiliate', index: true },
  affiliateReferralCode: { type: String, index: true },

  // Soft delete ("Trash"). Trashed orders are hidden from admin lists/counts/stats
  // until restored; only an explicit "Delete Permanently" removes the document.
  isDeleted: { type: Boolean, default: false, index: true },
  deletedAt: { type: Date, default: null },

  // False only for an admin "Duplicate" draft, which never took stock out of inventory. Cancelling such an order must
  // not put stock back (it would invent inventory). Every other order took its stock when it was created.
  stockDeducted: { type: Boolean, default: true },
  // Set when a cancellation put the order's stock back, so it is never put back twice (and re-taken if the order is reactivated).
  stockRestockedAt: { type: Date, default: null },

  // Shipment details, set by the CRM (or staff). Also written to the timeline / adminNotes for the dashboard.
  tracking: {
    number: String,
    carrier: String, // the carrier's name as the customer reads it ("DHL", "UPS", or a name typed for Other)
    url: String,
    updatedAt: Date,
    // Set from the "Shipment tracking" box on Edit order (src/app/api/admin/orders/[id]/shipment).
    shippedAt: Date,          // date only, stored at noon UTC
    estimatedDelivery: Date,  // date only, stored at noon UTC
    emailedAt: Date,          // when the customer was last emailed the tracking details
  },

  // DHL Express shipment created from the Edit order screen (src/lib/dhl). Its label / invoice PDFs are kept in
  // ShipmentDocument (not here) so order lists stay light. Also copied into `tracking` above for the customer.
  dhl: {
    shipmentTrackingNumber: String,
    trackingUrl: String,
    productCode: String,
    environment: String,          // 'test' | 'production': a test-environment label is not a real shipment
    packages: [{ trackingNumber: String, weight: Number, length: Number, width: Number, height: Number }],
    documents: [{ typeCode: String, documentId: mongoose.Schema.Types.ObjectId }],
    estimatedDelivery: Date,
    createdAt: Date,
    createdBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
    lastTrackedAt: Date,
    lastStatus: String,
    // Short claim while a shipment is being created, so a double click can never buy two labels.
    creatingSince: Date,
  },

  // The DHL undertaking letter's wording changed for this order only (src/lib/undertaking.js applyLetterEdits): per
  // order line (index in items), the item name and/or "material declared" text to print instead of the product's.
  undertaking: {
    edits: { type: [{ _id: false, index: Number, productId: String, name: String, declared: String }], default: undefined },
    editedAt: Date,
    editedBy: { staffId: mongoose.Schema.Types.ObjectId, name: String },
  },

  // The post-delivery "how did we do?" email (src/lib/feedbackEmailService.js). `sendingSince` is a short claim so two
  // senders can never mail the same order.
  feedbackEmail: {
    sentAt: Date,
    messageId: String,
    lastError: String,
    lastAttemptAt: Date,
    sendingSince: Date,
  },

  // The automatic "please confirm your size" email (src/lib/sizeConfirmationService.js) waits a while after the order
  // is placed (SIZE_CONFIRMATION_DELAY_MINUTES, default 30). `dueAt` is when it should go out; the scheduler
  // (src/lib/sizeConfirmationScheduler.js) sends due ones and clears `dueAt`. Stored here so a restart never loses it.
  // `sendingSince` is a short claim so two overlapping scans never send the same email twice.
  sizeConfirmationEmail: {
    dueAt: { type: Date, default: undefined },
    sendingSince: { type: Date, default: undefined },
    attempts: { type: Number, default: undefined },
    lastError: { type: String, default: undefined },
    doneAt: { type: Date, default: undefined },
    outcome: { type: String, default: undefined },
  },

  refunds: { type: [RefundSchema], default: [] },

  timeline: [{
    status: String,
    message: String,
    timestamp: { type: Date, default: Date.now },
    source: { type: String, enum: ['System', 'Admin', 'Customer'], default: 'System' },
    // Internal notes (tracking changed, email failed): never shown to the customer.
    staffOnly: { type: Boolean, default: undefined }
  }]
}, { timestamps: true });

// Unique Constraints
OrderSchema.index({ orderNumber: 1 }, { unique: true });
OrderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// Performance Indexes
OrderSchema.index({ createdAt: -1 });
OrderSchema.index({ 'refunds.status': 1 });
OrderSchema.index({ 'sizeConfirmationEmail.dueAt': 1 }, { sparse: true });

// Cancelling an order that was never paid cancels its payment too: the payment status becomes Cancelled and any Stripe
// payment link is switched off so the customer can't pay for a cancelled order. Un-cancelling puts the payment back to
// Pending. Paid orders keep their payment status: that money is still held until someone refunds it.
// Runs on every save, so every way of cancelling (admin, bulk, customer account, CRM) behaves the same.
// Returns the Stripe payment link id to switch off, if any.
export function syncPaymentWithCancellation(order) {
  if (!order?.payment) return null;
  if (order.status === 'Cancelled' && ['Pending', 'Failed'].includes(order.payment.status)) {
    order.payment.status = 'Cancelled';
    if (order.paymentLink?.stripePaymentLinkId && order.paymentLink.active !== false) {
      order.paymentLink.active = false;
      return order.paymentLink.stripePaymentLinkId;
    }
  } else if (order.status !== 'Cancelled' && order.status !== 'Refunded' && order.payment.status === 'Cancelled') {
    order.payment.status = 'Pending';
  }
  return null;
}

OrderSchema.pre('save', function syncPaymentOnStatusChange() {
  if (!this.isModified('status')) return;
  const linkId = syncPaymentWithCancellation(this);
  if (linkId) this.$locals.deactivatePaymentLinkId = linkId;
});

OrderSchema.post('save', async function deactivateCancelledPaymentLink(doc) {
  const linkId = doc.$locals?.deactivatePaymentLinkId;
  if (!linkId) return;
  doc.$locals.deactivatePaymentLinkId = null;
  try {
    const { deactivateStripePaymentLink } = await import('@/lib/orderPaymentLink');
    await deactivateStripePaymentLink(linkId);
  } catch (e) {
    console.error('[Order cancel] could not deactivate Stripe payment link', linkId, e?.message);
  }
});

// Dev hot reload keeps the previously compiled model; drop it when it predates the current schema so new fields aren't stripped.
if (process.env.NODE_ENV !== 'production' && mongoose.models.Order && (!mongoose.models.Order.schema.path('refunds') || !mongoose.models.Order.schema.path('tracking.shippedAt') || !mongoose.models.Order.schema.path('payment.status').enumValues.includes('Cancelled') || !mongoose.models.Order.schema.path('marketingOptIn') || !mongoose.models.Order.schema.path('dhl.shipmentTrackingNumber') || !mongoose.models.Order.schema.path('sizeConfirmationEmail.dueAt'))) {
  mongoose.deleteModel('Order');
}

export default mongoose.models.Order || mongoose.model('Order', OrderSchema);
