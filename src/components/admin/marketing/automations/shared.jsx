"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Ellipsis, TriangleAlert, ShieldAlert } from "lucide-react";
import { ConfirmDialog } from "@/components/admin/marketing/ui";
import { STEP_META, BUILTIN_RECOVERY } from "./meta";
import { describeTrigger } from "./flow-model";
import { sourceLabel } from "@/lib/marketing/sources";

/** Closes a popover on outside click / Escape. */
export function useDismiss(open, ref, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, ref, onClose]);
}

/** Arrow-key navigation inside a role=menu container. */
export function menuKeys(e) {
  const items = [...e.currentTarget.querySelectorAll('[role="menuitem"]:not(:disabled)')];
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  let next = null;
  if (e.key === "ArrowDown") next = items[(i + 1) % items.length];
  else if (e.key === "ArrowUp") next = items[(i - 1 + items.length) % items.length];
  else if (e.key === "Home") next = items[0];
  else if (e.key === "End") next = items[items.length - 1];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

/**
 * Kebab menu. items: [{ label, icon, onClick, disabled, tone: "danger", separator }]
 */
export function Menu({ label = "More actions", items, align = "right", buttonClassName = "mk-iconbtn" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuId = useId();
  useDismiss(open, ref, () => setOpen(false));
  useEffect(() => {
    if (open) requestAnimationFrame(() => ref.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus());
  }, [open]);
  return (
    <div className="mkf-menu" ref={ref}>
      <button
        type="button"
        className={buttonClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <Ellipsis aria-hidden="true" />
      </button>
      {open && (
        <div className="mkf-menu-pop" role="menu" id={menuId} data-align={align} onKeyDown={menuKeys} onClick={(e) => e.stopPropagation()}>
          {items.filter(Boolean).map((it, i) =>
            it.separator ? (
              <div key={`sep-${i}`} className="mkf-menu-sep" role="separator" />
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                className="mkf-menu-item"
                data-tone={it.tone}
                disabled={it.disabled}
                title={it.title}
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
              >
                {it.icon && <it.icon aria-hidden="true" />}
                {it.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

export function StepTile({ type, size }) {
  const meta = STEP_META[type] || STEP_META.exit;
  const Icon = meta.Icon;
  return (
    <div className="mkf-tile" data-tone={meta.tone} style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      <Icon />
    </div>
  );
}

/** SPEC 12.5: the store already sends its own abandoned-cart recovery email. */
export function RecoveryWarning({ compact = false }) {
  if (compact) {
    return (
      <div className="mkf-recipe-warn" role="note">
        <TriangleAlert aria-hidden="true" />
        <div>
          The store already sends its own cart reminder emails.{" "}
          <Link className="mk-link" href={BUILTIN_RECOVERY.settingsHref}>
            Review it
          </Link>{" "}
          so shoppers don&apos;t get both.
        </div>
      </div>
    );
  }
  return (
    <div className="mk-notice mk-notice--warning" role="note">
      <TriangleAlert aria-hidden="true" />
      <div className="mk-notice-body">
        <div className="mk-notice-title">The store already has a recovery email</div>
        <div>
          The store&apos;s own cart reminder emails go out automatically to shoppers who leave checkout. Running this flow
          as well means shoppers get two sets of reminders. They are set up under{" "}
          <Link className="mk-link" href={BUILTIN_RECOVERY.settingsHref}>
            Orders → Cart Reminder Emails
          </Link>
          , and the carts they have emailed are listed in{" "}
          <Link className="mk-link" href={BUILTIN_RECOVERY.cartsHref}>
            Abandoned Carts
          </Link>
          . Turn those reminders off there if you use this flow instead.
        </div>
      </div>
    </div>
  );
}

export function ConsentWarning() {
  return (
    <div className="mk-notice mk-notice--warning" role="note">
      <ShieldAlert aria-hidden="true" />
      <div className="mk-notice-body">
        <div className="mk-notice-title">Also emails people who have not opted in</div>
        <div>
          &ldquo;All eligible&rdquo; includes contacts who gave you their address (a form, an order) without ticking a marketing
          opt-in. Keep these emails closely related to what they asked for. Unsubscribed, bounced and complained contacts are
          never emailed.
        </div>
      </div>
    </div>
  );
}

/** Confirmation before a flow goes live. */
export function ActivateDialog({ open, automation, busy, onConfirm, onCancel }) {
  if (!automation) return null;
  const isCart = automation.trigger?.type === "cart.abandoned";
  const allEligible = automation.consentMode === "all_eligible";
  const resumed = automation.status === "paused";
  return (
    <ConfirmDialog
      open={open}
      title={resumed ? `Resume “${automation.name}”?` : `Activate “${automation.name}”?`}
      tone="primary"
      confirmLabel={resumed ? "Resume flow" : "Activate flow"}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
      body={
        <div className="mkf-form" style={{ gap: 10 }}>
          <div>
            From now on, people who match <strong>{describeTrigger(automation.trigger, { categoryLabel: sourceLabel })}</strong> enter this flow
            {automation.emailCount ? ` and receive up to ${automation.emailCount} email${automation.emailCount === 1 ? "" : "s"}` : ""}.
            {resumed ? " People already in the flow continue where they paused." : ""}
          </div>
          <div className="mkf-help">
            {allEligible ? "Sends to subscribed and not-subscribed contacts." : "Sends only to contacts who opted in to marketing."} Consent
            is checked again before every email.
          </div>
          {isCart && <RecoveryWarning compact />}
          {allEligible && (
            <div className="mkf-recipe-warn" role="note">
              <ShieldAlert aria-hidden="true" />
              <div>This flow also emails contacts who never opted in to marketing.</div>
            </div>
          )}
        </div>
      }
    />
  );
}
