import mongoose from "mongoose";

const { Schema } = mongoose;

// A reusable email design made in the email builder. Starter templates (isStarter, starterKey)
// are seeded from src/components/admin/marketing/builder/starters.js by ensureStarterTemplates()
// in src/lib/marketing/render.js and are read-only: "Use template" copies them.
const EmailTemplateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 400, default: "" },
    category: { type: String, enum: ["campaign", "automation", "starter"], default: "campaign", index: true },
    subject: { type: String, trim: true, maxlength: 200, default: "" },
    preheader: { type: String, trim: true, maxlength: 250, default: "" },
    blocks: { type: Schema.Types.Mixed, default: () => [] }, // [{ id, type, props }]
    design: { type: Schema.Types.Mixed, default: () => ({}) }, // { accent, background, contentBackground, font, radius }
    thumbnail: { type: String, default: "" },
    isStarter: { type: Boolean, default: false, index: true },
    starterKey: { type: String, default: undefined },
    starterVersion: { type: Number, default: undefined },
    createdBy: { type: Schema.Types.ObjectId, ref: "Staff" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "Staff" },
  },
  { timestamps: true, minimize: false }
);

// One document per starter, even when two requests seed at the same time.
EmailTemplateSchema.index({ starterKey: 1 }, { unique: true, partialFilterExpression: { starterKey: { $type: "string" } } });
EmailTemplateSchema.index({ isStarter: 1, updatedAt: -1 });

delete mongoose.models.EmailTemplate;
export default mongoose.models.EmailTemplate || mongoose.model("EmailTemplate", EmailTemplateSchema);
