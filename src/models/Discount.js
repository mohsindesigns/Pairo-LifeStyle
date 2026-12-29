import mongoose from 'mongoose';

const DiscountSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, index: true },
  type: { type: String, enum: ['percentage', 'fixed'], default: 'percentage' },
  value: { type: Number, required: true },
  minPurchase: { type: Number, default: 0 },
  startDate: { type: Date, default: Date.now },
  endDate: { type: Date },
  usageLimit: { type: Number }, // Total times this code can be used
  usageCount: { type: Number, default: 0 },
  usagePerUserLimit: { type: Number, default: 1 }, // Max times one user can use this
  isActive: { type: Boolean, default: true, index: true },
  isDeleted: { type: Boolean, default: false, index: true },
  deletedAt: { type: Date, default: null },
  // Set when the system (not an admin) created the code, e.g. 'abandoned-cart'.
  source: { type: String, default: null, index: true },
  // "Refer a friend" (src/lib/referrals/service.js). A referral code (source 'referral') belongs to the customer who
  // shares it: they can't use it themselves (src/lib/couponValidator.js). A reward code (source 'referral-reward')
  // records the friend order it thanks for; the unique index below makes sure one friend order earns one reward.
  referrerEmail: { type: String, default: undefined, lowercase: true, trim: true, index: true, sparse: true },
  referrerCustomerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: undefined },
  referralFriendOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: undefined },

  // Site-wide automatic discount: applied to every cart with no code typed (see src/lib/autoDiscount.js), announced on
  // the cart, cart drawer and checkout, and shown by the homepage "New Year sale" section. All the coupon's own
  // conditions (dates, minimum spend, usage limits...) still apply. autoApplyLabel is the name shoppers see.
  autoApply: { type: Boolean, default: false, index: true },
  autoApplyLabel: { type: String, default: "" },
  // Colour of the discounted price and the sale badge on the storefront (src/lib/displayPricing.js saleTone keeps
  // it readable on white). #rrggbb; checked by the coupon API.
  saleColor: { type: String, default: "#C8102E" },

  // Countdown banner: a bar above the site menu counting down to this coupon's end date (Admin → Coupons → edit →
  // "Countdown banner"). Shown only while the coupon is live and has an end date; see src/lib/saleCountdown.js.
  countdown: {
    enabled: { type: Boolean, default: false },
    template: { type: String, enum: ['split', 'ticker', 'minimal'], default: 'split' },
    headline: { type: String, default: "" },
    ctaText: { type: String, default: "" },
    ctaLink: { type: String, default: "" },
    placement: { type: String, enum: ['all', 'home', 'no-checkout'], default: 'all' },
    // Only show the bar in the last N hours before the end (0 = for the whole sale).
    showWithinHours: { type: Number, default: 0 },
    sticky: { type: Boolean, default: true },
    dismissible: { type: Boolean, default: true },
    barColor: { type: String, default: "" },
    accentColor: { type: String, default: "" },
  },

  // Advanced coupon conditions
  firstOrderOnly: { type: Boolean, default: false },
  userRegistrationRequired: { type: Boolean, default: false },
  newsletterSubscribedOnly: { type: Boolean, default: false },
  specificProducts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  specificCategories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],

  // Caps the discount amount a percentage coupon can take off (e.g. "20% off, up to $50")
  maxDiscountAmount: { type: Number, default: null },
  // Minimum number of items (total quantity) required in the cart
  minQuantity: { type: Number, default: 0 },
  // Only discounts items that are NOT already marked down (price < compareAtPrice)
  excludeSaleItems: { type: Boolean, default: false },
  // "Combine with Promotions & BOGO": whether this coupon may also apply to cart lines that already got a promotion
  // discount (on what is left of the line after it). Needs the promotion's own combineWithCoupons too. When off, the
  // coupon skips those lines and still applies to the rest of the cart. See src/lib/discountStacking.js.
  combineWithPromotions: { type: Boolean, default: false },
  // Restricts the coupon to a hand-picked list of customers. `specificCustomers` links the
  // ones that happen to have a registered account (used for fast ID-based matching at
  // checkout); `specificCustomerEmails` is the real source of truth — every targeted email,
  // whether or not it has an account yet, since an admin can target someone who's never
  // signed up. `notifiedCustomerEmails` tracks who's already received the auto-notification
  // email so re-saving the coupon (or re-activating it) never spams a repeat email.
  specificCustomers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Customer' }],
  specificCustomerEmails: [{ type: String }],
  notifiedCustomerEmails: [{ type: String }],
  // Anti-abuse: caps redemption to one per device/IP, tracked via hashed IP fingerprints
  oneRedemptionPerDevice: { type: Boolean, default: false },
  redeemedFingerprints: [{ type: String }],

  // Stripe sync — mirrors Promotion's stripe fields. Only coupons Stripe can
  // fully enforce on its own (simple percent/fixed off, optional minimum
  // spend, optional first-purchase-only) are pushed to Stripe; codes scoped
  // to specific products/categories/customers, registered/newsletter
  // customers, a capped max discount, a minimum quantity, sale-item
  // exclusion, per-device limiting, or a per-user limit above 1 have no
  // Stripe equivalent and are left local-only.
  stripeCouponId: { type: String, default: null },
  stripePromotionCodeId: { type: String, default: null },
  stripeSyncStatus: { type: String, enum: ['synced', 'unsupported', 'error', 'pending'], default: 'pending' },
  stripeSyncError: { type: String, default: null },
  stripeSyncKey: { type: String, default: null }
}, { timestamps: true });

DiscountSchema.index(
  { referralFriendOrderId: 1 },
  { unique: true, partialFilterExpression: { referralFriendOrderId: { $type: 'objectId' } } }
);

// Dev hot reload keeps the previously compiled model; drop it when it predates the referral fields.
if (process.env.NODE_ENV !== 'production' && mongoose.models.Discount && !mongoose.models.Discount.schema.path('referrerEmail')) {
  mongoose.deleteModel('Discount');
}

export default mongoose.models.Discount || mongoose.model('Discount', DiscountSchema);
