// The email builder's kit: what the shared block builder (BlockBuilder) needs to know about email
// blocks. The sign-up form builder has its own kit (src/components/admin/marketing/forms/builder).
//
// A kit: { noun, library, labels, Icon, createBlock, cloneBlock, summary, BlockFields, libraryTip,
//   isPinned?, pinnedLayer?, PinnedSettings?, childTypes?, createChild?, childSummary?,
//   ColumnsOptions?, cannotAdd?(type, blocks), cannotDuplicate?(block) }.

import { BLOCK_LIBRARY, BLOCK_LABELS, COLUMN_CHILD_TYPES, cloneBlock, createBlock } from "./blocks";
import { BlockIcon } from "./icons";
import { BlockFields, EmailColumnsOptions, EmailFooterSettings, createEmailChild, emailChildSummary } from "./BlockSettings";

/** One-line description of a block in the layers list. */
export function emailBlockSummary(block) {
  const p = block.props || {};
  switch (block.type) {
    case "heading":
      return p.text || "Empty heading";
    case "text":
      return String(p.html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim() || "Empty text";
    case "button":
      return p.label || "Button";
    case "image":
      return p.alt || (p.src ? "Image" : "No image yet");
    case "products":
      return p.source === "newest" ? `Newest ${p.count || 4}` : p.source === "featured" ? `Featured ${p.count || 4}` : `${(p.productIds || []).length} hand-picked`;
    case "blog":
      return `Latest ${p.count || 3}${p.category ? ` in ${p.category}` : ""}`;
    case "coupon":
      return p.code || "No code";
    case "spacer":
      return `${p.height || 24}px`;
    case "columns":
      return `${(p.left || []).length} + ${(p.right || []).length} blocks`;
    case "logo":
      return "Brand mark";
    default:
      return "";
  }
}

export const EMAIL_KIT = {
  noun: "email",
  library: BLOCK_LIBRARY,
  labels: BLOCK_LABELS,
  Icon: BlockIcon,
  createBlock,
  cloneBlock,
  summary: emailBlockSummary,
  BlockFields,
  libraryTip: "Drag a block to where you want it in the email, or click it to add it below the selected block. The footer with the unsubscribe link is always included.",
  isPinned: (b) => b.type === "footer",
  pinnedLayer: () => ({ name: "Footer", sub: "Unsubscribe, preferences and address (locked)" }),
  PinnedSettings: EmailFooterSettings,
  childTypes: COLUMN_CHILD_TYPES,
  createChild: createEmailChild,
  childSummary: emailChildSummary,
  ColumnsOptions: EmailColumnsOptions,
};
