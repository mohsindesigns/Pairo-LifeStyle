"use client";

// Building blocks of the store preview: reveals (fade, masked lines, image wipe), count-up, images that fade in
// when loaded, section heading, horizontal rail with arrows, stars.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Star } from "lucide-react";

export const EASE = [0.22, 1, 0.36, 1];
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1];

/** Fades and lifts its content into place the first time it scrolls into view. */
export function Reveal({ children, delay = 0, y = 28, className = "", as = "div" }) {
  const reduce = useReducedMotion();
  const M = motion[as];
  return (
    <M
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    >
      {children}
    </M>
  );
}

/**
 * Headline whose lines slide up out of a mask. `text` uses "\n" for line breaks. Plays when scrolled into view,
 * or straight away with `immediate` (hero).
 */
/** "*word*" in a heading line becomes an accent word. */
const renderLine = (l) => l.split(/\*([^*]+)\*/).map((part, k) => (k % 2 ? <em key={k} className="st-em">{part}</em> : part));

export function Lines({ text, as = "h2", className = "", delay = 0, immediate = false }) {
  const reduce = useReducedMotion();
  const Tag = as;
  const lines = String(text).split("\n");
  // Watch the whole heading: each line starts clipped out of view, so it can't be watched itself.
  const ref = useRef(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -8% 0px" });
  const shown = immediate || seen || reduce;
  return (
    <Tag ref={ref} className={className} aria-label={lines.join(" ").replace(/\*/g, "")}>
      {lines.map((l, i) => (
        <span key={i} className="block overflow-hidden pb-[0.16em] -mb-[0.16em]" aria-hidden="true">
          {immediate ? (
            // Above the fold: a CSS animation, so the headline rises as soon as the page paints, without
            // waiting for the scripts to load.
            <span className="st-line-up block" style={{ animationDelay: `${delay + i * 0.09}s` }}>{renderLine(l)}</span>
          ) : (
            <motion.span
              className="block"
              initial={reduce ? false : { y: "105%" }}
              animate={shown ? { y: "0%" } : { y: "105%" }}
              transition={{ duration: 1.1, ease: EASE_OUT_EXPO, delay: delay + i * 0.09 }}
            >
              {renderLine(l)}
            </motion.span>
          )}
        </span>
      ))}
    </Tag>
  );
}

/** Image block that opens with a vertical wipe while the photo settles from a slight zoom. */
export function Wipe({ children, className = "", delay = 0 }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={`relative overflow-hidden ${className}`}
      initial={reduce ? false : { clipPath: "inset(18% 0% 0% 0% round 20px)", opacity: 0.4 }}
      whileInView={{ clipPath: "inset(0% 0% 0% 0% round 20px)", opacity: 1 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }}
      transition={{ duration: 1.3, ease: EASE_OUT_EXPO, delay }}
    >
      <motion.div
        className="absolute inset-0"
        initial={reduce ? false : { scale: 1.12 }}
        whileInView={{ scale: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.8, ease: EASE_OUT_EXPO, delay }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

/** <img> that fades in once loaded (also when it was already cached before hydration). */
export function Img({ className = "", ...props }) {
  const mark = useCallback((el) => {
    if (el && el.complete && el.naturalWidth) el.dataset.loaded = "1";
  }, []);
  return (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img
      ref={mark}
      loading="lazy"
      decoding="async"
      {...props}
      onLoad={(e) => { e.currentTarget.dataset.loaded = "1"; props.onLoad?.(e); }}
      className={`st-img ${className}`}
    />
  );
}

/** Number that counts up the first time it scrolls into view. */
export function CountUp({ value, decimals = 0, suffix = "" }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    const fmt = (v) => `${v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
    if (reduce) {
      el.textContent = fmt(value);
      return;
    }
    const c = animate(0, value, { duration: 1.8, ease: EASE_OUT_EXPO, onUpdate: (v) => { el.textContent = fmt(v); } });
    return () => c.stop();
  }, [inView, value, decimals, suffix, reduce]);
  return <span ref={ref} className="tabular-nums">{(0).toFixed(decimals)}{suffix}</span>;
}

export function SectionHead({ title, kicker, action, children }) {
  return (
    <div className="st-wrap mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
      <div>
        {kicker && <Reveal y={12}><p className="st-eyebrow mb-3 text-[13px] font-medium text-[var(--st-mute)]">{kicker}</p></Reveal>}
        <Reveal y={14}><h2 className="st-display text-[28px] leading-[1.05] md:text-[40px]">{title}</h2></Reveal>
      </div>
      <div className="flex items-center gap-4">
        {children}
        {action}
      </div>
    </div>
  );
}

/** Horizontal scroller state; spread `ref` onto the scroller and pass the rest to <RailArrows>. */
export function useRail() {
  const ref = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [update]);
  const by = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: "smooth" });
  return { ref, edges, prev: () => by(-1), next: () => by(1), update };
}

export function RailArrows({ rail, label }) {
  return (
    <div className="hidden gap-2 md:flex">
      <button type="button" className="st-icon-btn st-arrow" onClick={rail.prev} disabled={rail.edges.start} aria-label={`Previous ${label}`}>
        <ArrowLeft className="h-[18px] w-[18px]" />
      </button>
      <button type="button" className="st-icon-btn st-arrow" onClick={rail.next} disabled={rail.edges.end} aria-label={`Next ${label}`}>
        <ArrowRight className="h-[18px] w-[18px]" />
      </button>
    </div>
  );
}

export function ViewAll({ href, children = "View all" }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-1.5 text-[14px] font-medium">
      <span className="st-link">{children}</span>
      <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
    </Link>
  );
}

export function Stars({ value = 5, size = 14, className = "" }) {
  return (
    <span className={`inline-flex gap-[2px] ${className}`} aria-label={`${value} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} style={{ width: size, height: size }} className={i < Math.round(value) ? "" : "opacity-25"} strokeWidth={0} fill="currentColor" />
      ))}
    </span>
  );
}
