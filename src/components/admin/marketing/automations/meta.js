"use client";

import { createElement } from "react";
import {
  Mail,
  Hourglass,
  Split,
  Tag,
  CircleStop,
  Zap,
  UserPlus,
  BellRing,
  FolderInput,
  ShoppingBag,
  ShoppingCart,
  Timer,
  Hand,
} from "lucide-react";

// Visual vocabulary for the flow editor: one icon + tone per step type and trigger.

export const STEP_META = {
  email: { Icon: Mail, tone: "email", label: "Email" },
  wait: { Icon: Hourglass, tone: "wait", label: "Wait" },
  condition: { Icon: Split, tone: "condition", label: "Condition" },
  action: { Icon: Tag, tone: "action", label: "Action" },
  exit: { Icon: CircleStop, tone: "exit", label: "Exit" },
};

export const TRIGGER_ICONS = {
  "contact.subscribed": BellRing,
  "contact.created": UserPlus,
  "source.added": FolderInput,
  "order.placed": ShoppingBag,
  "cart.abandoned": ShoppingCart,
  "tag.added": Tag,
  inactivity: Timer,
  manual: Hand,
};

export function triggerIcon(type) {
  return TRIGGER_ICONS[type] || Zap;
}

/** <TriggerIcon type="order.placed" /> renders the trigger's icon. */
export function TriggerIcon({ type, ...props }) {
  return createElement(TRIGGER_ICONS[type] || Zap, { "aria-hidden": true, ...props });
}

// Where the store's own abandoned-cart recovery email lives (SPEC 12.5).
export const BUILTIN_RECOVERY = {
  settingsHref: "/admin/abandoned-carts/emails",
  cartsHref: "/admin/abandoned-carts",
};

export const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "UTC",
  "Europe/London",
];
