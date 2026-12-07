"use client";

// More wp-admin building blocks, alongside ./wp.js: notices, list-table navigation,
// row actions, postboxes and the form-table layout. Plain WordPress look: white boxes,
// #c3c4c7 borders, #2271b1 links, 13px text, no cards/gradients/large icons.

import React from "react";
import Link from "next/link";
import { WP } from "@/components/admin/wp";
import { PreviewLink } from "@/components/ui/preview-panel";

const NOTICE_BORDER = {
  info: "border-l-[#72aee6]",
  success: "border-l-[#00a32a]",
  warning: "border-l-[#dba617]",
  error: "border-l-[#d63638]",
};

/** WordPress admin notice: white box, 4px coloured left border. */
export function Notice({ type = "info", children, onDismiss, className = "" }) {
  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={`relative bg-white border border-[#c3c4c7] border-l-4 ${NOTICE_BORDER[type] || NOTICE_BORDER.info} shadow-[0_1px_1px_rgba(0,0,0,.04)] px-3 py-2 my-2 text-[13px] text-[#1d2327] ${onDismiss ? "pr-9" : ""} ${className}`}
    >
      {children}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss this notice"
          className="absolute top-1.5 right-1.5 w-6 h-6 bg-transparent border-0 text-[#787c82] hover:text-[#d63638] cursor-pointer text-[16px] leading-none"
        >
          ×
        </button>
      )}
    </div>
  );
}

/** "Bulk actions [Apply]" + filters on the left, search box on the right. */
export function TableNav({ children, search }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-2">
      {children}
      <span className="flex-1" />
      {search}
    </div>
  );
}

/** WP search box: input + "Search X" button. Calls onSubmit on Enter or click. */
export function SearchBox({ value, onChange, onSubmit, label = "Search", placeholder = "" }) {
  return (
    <form
      role="search"
      onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}
      className="flex items-center gap-1.5 w-full md:w-auto"
    >
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${WP.input} md:w-[200px]`}
      />
      <button type="submit" className={`${WP.btnSecondary} whitespace-nowrap`}>{label}</button>
    </form>
  );
}

/** "12 items  « ‹ 1 of 3 › »" */
export function Pagination({ total, page = 1, pages = 1, onPage, noun = "items" }) {
  const n = Number(total) || 0;
  const btn = "inline-flex items-center justify-center min-w-[30px] min-h-[30px] px-1.5 border border-[#2271b1] text-[#2271b1] bg-[#f6f7f7] rounded-[3px] text-[16px] leading-none cursor-pointer hover:bg-[#f0f0f1] disabled:border-[#dcdcde] disabled:text-[#a7aaad] disabled:cursor-default disabled:hover:bg-[#f6f7f7]";
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 my-2 text-[13px] text-[#50575e]">
      <span>{n} {n === 1 ? noun.replace(/s$/, "") : noun}</span>
      {pages > 1 && (
        <span className="flex items-center gap-1">
          <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page">«</button>
          <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
          <span className="px-1.5">{page} of {pages}</span>
          <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
          <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page">»</button>
        </span>
      )}
    </div>
  );
}

/**
 * Hover row actions: "Edit | Quick Edit | Trash | View".
 * actions: [{ label, href?, onClick?, danger?, external? }] (falsy entries are skipped).
 * Put `group` on the <tr>; links are always visible on touch screens (see globals.css).
 */
export function RowActions({ actions }) {
  const list = actions.filter(Boolean);
  if (!list.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center text-[12px] md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
      {list.map((a, i) => {
        const cls = `bg-transparent border-0 p-0 cursor-pointer ${a.strong ? "font-semibold " : ""}${a.danger ? "text-[#b32d2e] hover:text-[#d63638]" : "text-[#2271b1] hover:text-[#135e96]"}`;
        return (
          <span key={a.label} className="flex items-center">
            {i > 0 && <span className="text-[#a7aaad] mx-1" aria-hidden="true">|</span>}
            {a.href ? (
              a.external ? (
                <PreviewLink href={a.href} title={a.label} className={cls}>{a.label}</PreviewLink>
              ) : (
                <Link href={a.href} className={cls}>{a.label}</Link>
              )
            ) : (
              <button type="button" onClick={a.onClick} className={cls}>{a.label}</button>
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * wp-admin's "Show more details" button for a responsive list table (see .wp-list-table in
 * globals.css). Put it inside the row's primary cell; it is shown only below 782px and expands the
 * row to list its other columns as "Column: value".
 */
export function ToggleRow({ label = "Show more details" }) {
  return (
    <button
      type="button"
      className="toggle-row"
      aria-expanded="false"
      onClick={(e) => {
        const tr = e.currentTarget.closest("tr");
        if (!tr) return;
        const open = tr.classList.toggle("is-expanded");
        e.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
      }}
    >
      <span className="sr-only">{label}</span>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
    </button>
  );
}

/** Side/main meta box with a title bar. */
export function Postbox({ title, children, actions, className = "", bodyClassName = "p-3" }) {
  return (
    <div className={`${WP.card} ${className}`}>
      {title != null && (
        <div className="px-3 py-2 border-b border-[#c3c4c7] flex items-center justify-between gap-2">
          <h2 className="m-0 text-[14px] font-semibold text-[#1d2327]">{title}</h2>
          {actions}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

/** WordPress .form-table: label column 200px, field column, description under the field. */
export function FormTable({ children }) {
  return (
    <table className="form-table w-full border-collapse text-[13px]">
      <tbody>{children}</tbody>
    </table>
  );
}

export function FormRow({ label, htmlFor, description, children }) {
  return (
    <tr>
      <th scope="row" className="w-[200px] text-left align-top pt-[18px] pr-2.5 pb-4 font-semibold text-[#1d2327]">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
      </th>
      <td className="align-top py-[13px] px-2.5">
        {children}
        {description && <p className="text-[13px] text-[#646970] mt-1 mb-0">{description}</p>}
      </td>
    </tr>
  );
}
