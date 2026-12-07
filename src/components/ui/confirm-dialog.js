"use client";

/**
 * The app's own confirmation dialog: use it instead of window.confirm().
 *
 *   import { confirmDialog } from "@/components/ui/confirm-dialog";
 *   if (!(await confirmDialog({ title: "Delete this page?", message: "It moves to Trash.", confirmLabel: "Delete", danger: true }))) return;
 *
 * Resolves true (confirmed) or false (cancelled: Cancel, Escape or a click outside). Accessible:
 * role="alertdialog", aria-modal, labelled and described, focus trapped inside and returned to the
 * element that had it. Danger dialogs focus Cancel first so Enter never deletes by accident.
 * Works anywhere on the client (no provider needed); `useConfirm()` returns the same function for
 * code that prefers a hook. For plain messages use react-hot-toast, never window.alert().
 */

import { useEffect, useId, useRef } from "react";
import "./app-dialog.css";
import { layerVariant, lockScroll, mountLayer, trapTab } from "./app-layer";

function ConfirmView({ title, message, confirmLabel, cancelLabel, danger, variant, onDone }) {
  const panelRef = useRef(null);
  const cancelRef = useRef(null);
  const okRef = useRef(null);
  const titleId = useId();
  const msgId = useId();

  useEffect(() => {
    const restore = document.activeElement;
    const unlock = lockScroll();
    (danger ? cancelRef.current : okRef.current)?.focus({ preventScroll: true });
    return () => {
      unlock();
      if (restore && typeof restore.focus === "function" && document.contains(restore)) restore.focus({ preventScroll: true });
    };
  }, [danger]);

  return (
    <div className="app-layer" data-variant={variant}>
      <div className="app-layer__backdrop" aria-hidden="true" onClick={() => onDone(false)} />
      <div
        ref={panelRef}
        className="app-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? msgId : undefined}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone(false);
            return;
          }
          trapTab(e, panelRef.current);
        }}
      >
        <div className="app-confirm__body">
          <h2 id={titleId} className="app-confirm__title">
            {title}
          </h2>
          {message ? (
            <p id={msgId} className="app-confirm__message">
              {message}
            </p>
          ) : null}
        </div>
        <div className="app-confirm__foot">
          <button ref={cancelRef} type="button" className="app-btn" onClick={() => onDone(false)}>
            {cancelLabel}
          </button>
          <button ref={okRef} type="button" className={`app-btn ${danger ? "app-btn--danger" : "app-btn--primary"}`} onClick={() => onDone(true)}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * @param {{ title?: string, message?: import("react").ReactNode, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title = "Are you sure?", message, confirmLabel = "OK", cancelLabel = "Cancel", danger = false } = {}) {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const variant = layerVariant();
    mountLayer((unmount) => (
      <ConfirmView
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        danger={danger}
        variant={variant}
        onDone={(ok) => {
          unmount();
          resolve(ok);
        }}
      />
    ));
  });
}

export function useConfirm() {
  return confirmDialog;
}
