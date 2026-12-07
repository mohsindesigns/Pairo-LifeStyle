"use client";

// Shared WordPress/WooCommerce-style building blocks for admin pages.
// Palette and spacing mirror the approved admin mockup (dark sidebar, #2271b1 accent,
// white cards with #c3c4c7 borders, 13px base text).

import React from "react";

export const WP = {
  // Buttons
  btn: "inline-flex items-center justify-center gap-1.5 min-h-[30px] px-2.5 rounded-[3px] border border-[#2271b1] bg-[#f6f7f7] text-[#2271b1] text-[13px] leading-none cursor-pointer hover:bg-[#f0f0f1] hover:border-[#0a4b78] hover:text-[#0a4b78] disabled:opacity-50 disabled:cursor-not-allowed",
  btnPrimary: "inline-flex items-center justify-center gap-1.5 min-h-[30px] px-3 rounded-[3px] border border-[#2271b1] bg-[#2271b1] text-white text-[13px] leading-none cursor-pointer hover:bg-[#135e96] hover:border-[#135e96] disabled:opacity-50 disabled:cursor-not-allowed",
  btnSecondary: "inline-flex items-center justify-center gap-1.5 min-h-[30px] px-2.5 rounded-[3px] border border-[#2271b1] bg-[#f6f7f7] text-[#2271b1] text-[13px] leading-none cursor-pointer hover:bg-[#f0f0f1] hover:border-[#0a4b78] hover:text-[#0a4b78] disabled:opacity-50 disabled:cursor-not-allowed",
  // Form controls
  input: "w-full min-h-[30px] px-2 rounded-[4px] border border-[#8c8f94] bg-white text-[13px] text-[#2c3338] focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none",
  select: "min-h-[30px] px-2 rounded-[4px] border border-[#8c8f94] bg-white text-[13px] text-[#2c3338] focus:border-[#2271b1] focus:ring-1 focus:ring-[#2271b1] focus:outline-none",
  label: "block text-[13px] font-semibold text-[#1d2327] mb-1",
  hint: "text-[12px] text-[#50575e] mt-1",
  // Containers
  card: "bg-white border border-[#c3c4c7] shadow-[0_1px_1px_rgba(0,0,0,.04)]",
  cardHead: "px-3 py-2 border-b border-[#c3c4c7] text-[14px] font-semibold text-[#1d2327] flex items-center justify-between gap-2",
  cardBody: "p-3",
  // Tables
  tableWrap: "overflow-x-auto",
  table: "w-full border-collapse text-left text-[13px]",
  th: "px-2.5 py-2 border-b border-[#c3c4c7] font-normal text-[#2c3338] whitespace-nowrap",
  td: "px-2.5 py-2.5 align-top border-b border-[#f0f0f1]",
  rowHover: "even:bg-[#f6f7f7] hover:bg-[#f0f6fc]",
  muted: "text-[#50575e]",
};

const CHIP = {
  default: "bg-[#e5e5e5] text-[#2c3338]",
  success: "bg-[#c6e1c6] text-[#264d17]",
  warning: "bg-[#f8dda7] text-[#573b00]",
  info: "bg-[#c8d7e1] text-[#2e4453]",
  danger: "bg-[#eba3a3] text-[#761919]",
};

/** Small status pill, e.g. <StatusChip tone="success">Completed</StatusChip> */
export function StatusChip({ tone = "default", children }) {
  return (
    <span className={`inline-block px-2 py-[1px] rounded-[3px] text-[12px] leading-[1.6] whitespace-nowrap ${CHIP[tone] || CHIP.default}`}>
      {children}
    </span>
  );
}

/**
 * WordPress-style "All (12) | Published (10) | Drafts (2)" status views.
 * items: [{ key, label, count }]; active: key; onSelect(key)
 */
export function ViewsBar({ items, active, onSelect }) {
  return (
    <ul className="flex flex-wrap gap-y-1 m-0 mb-2.5 p-0 list-none text-[13px]">
      {items.map((it, i) => (
        <li key={it.key} className="flex items-center">
          {i > 0 && <span className="text-[#a7aaad] mx-2" aria-hidden="true">|</span>}
          <button
            type="button"
            onClick={() => onSelect(it.key)}
            className={`bg-transparent border-0 p-0 cursor-pointer hover:text-[#135e96] ${active === it.key ? "text-[#1d2327] font-semibold" : "text-[#2271b1]"}`}
          >
            {it.label} <span className="text-[#50575e] font-normal">({it.count})</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Product / order thumbnail placeholder box. */
export function Thumb({ src, alt = "", size = 40 }) {
  return (
    <div
      className="border border-[#dcdcde] bg-[#f0f6fc] flex items-center justify-center overflow-hidden shrink-0"
      style={{ width: size, height: size }}
    >
      {src ? <img src={src} alt={alt} className="w-full h-full object-cover" loading="lazy" decoding="async" /> : null}
    </div>
  );
}
