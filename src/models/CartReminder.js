import mongoose from "mongoose";

const { Schema } = mongoose;

// One abandoned-cart reminder email (Store › Abandoned Carts › Reminder emails). Every active
// reminder is sent at most once per cart, in order of its delay (src/lib/cartReminders/engine.js).
const CartReminderSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    active: { type: Boolean, default: false, index: true },

    // "Send this email <value> <unit> after the cart is left".
    delay: {
      value: { type: Number, default: 1, min: 0 },
      unit: { type: String, enum: ["minutes", "hours", "days"], default: "hours" },
    },
    // "Only send if the cart total is at least / at most $X" (amount null = every cart).
    cartTotal: {
      op: { type: String, enum: ["at_least", "at_most"], default: "at_least" },
      amount: { type: Number, default: null },
    },
    // "Products in cart": any product, or the cart contains any of these products / categories.
    products: {
      mode: { type: String, enum: ["any", "products", "categories"], default: "any" },
      productIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
      categoryIds: [{ type: Schema.Types.ObjectId, ref: "Category" }],
    },

    discount: {
      mode: { type: String, enum: ["none", "personal", "coupon"], default: "none" },
      // A personal one-time code made for each shopper when the email is sent.
      personal: {
        type: { type: String, enum: ["percent", "fixed"], default: "percent" },
        amount: { type: Number, default: 15 },
        expiresHours: { type: Number, default: 48 },
        minOrder: { type: Number, default: 0 },
        reuseEarlier: { type: Boolean, default: true },
      },
      // An existing coupon (Discount) everyone gets.
      couponId: { type: Schema.Types.ObjectId, ref: "Discount", default: null },
    },

    subject: { type: String, default: "", maxlength: 300 },
    preheader: { type: String, default: "", maxlength: 300 },
    contentMode: { type: String, enum: ["visual", "html"], default: "visual" },
    // Visual builder content (same shape as EmailTemplate: blocks + design).
    blocks: { type: Schema.Types.Mixed, default: undefined },
    design: { type: Schema.Types.Mixed, default: undefined },
    // HTML code content, sent as written (merge tags replaced).
    html: { type: String, default: "" },

    // The emails created on first load are tagged so they are only ever created once.
    seedKey: { type: String, default: undefined },
    updatedByName: { type: String, maxlength: 200 },
  },
  { timestamps: true }
);

CartReminderSchema.index({ seedKey: 1 }, { unique: true, partialFilterExpression: { seedKey: { $type: "string" } } });

export default mongoose.models.CartReminder || mongoose.model("CartReminder", CartReminderSchema);
