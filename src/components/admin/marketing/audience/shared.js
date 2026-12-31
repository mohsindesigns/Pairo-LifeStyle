"use client";

// Small building blocks shared by the audience screens.
import "./audience.css";
import { useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { X } from "lucide-react";
import { can } from "@/lib/rbac";
import { CategoryBadge } from "@/components/admin/marketing/ui";
import { sourceLabel } from "@/lib/marketing/sources";
import ComboInput from "@/components/ui/ComboInput";
import { formatPrice, normalizeCurrency } from "@/lib/money";

/** { canView, canCreate, canEdit, canDelete, canPublish, ready } for the signed-in staff member. */
export function usePerms() {
  const { data: session, status } = useSession();
  return useMemo(() => {
    const u = session?.user;
    return {
      ready: status !== "loading",
      canView: can(u, "marketing.view"),
      canCreate: can(u, "marketing.create"),
      canEdit: can(u, "marketing.edit"),
      canDelete: can(u, "marketing.delete"),
      canPublish: can(u, "marketing.publish"),
    };
  }, [session, status]);
}

const AVATAR_COLORS = ["#646970", "#50575e", "#787c82"]; // wp-admin greys (default avatar look)

export function displayName(c) {
  const n = [c?.firstName, c?.lastName].filter(Boolean).join(" ").trim();
  return n || "";
}

export function initials(c) {
  const n = displayName(c);
  if (n) {
    const parts = n.split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  return String(c?.email || "?").slice(0, 2).toUpperCase();
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({ contact, size = "md" }) {
  const color = AVATAR_COLORS[hash(String(contact?.email || "")) % AVATAR_COLORS.length];
  return (
    <span className={`mka-avatar${size === "lg" ? " mka-avatar--lg" : ""}`} style={{ background: color }} aria-hidden="true">
      {initials(contact)}
    </span>
  );
}

/** Category badges, at most `max` then "+N". */
export function CategoryBadges({ types = [], max = 2 }) {
  if (!types.length) return null;
  const shown = types.slice(0, max);
  const rest = types.length - shown.length;
  return (
    <span className="mka-badges">
      {shown.map((t) => (
        <CategoryBadge key={t} type={t} />
      ))}
      {rest > 0 && (
        <span className="mka-more" title={types.slice(max).map(sourceLabel).join(", ")}>
          +{rest}
        </span>
      )}
    </span>
  );
}

export const normalizeTag = (t) => String(t ?? "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 50);

/**
 * Chips input for tags. Enter, comma or Tab adds; Backspace on an empty field removes the last one.
 * suggestions: known tags (shown in a suggestion popup).
 */
export function TagInput({ value = [], onChange, suggestions = [], placeholder = "Add a tag…", id, disabled, ariaLabel = "Tags" }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  const add = (raw) => {
    const parts = String(raw).split(/[,;]/).map(normalizeTag).filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    onChange?.(next.slice(0, 50));
    setText("");
  };
  return (
    <div className="mka-taginput" onClick={() => inputRef.current?.focus()}>
      {value.map((t) => (
        <span key={t} className="mka-tag">
          {t}
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove tag ${t}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange?.(value.filter((x) => x !== t));
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
      <ComboInput
        ref={inputRef}
        id={id}
        className="mka-taginput-field"
        suggestions={suggestions.filter((s) => !value.includes(s)).slice(0, 100)}
        value={text}
        disabled={disabled}
        placeholder={value.length ? "" : placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          const v = e.target.value;
          if (/[,;]/.test(v)) add(v);
          else setText(v);
        }}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || (e.key === "Tab" && text.trim())) && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange?.(value.slice(0, -1));
          }
        }}
        onBlur={() => text.trim() && add(text)}
      />
    </div>
  );
}

/** POST to an endpoint that answers with a file and save it (used for "export selection"). */
export async function downloadPost(path, body, fallbackName = "export.csv") {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || `Export failed (${res.status}).`);
  }
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") || "";
  const name = /filename="([^"]+)"/.exec(cd)?.[1] || fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const STATUS_DOT = {
  subscribed: "#00a32a",
  not_subscribed: "#72aee6",
  unsubscribed: "#a7aaad",
  bounced: "#d63638",
  complained: "#8a2424",
};

export function money(n, currency = "USD") {
  const v = Number(n) || 0;
  // Store currency other than USD: "Rs 39,200" (USD reads as before).
  if (normalizeCurrency(currency) !== "USD") return formatPrice(v, currency);
  return v.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: v % 1 ? 2 : 0 });
}
