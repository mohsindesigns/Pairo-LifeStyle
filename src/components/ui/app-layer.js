"use client";

// Mounting and focus plumbing shared by the app's own imperative overlays (confirm-dialog.js,
// preview-panel.js): a React root on a fresh <body> child, a focus trap and the dashboard/store look.

import { createRoot } from "react-dom/client";

/** Renders `render(close)` into its own root on <body>; `close()` unmounts it. Returns close. */
export function mountLayer(render) {
  const host = document.createElement("div");
  host.setAttribute("data-app-layer", "");
  document.body.appendChild(host);
  const root = createRoot(host);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    // Unmount after the current event so React is not torn down mid-handler.
    setTimeout(() => {
      root.unmount();
      host.remove();
    }, 0);
  };
  root.render(render(close));
  return close;
}

/** "wp" when the dashboard is on screen, otherwise "store". */
export function layerVariant() {
  if (typeof document === "undefined") return "store";
  return document.querySelector(".admin-dashboard-container") ? "wp" : "store";
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab / Shift+Tab inside `container`. Call from the container's onKeyDown. */
export function trapTab(e, container) {
  if (e.key !== "Tab" || !container) return;
  const items = [...container.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) {
    e.preventDefault();
    container.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === container)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Stops the page behind from scrolling while a layer is open; returns the undo function. */
export function lockScroll() {
  const el = document.documentElement;
  const prev = el.style.overflow;
  el.style.overflow = "hidden";
  return () => {
    el.style.overflow = prev;
  };
}
