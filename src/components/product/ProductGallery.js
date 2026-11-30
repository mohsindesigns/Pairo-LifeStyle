"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { getOptimizedImage } from "@/lib/cloudinary";
import { X, ChevronLeft, ChevronRight } from "lucide-react";

export default function ProductGallery({ images = [], variantImage, productName = "", imageAlts = {} }) {
  // Callers often pass a fresh array each render; key the list by its URLs so effects only re-run on real changes.
  const imagesKey = (images || []).filter(Boolean).join("\n");
  const allImages = useMemo(() => (imagesKey ? imagesKey.split("\n") : ["/placeholder.jpg"]), [imagesKey]);
  const [mainImage, setMainImage] = useState(allImages[0]);

  // Lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Zoom state
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const mainRef = useRef(null);

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const displayImage = mainImage;

  useEffect(() => {
    if (variantImage) {
      setMainImage(variantImage);
    } else {
      setMainImage(allImages[0]);
    }
  }, [variantImage, allImages]);

  const thumbsRef = useRef(null);
  const hasMany = allImages.length > 1;
  const stepMain = (dir) => {
    const idx = Math.max(0, allImages.indexOf(displayImage));
    setMainImage(allImages[(idx + dir + allImages.length) % allImages.length]);
    setIsZoomed(false);
  };
  const scrollThumbs = (dir) => {
    const el = thumbsRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  // --- Main image swipe (touch / pen). touch-action: pan-y keeps vertical page scroll native. ---
  const SWIPE_THRESHOLD = 40;
  const swipeStart = useRef(null);
  const swipedRef = useRef(false);
  const onSwipeDown = (e) => {
    if (e.pointerType === "mouse") return;
    swipeStart.current = { x: e.clientX, y: e.clientY };
  };
  const onSwipeUp = (e) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || e.pointerType === "mouse") return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (allImages.length > 1 && Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      setTimeout(() => { swipedRef.current = false; }, 350);
      stepMain(dx < 0 ? 1 : -1);
    }
  };
  const onSwipeCancel = () => { swipeStart.current = null; };
  const onMainClick = () => {
    if (swipedRef.current) return; // a swipe must not open the lightbox
    openLightbox();
  };

  const handleThumbClick = (img) => {
    setMainImage(img);
    setIsZoomed(false);
  };

  // --- Desktop zoom ---
  const handleMouseMove = useCallback((e) => {
    if (!mainRef.current) return;
    const rect = mainRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomPos({ x, y });
  }, []);

  const handleMouseEnter = () => setIsZoomed(true);
  const handleMouseLeave = () => setIsZoomed(false);

  // --- Lightbox ---
  const openLightbox = () => {
    const idx = allImages.indexOf(displayImage);
    setLightboxIndex(idx >= 0 ? idx : 0);
    setLightboxOpen(true);
  };

  const closeLightbox = () => setLightboxOpen(false);

  const prevImage = () => setLightboxIndex(i => (i - 1 + allImages.length) % allImages.length);
  const nextImage = () => setLightboxIndex(i => (i + 1) % allImages.length);

  // Keyboard navigation and scroll lock for lightbox
  useEffect(() => {
    if (!lightboxOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") prevImage();
      if (e.key === "ArrowRight") nextImage();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [lightboxOpen]);

  // Touch swipe for lightbox
  const touchStartX = useRef(null);
  const onTouchStart = (e) => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) diff > 0 ? nextImage() : prevImage();
    touchStartX.current = null;
  };

  return (
    <>
      <div className="flex flex-col gap-3 overflow-hidden w-full">
        {/* Main image — Desktop: hover zoom | Mobile: tap to open lightbox */}
        <div
          ref={mainRef}
          className="relative w-full aspect-square bg-[#F4F4F4] rounded-2xl overflow-hidden shadow-sm"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onMouseMove={handleMouseMove}
          onClick={onMainClick}
          onPointerDown={onSwipeDown}
          onPointerUp={onSwipeUp}
          onPointerCancel={onSwipeCancel}
          style={{ cursor: "zoom-in", touchAction: "pan-y" }}
        >
          <img
            key={displayImage}
            data-product-photo
            data-photo-main={displayImage === allImages[0] ? "1" : "0"}
            src={getOptimizedImage(displayImage, "gallery")}
            alt={imageAlts[displayImage] || productName}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            draggable={false}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              userSelect: 'none',
              transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
              transform: isZoomed ? "scale(2.2)" : "scale(1)",
              transition: 'transform 0.1s ease-out',
            }}
          />
          {/* Previous / next image */}
          {hasMany && (
            <>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); stepMain(-1); }}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-11 h-11 rounded-full bg-white/85 backdrop-blur-sm text-black shadow-md hover:bg-white active:scale-95 transition"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); stepMain(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-11 h-11 rounded-full bg-white/85 backdrop-blur-sm text-black shadow-md hover:bg-white active:scale-95 transition"
                aria-label="Next image"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute top-3 right-3 bg-black/55 text-white rounded-full px-2.5 py-1 text-[11px] font-medium pointer-events-none select-none">
                {Math.max(0, allImages.indexOf(displayImage)) + 1} / {allImages.length}
              </div>
              {/* Dot indicators */}
              <div className="absolute bottom-1 left-1/2 -translate-x-1/2 z-10 flex items-center" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                {allImages.map((img, i) => {
                  const active = Math.max(0, allImages.indexOf(displayImage)) === i;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleThumbClick(img)}
                      className="flex items-center justify-center w-6 h-8"
                      aria-label={`Go to image ${i + 1}`}
                      aria-current={active ? "true" : undefined}
                    >
                      <span className={`block rounded-full transition-all ${active ? "w-2.5 h-2.5 bg-black" : "w-2 h-2 bg-black/30"}`} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {/* Mobile tap hint */}
          <div className="md:hidden absolute bottom-3 right-3 bg-white/80 backdrop-blur-sm rounded-full px-2.5 py-1 text-[11px] font-medium text-black/60 shadow-sm pointer-events-none select-none">
            Tap to view
          </div>
        </div>

        {/* Thumbnails — row beneath the main image */}
        <div className="relative">
        {allImages.length > 4 && (
          <>
            <button type="button" onClick={() => scrollThumbs(-1)} className="absolute left-1 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-7 h-7 rounded-full bg-white/90 text-black shadow-md" aria-label="Scroll thumbnails left">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => scrollThumbs(1)} className="absolute right-1 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-7 h-7 rounded-full bg-white/90 text-black shadow-md" aria-label="Scroll thumbnails right">
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
        <div ref={thumbsRef} className="grid grid-flow-col auto-cols-[calc(25%-9px)] gap-3 overflow-x-auto scrollbar-hide max-w-full pb-1">
          {allImages.map((img, i) => {
            const isActive = displayImage === img;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleThumbClick(img)}
                className={`relative aspect-square w-full bg-[#F4F4F4] rounded-xl overflow-hidden cursor-pointer transition-all duration-200 outline-none border-2 ${
                  isActive
                    ? "border-primary shadow-md"
                    : "border-transparent opacity-70 hover:opacity-100 hover:border-primary/30"
                }`}
                aria-label={`View image ${i + 1}`}
              >
                <img
                  src={getOptimizedImage(img, "thumbnail")}
                  alt={imageAlts[img] || `${productName} thumbnail ${i + 1}`}
                  loading="lazy"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover'
                  }}
                />
              </button>
            );
          })}
        </div>
        </div>
      </div>

      {/* Lightbox Modal */}
      {mounted && lightboxOpen && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[99999] bg-black/95 flex items-center justify-center animate-fade-in"
          onClick={closeLightbox}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {/* Close */}
          <button
            type="button"
            onClick={closeLightbox}
            className="absolute top-4 right-4 z-10 bg-white/10 hover:bg-white/20 text-white rounded-full p-2.5 transition-colors"
            aria-label="Close"
          >
            <X className="w-6 h-6" />
          </button>

          {/* Counter */}
          <div className="absolute top-5 left-1/2 -translate-x-1/2 text-white/60 text-[13px] font-medium tracking-widest">
            {lightboxIndex + 1} / {allImages.length}
          </div>

          {/* Prev */}
          {allImages.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); prevImage(); }}
              className="absolute left-3 md:left-6 z-10 bg-white/10 hover:bg-white/25 text-white rounded-full p-3 transition-colors"
              aria-label="Previous image"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {/* Image */}
          <div
            className="relative w-full max-w-2xl mx-14 aspect-[3/4] md:aspect-auto md:h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              key={allImages[lightboxIndex]}
              src={getOptimizedImage(allImages[lightboxIndex], "gallery")}
              alt={imageAlts[allImages[lightboxIndex]] || productName}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'contain'
              }}
            />
          </div>

          {/* Next */}
          {allImages.length > 1 && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); nextImage(); }}
              className="absolute right-3 md:right-6 z-10 bg-white/10 hover:bg-white/25 text-white rounded-full p-3 transition-colors"
              aria-label="Next image"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          {/* Dot indicators */}
          {allImages.length > 1 && (
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex gap-1.5">
              {allImages.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setLightboxIndex(i); }}
                  className={`w-2 h-2 rounded-full transition-all ${i === lightboxIndex ? "bg-white scale-125" : "bg-white/40 hover:bg-white/60"}`}
                  aria-label={`Go to image ${i + 1}`}
                />
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
