import mongoose from 'mongoose';

const PromotionSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: String,
  code: { type: String, sparse: true, index: true },
  isAutomatic: { type: Boolean, default: false },
  adminStatus: { 
    type: String, 
    enum: ['Active', 'Paused', 'Draft', 'Archived'], 
    default: 'Draft' 
  },
  priority: { type: Number, default: 0 },
  stackable: { type: Boolean, default: false },
  exclusive: { type: Boolean, default: false },
  // Whether a coupon (a typed code or the site-wide automatic coupon) may also apply to the cart lines this promotion
  // discounts. Stacking on a line needs this AND the coupon's own combineWithPromotions (src/lib/discountStacking.js);
  // otherwise the coupon skips those lines and still applies to the rest of the cart.
  combineWithCoupons: { type: Boolean, default: false },
  
  // Date Ranges
  startDate: Date,
  endDate: Date,

  // Condition AST (Phase 1: Simple object, Phase 2: Recursive)
  conditions: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },

  // Action Definitions
  actions: [{
    type: { 
      type: String, 
      enum: ['percentage_discount', 'fixed_discount', 'free_shipping', 'bxgy', 'fixed_product_price', 'quantity_tier', 'bundle'], 
      required: true 
    },
    target: { type: String, enum: ['cart', 'product', 'category', 'collection', 'shipping'], default: 'cart' },
    value: Number,
    targetIds: [String], // Specific products/categories/collections
    bxgyConfig: {
      // Legacy compatibility
      buyX: String,
      getY: String,
      // Advanced BOGO
      buyType: { type: String, enum: ['product', 'category', 'collection', 'all'], default: 'product' },
      buyTargetIds: [String],
      buyQty: { type: Number, default: 1 },
      getType: { type: String, enum: ['product', 'category', 'collection', 'all'], default: 'product' },
      getTargetIds: [String],
      getQty: { type: Number, default: 1 },
      discountType: { type: String, enum: ['percentage', 'fixed', 'free'], default: 'free' },
      discountValue: { type: Number, default: 100 },
      mustBeSameProduct: { type: Boolean, default: false },
      useCheapest: { type: Boolean, default: true },
      // What is free (src/lib/bogo.js): 'any' = any unit from the get pool (getType/getTargetIds); 'gift' = the gift
      // product(s) in getTargetIds, which the cart offers to add once the buy requirement is met. Promotions saved
      // before this field read as 'any' (their meaning in the engine).
      getMode: { type: String, enum: ['any', 'gift'], default: 'any' },
      // "Free item worth up to $X": the most taken off one free unit (null = no cap).
      maxFreeValue: { type: Number, default: null },
      // Repeat for every buy+get set (true, the old behaviour) or apply once per order (false).
      repeat: { type: Boolean, default: true },
      // Most free units in one order (null = no limit).
      maxFreeItems: { type: Number, default: null }
    },
    quantityTiers: [{
      quantity: Number,
      priceType: { type: String, enum: ['total', 'per_unit', 'percentage', 'fixed_discount'] },
      value: Number
    }],
    bundleConfig: {
      products: [{
        productId: String,
        quantity: { type: Number, default: 1 }
      }],
      priceType: { type: String, enum: ['fixed_price', 'discount_percentage', 'discount_fixed'] },
      value: Number
    }
  }],

  // Usage Limits
  usageLimits: {
    maxTotalUses: { type: Number, default: null },
    currentTotalUses: { type: Number, default: 0 },
    maxUsesPerCustomer: { type: Number, default: 1 }
  },

  // Targeting (Phase 2/3)
  customerSegments: [String],

  // Stripe sync — only coupon-code promotions with a single simple cart-wide
  // percentage_discount/fixed_discount action can be represented as a Stripe
  // Coupon + PromotionCode (Stripe has no concept of BOGO, bundles, tiers,
  // free shipping, or product/category targeting). Used so admin-generated
  // Payment Links can accept these codes on Stripe's own hosted page.
  stripeCouponId: { type: String, default: null },
  stripePromotionCodeId: { type: String, default: null },
  stripeSyncStatus: { type: String, enum: ['synced', 'unsupported', 'error', 'pending'], default: 'pending' },
  stripeSyncError: { type: String, default: null },
  stripeSyncKey: { type: String, default: null },

  // Metadata & Analytics
  analytics: {
    timesUsed: { type: Number, default: 0 },
    discountDistributed: { type: Number, default: 0 },
    revenueGenerated: { type: Number, default: 0 }
  },
  
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for uniqueness (allowing multiple automatic promotions without codes)
PromotionSchema.index(
  { code: 1 },
  {
    unique: true, 
    partialFilterExpression: { code: { $type: "string" } } 
  }
);

// Dynamic status calculation
PromotionSchema.virtual('status').get(function() {
  const now = new Date();
  if (this.adminStatus !== 'Active') return this.adminStatus;
  if (this.startDate && now < this.startDate) return 'Scheduled';
  if (this.endDate && now > this.endDate) return 'Expired';
  if (this.usageLimits.maxTotalUses && this.usageLimits.currentTotalUses >= this.usageLimits.maxTotalUses) return 'Exhausted';
  return 'Active';
});

export default mongoose.models.Promotion || mongoose.model('Promotion', PromotionSchema);
