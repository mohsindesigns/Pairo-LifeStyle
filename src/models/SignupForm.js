import mongoose from "mongoose";

// A storefront sign-up form (Email Marketing › Sign-up forms): a popup, slide-in, top bar, footer
// column or page section that captures email subscribers. The shape is defined and cleaned by
// src/lib/signupForms/defaults.js (normalizeFormInput); the nested settings are stored as plain
// objects so the editor and the storefront read exactly what was saved.
const SignupFormSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    status: { type: String, enum: ["live", "draft"], default: "draft", index: true },
    type: { type: String, enum: ["popup", "slidein", "topbar", "footer", "section"], default: "popup", index: true },
    // "announcement": image + button link, no email field (kept from the old storefront popup).
    kind: { type: String, enum: ["signup", "announcement"], default: "signup" },
    // "blocks": the drag & drop builder; "visual": the fixed visual builder; "html": HTML code.
    contentMode: { type: String, enum: ["blocks", "visual", "html"], default: "visual" },
    visual: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Drag & drop content { design, form, success }, normalised on save (src/lib/signupForms/blocks.js).
    // Kept when another mode is active, so switching back loses nothing.
    blocks: { type: mongoose.Schema.Types.Mixed, default: null },
    announcement: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Sanitised on save and again on render (src/lib/signupForms/html.js).
    html: { type: String, default: "" },
    htmlTemplate: { type: String, default: "" },
    rules: { type: mongoose.Schema.Types.Mixed, default: {} },
    afterSignup: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Set on the form created from the old Settings › General › Popup, so the migration runs once.
    legacyKey: { type: String, default: undefined },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
  },
  { timestamps: true, minimize: false }
);

SignupFormSchema.index({ legacyKey: 1 }, { unique: true, sparse: true });

delete mongoose.models.SignupForm;
export default mongoose.models.SignupForm || mongoose.model("SignupForm", SignupFormSchema);
