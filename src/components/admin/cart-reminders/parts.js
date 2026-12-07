"use client";

// Shared pieces of Orders › Abandoned Carts: the "Carts | Reminder emails | Activity | Settings" nav tabs, the
// WooCommerce on/off switch and the sending-status notices.

import Link from "next/link";
import { Notice } from "@/components/admin/wp-list";

const TABS = [
  { key: "carts", href: "/admin/abandoned-carts", label: "Carts" },
  { key: "emails", href: "/admin/abandoned-carts/emails", label: "Reminder emails" },
  { key: "activity", href: "/admin/abandoned-carts/activity", label: "Activity" },
  { key: "settings", href: "/admin/abandoned-carts/settings", label: "Settings" },
];

export function CartsNavTabs({ active }) {
  return (
    <nav className="flex flex-wrap items-end gap-x-1 md:gap-x-1.5 gap-y-1 border-b border-[#c3c4c7] mt-1 mb-2.5 pl-0.5" aria-label="Abandoned carts sections">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={`-mb-px px-2.5 py-[7px] md:py-[5px] border border-[#c3c4c7] text-[14px] font-semibold leading-[1.4] ${
            active === t.key
              ? "bg-[#f0f0f1] border-b-[#f0f0f1] text-[#000]"
              : "bg-[#dcdcde] border-b-0 text-[#50575e] hover:bg-white hover:text-[#3c434a]"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** WooCommerce-style toggle: green when on. Renders a button (role switch) with an optional label. */
export function Switch({ checked, onChange, label, disabled = false, srLabel, className = "" }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked ? "true" : "false"}
      aria-label={srLabel || undefined}
      disabled={disabled}
      onClick={() => !disabled && onChange?.(!checked)}
      className={`inline-flex items-center gap-1.5 bg-transparent border-0 p-0 text-inherit cursor-pointer disabled:cursor-default whitespace-nowrap ${className}`}
    >
      <span className={`relative inline-block w-8 h-4 rounded-[9px] shrink-0 transition-colors ${checked ? "bg-[#00a32a]" : "bg-[#c3c4c7]"}`} aria-hidden="true">
        <span className={`absolute top-[2px] w-3 h-3 rounded-full bg-white transition-[left] ${checked ? "left-[18px]" : "left-[2px]"}`} />
      </span>
      {label}
    </button>
  );
}

function ago(date, now) {
  const m = Math.max(0, Math.round((now - new Date(date).getTime()) / 60_000));
  if (m < 1) return "less than a minute ago";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

/**
 * The notices above the reminder list and settings: automatic sending state (with the real last
 * check of the cron route), test (sandbox) delivery, missing business address.
 * status: { enabled, deliveryMode, smtpConfigured, addressMissing, lastRunAt, checkIntervalMinutes }
 * now: the current time in ms (needed for the state notice; the caller keeps it ticking)
 */
export function SendingNotices({ status, showState = true, now = 0 }) {
  if (!status) return null;
  const interval = status.checkIntervalMinutes || 5;
  const last = status.lastRunAt ? new Date(status.lastRunAt).getTime() : null;
  const stale = last && now - last > (interval * 2 + 5) * 60_000;
  const nextIn = last ? Math.round((last + interval * 60_000 - now) / 60_000) : null;
  const live = status.deliveryMode === "live";
  const lastText = last ? `Last check: ${ago(last, now)}.` : "";
  const nextText = last && !stale ? (nextIn > 0 ? `Next check in ${nextIn} minute${nextIn === 1 ? "" : "s"}.` : "Next check due now.") : "";

  let state = null;
  if (showState) {
    if (!status.enabled) {
      state = (
        <Notice type="warning">
          <strong>Automatic sending is off.</strong> No reminder emails are sent until you turn on Automatic emails in{" "}
          <Link href="/admin/abandoned-carts/settings" className="text-[#2271b1] hover:text-[#135e96]">Settings</Link>.{lastText ? ` ${lastText}` : ""}
        </Notice>
      );
    } else if (!last) {
      state = (
        <Notice type="warning">
          <strong>Automatic sending is on, but no check has run yet.</strong> Reminders are sent by a check every {interval} minutes, and this server has not run one. Nothing is sent until it does.
        </Notice>
      );
    } else if (stale) {
      state = (
        <Notice type="warning">
          <strong>Automatic sending is on, but checks have stopped.</strong> {lastText} Checks should run every {interval} minutes.
        </Notice>
      );
    } else {
      state = (
        <Notice type={live ? "success" : "warning"}>
          <strong>{live ? "Automatic sending is on." : "Automatic sending is on, in test mode."}</strong> {lastText} {nextText}
        </Notice>
      );
    }
  }

  return (
    <>
      {state}
      {!live && (
        <Notice type="warning">
          <strong>Emails are in test mode:</strong> reminders are recorded but not delivered. Switch{" "}
          <Link href="/admin/abandoned-carts/settings#sending" className="text-[#2271b1] hover:text-[#135e96]">Settings › Sending</Link> to Live to send them.
        </Notice>
      )}
      {live && !status.smtpConfigured && (
        <Notice type="error">
          <strong>Live sending is on but the mail server (SMTP) is not configured,</strong> so reminders wait in the queue and are not delivered.
        </Notice>
      )}
      {status.addressMissing && (
        <Notice type="warning">
          <strong>Add your business address.</strong> {"{{store_address}}"} in the emails is empty until you fill in the postal address under{" "}
          <Link href="/admin/abandoned-carts/settings#sending" className="text-[#2271b1] hover:text-[#135e96]">Settings › Sending</Link>. US law (CAN-SPAM) requires a postal address in marketing emails.
        </Notice>
      )}
    </>
  );
}
