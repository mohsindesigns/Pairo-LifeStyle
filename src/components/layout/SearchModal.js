"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { X, Search, ArrowRight } from "lucide-react";
import siteData from "@/lib/data.json";
import { useSiteData } from "@/context/SiteContext";
import { getProductUrl, getCategoryUrl } from "@/lib/routes";
import { trackSearch } from "@/lib/analytics";
import { recordSearchResult } from "@/lib/siteAnalytics";
import { getOptimizedImage } from "@/lib/cloudinary";
import Price from "@/components/storefront/Price";

const DEBOUNCE_MS = 250;
const MIN_QUERY = 2;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function SearchModal({ isOpen, onClose }) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  // Last settled response: { q, products, categories, error }
  const [result, setResult] = useState({ q: "", products: [], categories: [], error: false });
  const [fetchedTop, setFetchedTop] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const lastSearchTracked = useRef("");
  const resultCount = useRef({ q: "", count: 0 });
  const pendingRecord = useRef("");

  const { search } = siteData;
  const siteContextData = useSiteData();
  const contextCategories = siteContextData?._dbCategories;

  const trimmed = searchQuery.trim();
  const hasQuery = trimmed.length >= MIN_QUERY;
  const loading = hasQuery && result.q !== trimmed;

  // Popular categories (empty state / no-results). Prefer data the page already has; otherwise ask the API once.
  const topCategories = useMemo(() => {
    const fromCtx = (contextCategories || [])
      .filter((c) => c && c.name && c.slug && c.type !== "blog" && c.status !== "Draft" && !c.isDeleted)
      .sort((a, b) => (b.productCount || 0) - (a.productCount || 0))
      .slice(0, 8);
    return fromCtx.length ? fromCtx : fetchedTop;
  }, [contextCategories, fetchedTop]);

  const needsTopFetch = isOpen && !(contextCategories || []).length && fetchedTop.length === 0;
  useEffect(() => {
    if (!needsTopFetch) return;
    const ctrl = new AbortController();
    fetch("/api/search", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.topCategories?.length) setFetchedTop(d.topCategories); })
      .catch(() => {});
    return () => ctrl.abort();
  }, [needsTopFetch]);

  // Debounced, abortable search against the lightweight endpoint.
  useEffect(() => {
    if (!isOpen || trimmed.length < MIN_QUERY) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const products = data.products || [];
        const categories = data.categories || [];
        resultCount.current = { q: trimmed.toLowerCase(), count: products.length + categories.length };
        if (pendingRecord.current === trimmed.toLowerCase()) {
          pendingRecord.current = "";
          recordSearchResult(trimmed, resultCount.current.count);
        }
        setResult({ q: trimmed, products, categories, error: false });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setResult({ q: trimmed, products: [], categories: [], error: true });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed, isOpen]);

  // GA4 search + Pinterest search — fire once per settled query, not per keystroke.
  useEffect(() => {
    if (trimmed.length < MIN_QUERY) return;
    const t = setTimeout(() => {
      const key = trimmed.toLowerCase();
      if (lastSearchTracked.current === key) return;
      lastSearchTracked.current = key;
      trackSearch(trimmed);
      if (resultCount.current.q === key) recordSearchResult(trimmed, resultCount.current.count);
      else pendingRecord.current = key;
    }, 900);
    return () => clearTimeout(t);
  }, [trimmed]);

  // Prevent background scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "unset";
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  // Focus the input on open; return focus to the opener on close.
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    const t = setTimeout(() => inputRef.current?.focus(), 100);
    return () => {
      clearTimeout(t);
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus();
    };
  }, [isOpen]);

  const visibleResult = hasQuery && result.q === trimmed ? result : null;
  const items = useMemo(() => {
    if (!visibleResult) return [];
    return [
      ...visibleResult.categories.map((c) => ({ kind: "category", href: getCategoryUrl(c), key: `c-${c.slug}` })),
      ...visibleResult.products.map((p) => ({ kind: "product", href: getProductUrl(p), key: `p-${p._id}` })),
    ];
  }, [visibleResult]);

  useEffect(() => {
    if (activeIndex < 0 || !items[activeIndex]) return;
    document.getElementById(`search-item-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, items]);

  const go = (href) => {
    onClose();
    router.push(href);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % items.length);
      return;
    }
    if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
      return;
    }
    if (e.key === "Enter" && e.target === inputRef.current && items.length) {
      e.preventDefault();
      go(items[activeIndex >= 0 ? activeIndex : 0].href);
      return;
    }
    if (e.key === "Tab" && dialogRef.current) {
      const nodes = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const categoryChips = (list) => (
    <ul className="flex flex-wrap gap-x-6 gap-y-3">
      {list.map((c) => (
        <li key={c.slug}>
          <Link href={getCategoryUrl(c)} onClick={onClose} className="font-[family-name:var(--font-display)] text-[22px] leading-none text-ink hover:text-saddle underline decoration-transparent hover:decoration-sand underline-offset-4 transition-colors">
            {c.name}
          </Link>
        </li>
      ))}
    </ul>
  );

  const shopAll = (
    <Link href="/shop" onClick={onClose} className="pl-link inline-flex items-center gap-2">
      Shop all <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
    </Link>
  );

  const categoryCount = visibleResult ? visibleResult.categories.length : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          onClick={onClose}
          onKeyDown={handleKeyDown}
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          className="fixed inset-0 z-[100] flex h-[100dvh] flex-col bg-paper"
        >
          {/* Search line */}
          <div onClick={(e) => e.stopPropagation()} className="shrink-0 border-b border-line">
            <div className="pl-container flex items-center gap-4 py-5 md:py-8">
              <Search className="h-5 w-5 md:h-6 md:w-6 shrink-0 text-stone" strokeWidth={1.5} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={items.length > 0}
                aria-controls="search-results"
                aria-activedescendant={activeIndex >= 0 ? `search-item-${activeIndex}` : undefined}
                aria-label="Search products"
                autoComplete="off"
                maxLength={60}
                placeholder={search.placeholder || "Search Pairo"}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveIndex(-1);
                }}
                className="min-w-0 flex-1 bg-transparent font-[family-name:var(--font-display)] text-[30px] md:text-[48px] leading-tight text-ink outline-none placeholder:text-stone/60"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label={search.close || "Close"}
                className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink hover:text-saddle transition-colors"
              >
                <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Results */}
          <div className="flex-1 overflow-y-auto scrollbar-hide" role="region" aria-live="polite">
            <div className="pl-container py-8 md:py-12" onClick={(e) => e.stopPropagation()}>
              {!hasQuery ? (
                <div className="space-y-6">
                  {topCategories.length > 0 && (
                    <>
                      <p className="pl-eyebrow">Popular searches</p>
                      {categoryChips(topCategories)}
                    </>
                  )}
                  {shopAll}
                </div>
              ) : loading ? (
                <div role="status" aria-label="Searching" className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="animate-pulse" aria-hidden="true">
                      <div className="aspect-[4/5] bg-bone" />
                      <div className="mt-3 h-3 w-3/4 bg-bone" />
                      <div className="mt-2 h-3 w-1/3 bg-bone" />
                    </div>
                  ))}
                </div>
              ) : visibleResult && items.length > 0 ? (
                <div id="search-results" role="listbox" className="space-y-10">
                  {categoryCount > 0 && (
                    <div>
                      <p className="pl-eyebrow mb-4">Categories</p>
                      <div className="flex flex-wrap gap-2">
                        {visibleResult.categories.map((c, i) => (
                          <Link
                            key={c.slug}
                            id={`search-item-${i}`}
                            role="option"
                            aria-selected={activeIndex === i}
                            href={getCategoryUrl(c)}
                            onClick={onClose}
                            className={`inline-flex h-10 items-center border px-4 font-[family-name:var(--font-ui)] text-[13px] transition-colors ${
                              activeIndex === i ? "border-ink bg-ink text-paper" : "border-line text-ink hover:border-ink"
                            }`}
                          >
                            {c.name}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                  {visibleResult.products.length > 0 && (
                    <div>
                      <p className="pl-eyebrow mb-4">
                        {search.matchingProducts || "Products"} ({visibleResult.products.length})
                      </p>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
                        {visibleResult.products.map((product, pi) => {
                          const idx = categoryCount + pi;
                          const img = product.image ? getOptimizedImage(product.image, "thumbnail") : "/placeholder.jpg";
                          return (
                            <Link
                              key={product._id}
                              id={`search-item-${idx}`}
                              role="option"
                              aria-selected={activeIndex === idx}
                              href={getProductUrl(product)}
                              onClick={onClose}
                              className={`group block outline-offset-4 ${activeIndex === idx ? "outline outline-1 outline-ink" : ""}`}
                            >
                              <div className="relative aspect-[4/5] overflow-hidden bg-bone">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={img} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover pl-img-zoom" />
                              </div>
                              {product.categoryName ? (
                                <p className="mt-3 font-[family-name:var(--font-ui)] text-[11px] uppercase tracking-[0.14em] text-stone truncate">{product.categoryName}</p>
                              ) : null}
                              <p className={`${product.categoryName ? "mt-1" : "mt-3"} font-[family-name:var(--font-ui)] text-[14px] leading-snug text-ink line-clamp-2`}>{product.name}</p>
                              <Price item={product} className="mt-1.5" />
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="max-w-2xl space-y-6">
                  <p className="pl-display-s text-ink">
                    {visibleResult?.error || result.error
                      ? "Search is unavailable right now. Please try again."
                      : <>No matches for &ldquo;{trimmed}&rdquo;</>}
                  </p>
                  <p className="pl-body text-stone">Check the spelling, try a shorter word, or browse below.</p>
                  {topCategories.length > 0 && (
                    <>
                      <p className="pl-eyebrow">{search.popularCategories || "Popular categories"}</p>
                      {categoryChips(topCategories)}
                    </>
                  )}
                  {shopAll}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
