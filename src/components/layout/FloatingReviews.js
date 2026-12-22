"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Star, X } from "lucide-react";
import { useSiteData } from "@/context/SiteContext";

// Same format as the product page reviews (e.g. "Oct 2, 2026"); shown as written, never "Today"/"ago" guesses.
function formatDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function FloatingReviews() {
  const siteData = useSiteData();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const closeRef = useRef(null);
  const [reviews, setReviews] = useState([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/reviews/verified")
      .then((r) => (r.ok ? r.json() : { reviews: [] }))
      .then((d) => { if (!cancelled) setReviews(Array.isArray(d?.reviews) ? d.reviews : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const cfg = siteData?.floatingReviews || {};
  const enabled = cfg.enabled !== false;
  const rawLabel = String(cfg.label || "").trim();
  const label = !rawLabel || rawLabel === "Google Reviews" ? "Reviews" : rawLabel;
  // Not on the checkout: the tab would sit over the form fields and the pay button on a phone.
  const visible = enabled && reviews.length > 0 && !pathname?.startsWith("/checkout");

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    const orig = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = orig;
    };
  }, [open]);

  if (!visible) return null;

  const rated = reviews.map((r) => Number(r?.rating) || 0).filter((n) => n > 0);
  const average = rated.length ? rated.reduce((x, y) => x + y, 0) / rated.length : 0;
  const UI = "font-[family-name:var(--font-ui)]";

  return (
    <>
      {/* A small pill bottom-left, desktop only: never a tab over the content or the phone layout. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open ${label}`}
        aria-haspopup="dialog"
        className={`${UI} fixed bottom-5 left-5 z-[60] hidden h-10 items-center gap-2 border border-line bg-paper px-4 text-[11px] font-medium uppercase tracking-[0.16em] text-ink shadow-[0_8px_24px_rgba(22,18,15,0.08)] transition-colors hover:border-ink md:inline-flex`}
      >
        <Star className="h-3.5 w-3.5 fill-brass text-brass" strokeWidth={1.5} aria-hidden="true" />
        {average > 0 && <span className="tabular-nums">{average.toFixed(1)}</span>}
        <span className="text-stone">{label} ({reviews.length})</span>
      </button>

      <div
        className={`fixed inset-0 z-[100] ${open ? "" : "pointer-events-none"}`}
        aria-hidden={!open}
      >
        <div
          onClick={() => setOpen(false)}
          className={`absolute inset-0 bg-ink/30 transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className={`absolute right-0 top-0 flex h-full w-full flex-col bg-paper text-ink transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:w-[440px] ${open ? "translate-x-0" : "translate-x-full"}`}
        >
          <div className="flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-line px-6">
            <div className="flex min-w-0 items-baseline gap-2">
              <p className="truncate font-[family-name:var(--font-display)] text-[28px] leading-none tracking-[-0.02em]">{label}</p>
              <span className={`${UI} text-[13px] text-stone`}>({reviews.length})</span>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close reviews"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center transition-colors hover:text-saddle"
            >
              <X className="h-5 w-5" strokeWidth={1.5} />
            </button>
          </div>

          {average > 0 && (
            <div className={`${UI} flex items-center gap-3 border-b border-line px-6 py-4 text-[13px] text-ink-soft`}>
              <span className="font-[family-name:var(--font-display)] text-[32px] leading-none text-ink">{average.toFixed(1)}</span>
              <span>out of 5, from {reviews.length} verified {reviews.length === 1 ? "review" : "reviews"}</span>
            </div>
          )}

          <ul className="m-0 flex-1 list-none divide-y divide-line overflow-y-auto overscroll-contain px-6">
            {reviews.map((review, i) => {
              const name = String(review?.name || "").trim() || "Customer";
              const rating = Number(review?.rating) || 0;
              const date = formatDate(review?.date || review?.createdAt);
              const image = review?.image || review?.avatar;
              return (
                <li key={i} className="flex flex-col gap-3 py-6">
                  <div className="flex gap-0.5" role="img" aria-label={`${rating} out of 5 stars`}>
                    {[...Array(5)].map((_, s) => (
                      <Star key={s} className={`h-3.5 w-3.5 ${s < rating ? "fill-ink text-ink" : "text-sand"}`} strokeWidth={1.5} aria-hidden="true" />
                    ))}
                  </div>
                  {review?.text && (
                    <p className="whitespace-pre-line break-words font-[family-name:var(--font-display)] text-[19px] leading-snug text-ink">
                      {review.text}
                    </p>
                  )}
                  <div className={`${UI} flex min-w-0 items-center gap-3`}>
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-bone text-[13px] font-medium text-ink">
                      {image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={image} alt="" className="h-full w-full object-cover" />
                      ) : (
                        name[0].toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 text-[12px] leading-snug">
                      <p className="truncate font-medium text-ink">{name}</p>
                      <p className="truncate text-stone">
                        {date}
                        {date && review?.product ? " · " : ""}
                        {review?.product && <>on {review.product}</>}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </>
  );
}
