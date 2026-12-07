import {
  BadgeCheck,
  Columns2,
  Heading,
  Image as ImageIcon,
  Minus,
  MousePointerClick,
  MoveVertical,
  Newspaper,
  PanelBottom,
  Share2,
  ShoppingBag,
  Ticket,
  Type,
} from "lucide-react";

/** Lucide icon for each block type. */
export const BLOCK_ICONS = {
  logo: BadgeCheck,
  heading: Heading,
  text: Type,
  button: MousePointerClick,
  image: ImageIcon,
  products: ShoppingBag,
  blog: Newspaper,
  coupon: Ticket,
  columns: Columns2,
  divider: Minus,
  spacer: MoveVertical,
  social: Share2,
  footer: PanelBottom,
};

export function BlockIcon({ type, ...rest }) {
  const Icon = BLOCK_ICONS[type] || Type;
  return <Icon aria-hidden="true" {...rest} />;
}
