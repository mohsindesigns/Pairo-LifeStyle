import { normalizeBlocks, normalizeDesign, createBlock } from "@/components/admin/marketing/builder/blocks";

/** Template document -> API shape. */
export function serializeTemplate(t) {
  if (!t) return null;
  return {
    id: String(t._id),
    _id: String(t._id),
    name: t.name,
    description: t.description || "",
    category: t.category,
    subject: t.subject || "",
    preheader: t.preheader || "",
    blocks: Array.isArray(t.blocks) ? t.blocks : [],
    design: t.design && typeof t.design === "object" ? t.design : {},
    thumbnail: t.thumbnail || "",
    isStarter: Boolean(t.isStarter),
    starterKey: t.starterKey || null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/** Cleans blocks/design before they are stored. */
export function cleanContent(set) {
  if ("blocks" in set) set.blocks = normalizeBlocks(set.blocks);
  if ("design" in set) set.design = normalizeDesign(set.design);
  return set;
}

/** Content of a new, blank template. */
export function blankContent() {
  return {
    blocks: normalizeBlocks([
      createBlock("logo"),
      createBlock("heading", { text: "Your headline", eyebrow: "" }),
      createBlock("text", { html: "<p>Hi {{first_name|there}},</p><p>Write your message here.</p>", align: "left" }),
      createBlock("button", { label: "Browse the catalog", url: "/shop" }),
    ]),
    design: normalizeDesign({}),
  };
}

export const STARTER_READ_ONLY = "Starter templates are read-only. Use “Use template” to make an editable copy.";
