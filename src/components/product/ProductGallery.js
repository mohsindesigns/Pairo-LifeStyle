"use client";

// Product photos (revamp, docs/revamp/design-system.md). Desktop: a mosaic of large 4:5 photos, the first one full
// width. Phone: a swipeable full-width carousel with a thin progress bar and thumbnails. Any photo opens a full-screen
// viewer with arrows, keyboard keys and click-to-zoom. The photo the "fly to cart" animation starts from carries
// data-product-photo (the first photo on desktop, the current slide on a phone).
import { useState, useRef, useEffect, useMemo, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { getOptimizedImage } from "@/lib/cloudinary";
import { X, ChevronLeft, ChevronRight, Plus, Minus } from "lucide-react";

const noopSubscribe = () => () => {};

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

export default function ProductGallery({ images = [], variantImage, productName = "", imageAlts = {} }) {
  // Callers often pass a fresh array each render; key the list by its URLs so effects only re-run on real changes.
  const imagesKey = (images || []).filter(Boolean).join("\n");
  const baseImages = useMemo(() => (imagesKey ? imagesKey.split("\n") : ["/placeholder.jpg"]), [imagesKey]);
  // A chosen colour's photo leads the gallery.
  const allImages = useMemo(
    () => (variantImage ? [variantImage, ...baseImages.filter((u) => u !== variantImage)] : baseImages),
    [variantImage, baseImages]
  );
  const isDesktop = useIsDesktop();
  // true once on the client (the viewer is a portal into document.body).
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  // ── Phone carousel ───────────────────────────────────────────────────────────────────────────────
  const trackRef = useRef(null);
  const thumbsRef = useRef(null);
  const [slide, setSlide] = useState(0);
  const onTrackScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (i !== slide) setSlide(Math.min(allImages.length - 1, Math.max(0, i)));
  };
  const goSlide = (i) => {
    const el = trackRef.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setSlide(i);
  };
  // A new colour: back to its photo.
  useEffect(() => {
    const el = trackRef.current;
    if (el) el.scrollTo({ left: 0 });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the carousel position when the photo set changes
    setSlide(0);
  }, [allImages]);
  useEffect(() => {
    const thumb = thumbsRef.current?.children?.[slide];
    thumb?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [slide]);

  // ── Full-screen viewer ───────────────────────────────────────────────────────────────────────────
  const [viewer, setViewer] = useState(null); // index or null
  const [zoom, setZoom] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const open = (i) => { setZoom(false); setViewer(i); };
  const close = () => setViewer(null);
  const count = allImages.length;
  const step = (dir) => {
    setZoom(false);
    setViewer((i) => (i === null ? i : (i + dir + count) % count));
  };
  const viewerOpen = viewer !== null;
  useEffect(() => {
    if (!viewerOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") setViewer(null);
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        setZoom(false);
        setViewer((i) => (i === null ? i : (i + dir + count) % count));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [viewerOpen, count]);
  const touchX = useRef(null);

  const alt = (url, i) => imageAlts[url] || (i === 0 ? productName : `${productName}, photo ${i + 1}`);
  const many = allImages.length > 1;
  // Desktop mosaic: the first photo full width, the rest in pairs; an odd one out at the end spans both columns.
  const spanLast = (allImages.length - 1) % 2 === 1;

  return (
    <>
      {/* Desktop mosaic */}
      <div className="hidden lg:grid grid-cols-2 gap-2">
        {allImages.map((url, i) => {
          const wide = i === 0 || (spanLast && i === allImages.length - 1);
          return (
            <button
              key={url + i}
              type="button"
              onClick={() => open(i)}
              className={`group relative block overflow-hidden bg-bone cursor-zoom-in ${wide ? "col-span-2 aspect-[4/5]" : "aspect-[4/5]"}`}
              aria-label={`Open photo ${i + 1} of ${allImages.length} full screen`}
            >
              <img
                {...(isDesktop && i === 0 ? { "data-product-photo": true, "data-photo-main": url === baseImages[0] ? "1" : "0" } : {})}
                src={getOptimizedImage(url, "gallery")}
                alt={alt(url, i)}
                loading={i < 3 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : undefined}
                decoding="async"
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover pl-img-zoom"
              />
            </button>
          );
        })}
      </div>

      {/* Phone carousel */}
      <div className="lg:hidden -mx-5 md:-mx-10">
        <div
          ref={trackRef}
          onScroll={onTrackScroll}
          className="flex overflow-x-auto snap-x snap-mandatory scrollbar-hide"
          style={{ scrollBehavior: "smooth" }}
        >
          {allImages.map((url, i) => (
            <button
              key={url + i}
              type="button"
              onClick={() => open(i)}
              className="relative shrink-0 w-full snap-center aspect-[4/5] bg-bone"
              aria-label={`Open photo ${i + 1} of ${allImages.length} full screen`}
            >
              <img
                {...(!isDesktop && i === slide ? { "data-product-photo": true, "data-photo-main": url === baseImages[0] ? "1" : "0" } : {})}
                src={getOptimizedImage(url, "gallery")}
                alt={alt(url, i)}
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : undefined}
                decoding="async"
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
        {many && (
          <div className="px-5 md:px-10">
            <div className="relative mt-3 h-px bg-line" aria-hidden="true">
              <div
                className="absolute inset-y-0 left-0 bg-ink transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ width: `${((slide + 1) / allImages.length) * 100}%` }}
              />
            </div>
            <div ref={thumbsRef} className="mt-3 flex gap-2 overflow-x-auto scrollbar-hide">
              {allImages.map((url, i) => (
                <button
                  key={url + i}
                  type="button"
                  onClick={() => goSlide(i)}
                  aria-label={`Show photo ${i + 1}`}
                  aria-current={i === slide ? "true" : undefined}
                  className={`relative shrink-0 w-14 aspect-[4/5] bg-bone overflow-hidden transition-opacity ${i === slide ? "opacity-100 outline outline-1 outline-ink outline-offset-2" : "opacity-55"}`}
                >
                  <img src={getOptimizedImage(url, "thumbnail")} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Full-screen viewer */}
      {mounted && viewer !== null && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${productName}: photo ${viewer + 1} of ${allImages.length}`}
          className="fixed inset-0 z-[99999] bg-paper flex flex-col"
          onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => {
            if (touchX.current === null || zoom) return;
            const d = touchX.current - e.changedTouches[0].clientX;
            if (Math.abs(d) > 50) step(d > 0 ? 1 : -1);
            touchX.current = null;
          }}
        >
          <div className="flex items-center justify-between h-16 px-5 md:px-8 border-b border-line shrink-0">
            <span className="pl-eyebrow">{viewer + 1} / {allImages.length}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoom((z) => !z)}
                className="hidden md:flex h-10 w-10 items-center justify-center text-ink hover:bg-bone transition-colors"
                aria-label={zoom ? "Zoom out" : "Zoom in"}
              >
                {zoom ? <Minus className="w-5 h-5" strokeWidth={1.5} /> : <Plus className="w-5 h-5" strokeWidth={1.5} />}
              </button>
              <button type="button" onClick={close} className="flex h-10 w-10 items-center justify-center text-ink hover:bg-bone transition-colors" aria-label="Close">
                <X className="w-5 h-5" strokeWidth={1.5} />
              </button>
            </div>
          </div>
          <div
            className={`relative flex-1 overflow-hidden ${zoom ? "cursor-zoom-out" : "cursor-zoom-in"}`}
            onClick={() => setZoom((z) => !z)}
            onMouseMove={(e) => {
              if (!zoom) return;
              const r = e.currentTarget.getBoundingClientRect();
              setZoomPos({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
            }}
          >
            <img
              key={allImages[viewer]}
              src={getOptimizedImage(allImages[viewer], "gallery")}
              alt={alt(allImages[viewer], viewer)}
              draggable={false}
              className="absolute inset-0 h-full w-full object-contain select-none transition-transform duration-300 ease-out"
              style={{ transform: zoom ? "scale(2.2)" : "scale(1)", transformOrigin: `${zoomPos.x}% ${zoomPos.y}%` }}
            />
            {many && (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); step(-1); }}
                  className="absolute left-3 md:left-6 top-1/2 -translate-y-1/2 flex h-12 w-12 items-center justify-center bg-paper/90 text-ink hover:bg-ink hover:text-paper transition-colors"
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="w-5 h-5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); step(1); }}
                  className="absolute right-3 md:right-6 top-1/2 -translate-y-1/2 flex h-12 w-12 items-center justify-center bg-paper/90 text-ink hover:bg-ink hover:text-paper transition-colors"
                  aria-label="Next photo"
                >
                  <ChevronRight className="w-5 h-5" strokeWidth={1.5} />
                </button>
              </>
            )}
          </div>
          {many && (
            <div className="flex justify-center gap-2 py-3 border-t border-line shrink-0 overflow-x-auto scrollbar-hide px-4">
              {allImages.map((url, i) => (
                <button
                  key={url + i}
                  type="button"
                  onClick={() => { setZoom(false); setViewer(i); }}
                  aria-label={`Show photo ${i + 1}`}
                  className={`relative shrink-0 w-12 aspect-[4/5] bg-bone overflow-hidden ${i === viewer ? "outline outline-1 outline-ink outline-offset-2" : "opacity-50 hover:opacity-100"}`}
                >
                  <img src={getOptimizedImage(url, "thumbnail")} alt="" className="absolute inset-0 h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
