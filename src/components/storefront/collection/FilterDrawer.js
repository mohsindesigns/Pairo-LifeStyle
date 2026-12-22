"use client";

// The collection pages' filter panel (docs/revamp/design-system.md): a drawer from the right on desktop, a bottom
// sheet on phones. Closes on the backdrop, the close button and Escape; the page behind does not scroll while open.
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronDown } from "lucide-react";

const EASE = [0.22, 1, 0.36, 1];

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return desktop;
}

export default function FilterDrawer({ open, onClose, activeCount = 0, resultCount = 0, onClear, children }) {
  const desktop = useIsDesktop();

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const hidden = desktop ? { x: "100%" } : { y: "100%" };
  const shown = desktop ? { x: 0 } : { y: 0 };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={onClose}
            className="fixed inset-0 z-[100] bg-ink/40"
            aria-hidden="true"
          />
          <motion.aside
            key="panel"
            role="dialog"
            aria-modal="true"
            aria-label="Filters"
            initial={hidden}
            animate={shown}
            exit={hidden}
            transition={{ duration: 0.5, ease: EASE }}
            className="fixed z-[110] flex flex-col bg-paper text-ink inset-x-0 bottom-0 max-h-[88vh] md:inset-x-auto md:right-0 md:top-0 md:bottom-0 md:max-h-none md:w-[440px]"
          >
            <div className="md:hidden mx-auto mt-2.5 h-1 w-10 bg-line" aria-hidden="true" />
            <div className="flex items-center justify-between px-6 md:px-8 h-16 md:h-20 border-b border-line">
              <p className="font-[family-name:var(--font-display)] text-[26px] leading-none">
                Filter{activeCount > 0 && <span className="ml-2 align-middle font-[family-name:var(--font-ui)] text-[12px] text-stone">({activeCount})</span>}
              </p>
              <button type="button" onClick={onClose} aria-label="Close filters" className="-mr-2 flex h-11 w-11 items-center justify-center hover:bg-bone transition-colors">
                <X className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-6 md:px-8">{children}</div>
            <div className="flex gap-3 border-t border-line px-6 md:px-8 py-4 md:py-5">
              <button type="button" onClick={onClear} disabled={activeCount === 0} className="pl-btn pl-btn-secondary flex-1 px-4">
                Clear all
              </button>
              <button type="button" onClick={onClose} className="pl-btn pl-btn-primary flex-[1.4] px-4">
                Show {resultCount} {resultCount === 1 ? "product" : "products"}
              </button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/** One collapsible group in the drawer: hairline above, uppercase title, open by default. */
export function FilterGroup({ title, note, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-line last:border-b-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between py-5 text-left">
        <span className="font-[family-name:var(--font-ui)] text-[11px] font-medium uppercase tracking-[0.18em] text-ink">
          {title}
          {note && <span className="ml-2 normal-case tracking-normal text-stone">{note}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 text-stone transition-transform duration-300 ${open ? "rotate-180" : ""}`} strokeWidth={1.5} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
            <div className="pb-6">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
