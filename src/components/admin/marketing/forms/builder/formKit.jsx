"use client";

// The sign-up form builder's kits for the shared BlockBuilder: one for the form (before signing
// up) and one for the thank-you view, which differ only in the blocks they offer.

import {
  AtSign,
  BadgeCheck,
  Cake,
  Columns2,
  Heading,
  Image as ImageIcon,
  Info,
  Minus,
  MousePointerClick,
  MoveVertical,
  Phone,
  Send,
  SquareCheck,
  Ticket,
  Type,
  UserRound,
  Users,
} from "lucide-react";
import {
  FORM_BLOCK_LABELS,
  FORM_COLUMN_CHILD_TYPES,
  SINGLE_TYPES,
  cloneFormBlock,
  createFormBlock,
  formBlockSummary,
  libraryFor,
} from "@/lib/signupForms/blocks";
import FormBlockFields, { FormColumnsOptions } from "./FormBlockFields";

const ICONS = {
  logo: BadgeCheck,
  heading: Heading,
  text: Type,
  image: ImageIcon,
  button: MousePointerClick,
  email: AtSign,
  first_name: UserRound,
  phone: Phone,
  birthday: Cake,
  gender: Users,
  consent: SquareCheck,
  submit: Send,
  smallprint: Info,
  coupon: Ticket,
  columns: Columns2,
  divider: Minus,
  spacer: MoveVertical,
};

export function FormBlockIcon({ type, ...rest }) {
  const Icon = ICONS[type] || Type;
  return <Icon aria-hidden="true" {...rest} />;
}

function createChild(t) {
  return createFormBlock(t, t === "heading" ? { size: 18, align: "left" } : t === "text" ? { size: 14, align: "left" } : t === "button" ? { align: "left" } : {});
}

function makeKit(state) {
  return {
    noun: "form",
    library: libraryFor(state),
    labels: FORM_BLOCK_LABELS,
    Icon: FormBlockIcon,
    createBlock: (type) => createFormBlock(type),
    cloneBlock: cloneFormBlock,
    summary: formBlockSummary,
    BlockFields: FormBlockFields,
    ColumnsOptions: FormColumnsOptions,
    childTypes: FORM_COLUMN_CHILD_TYPES,
    createChild,
    libraryTip:
      state === "success"
        ? "This is what people see after signing up. Use {{ first_name }} and {{ coupon_code }} in headings, text and buttons."
        : "Drag a block to where you want it, or click it to add it below the selected block. A form needs one Email field and one Submit button.",
    cannotAdd: (type, blocks) => (SINGLE_TYPES.includes(type) && blocks.some((b) => b.type === type) ? `Only one ${FORM_BLOCK_LABELS[type]} block per form.` : ""),
    cannotDuplicate: (block) => SINGLE_TYPES.includes(block.type),
  };
}

export const FORM_KITS = { form: makeKit("form"), success: makeKit("success") };
