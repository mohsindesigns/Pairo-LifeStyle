"use client";

import { useSyncExternalStore } from "react";

// Layout modes of the admin menu, following the WordPress admin breakpoints:
//   "full"   >= 961px          full 160px menu (or "rail" when the user folded it)
//   "rail"   783px - 960px     36px icon-only menu, submenus open as flyouts
//   "drawer" <= 782px          menu hidden off-canvas, opened by the "Menu" button in the top bar
// The Topbar switches its own height at the same 783px boundary (min-[783px]: classes).
export const DRAWER_QUERY = "(max-width: 782px)";
export const RAIL_QUERY = "(max-width: 960px)";

export const MENU_BUTTON_ID = "admin-menu-toggle";
export const SIDEBAR_ID = "admin-sidebar";

const FOLD_KEY = "pairo-admin-menu-folded";
const FOLD_EVENT = "pairo-admin-menu-fold";

function subscribeViewport(onChange) {
  const lists = [DRAWER_QUERY, RAIL_QUERY].map((q) => window.matchMedia(q));
  lists.forEach((mq) => mq.addEventListener("change", onChange));
  return () => lists.forEach((mq) => mq.removeEventListener("change", onChange));
}

function readViewport() {
  if (window.matchMedia(DRAWER_QUERY).matches) return "small";
  if (window.matchMedia(RAIL_QUERY).matches) return "medium";
  return "wide";
}

/** "small" (<= 782px), "medium" (783-960px) or "wide" (>= 961px). */
export function useViewportSize() {
  return useSyncExternalStore(subscribeViewport, readViewport, () => "wide");
}

function subscribeFold(onChange) {
  window.addEventListener("storage", onChange);
  window.addEventListener(FOLD_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(FOLD_EVENT, onChange);
  };
}

// Fallback when localStorage is unavailable (e.g. blocked storage): the toggle still works for this visit.
let memoryFold = false;

function readFold() {
  try {
    return window.localStorage.getItem(FOLD_KEY) === "1";
  } catch {
    return memoryFold;
  }
}

/** Whether the user collapsed the menu with "Collapse menu" (remembered in localStorage). */
export function useMenuFolded() {
  return useSyncExternalStore(subscribeFold, readFold, () => false);
}

export function setMenuFolded(folded) {
  memoryFold = folded;
  try {
    if (folded) window.localStorage.setItem(FOLD_KEY, "1");
    else window.localStorage.removeItem(FOLD_KEY);
  } catch {
    // storage unavailable: readFold falls back to memoryFold
  }
  window.dispatchEvent(new Event(FOLD_EVENT));
}

export function navMode(size, folded) {
  if (size === "small") return "drawer";
  if (size === "medium" || folded) return "rail";
  return "full";
}
