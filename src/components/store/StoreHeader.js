"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Search, User, ShoppingBag, Menu, X, ChevronDown, ArrowRight } from "lucide-react";
import { useSession } from "next-auth/react";
import { useCart } from "@/context/CartContext";
import SearchModal from "@/components/layout/SearchModal";
import wordmark from "@/assets/pairo-wordmark.png";
import { EASE } from "./parts";

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/** Announcement bar: messages rotate with a vertical slide. */
function Announcement({ messages }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (messages.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % messages.length), 4500);
    return () => clearInterval(t);
  }, [messages.length]);
  if (!messages.length) return null;
  const m = messages[i];
  return (
    <div className="relative h-9 overflow-hidden bg-[var(--st-ink)] text-white">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={i}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="absolute inset-0 flex items-center justify-center gap-2 text-[12.5px]"
        >
          {m.href ? <Link href={m.href} className="st-link">{m.text}</Link> : <span>{m.text}</span>}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default function StoreHeader({ menu, messages, overHero = false, framed = false }) {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // desktop mega menu key
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const mounted = useMounted();
  const { cartCount, setIsCartOpen } = useCart();
  const { status } = useSession();

  useEffect(() => {
    // Clear over the hero at the top; hides while scrolling down, comes back on the way up.
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      if (Math.abs(y - last) > 6) {
        setHidden(y > last && y > 400);
        last = y;
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.documentElement.style.overflow = mobileOpen ? "hidden" : "";
    return () => { document.documentElement.style.overflow = ""; };
  }, [mobileOpen]);

  const active = menu.find((m) => m.key === openMenu);
  const clear = overHero && !scrolled && !openMenu;

  return (
    <>
      <Announcement messages={messages} />
      <header
        className={`st-header sticky top-0 z-50 border-b ${clear ? "st-header--clear" : framed ? "border-transparent bg-[color-mix(in_srgb,var(--st-page)_86%,transparent)] backdrop-blur-xl backdrop-saturate-150" : "border-[var(--st-line)] bg-white/85 backdrop-blur-xl backdrop-saturate-150"} ${hidden && !openMenu && !mobileOpen ? "st-header--hidden" : ""}`}
        onMouseLeave={() => setOpenMenu(null)}
      >
        <div className="st-wrap grid h-16 grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center gap-1">
            <button type="button" className="st-icon-btn -ml-2.5 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <Link href="/" aria-label="Pairo home" className="hidden lg:block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={wordmark.src} alt="Pairo" fetchPriority="high" className="st-logo h-[22px] w-auto" />
            </Link>
          </div>

          <Link href="/" aria-label="Pairo home" className="lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark.src} alt="Pairo" fetchPriority="high" className="st-logo h-5 w-auto" />
          </Link>

          <nav className="hidden lg:block" aria-label="Main">
            <ul className="flex items-center">
              {menu.map((m) => (
                <li key={m.key} onMouseEnter={() => setOpenMenu(m.groups ? m.key : null)}>
                  <Link
                    href={m.href}
                    className={`relative flex h-16 items-center px-4 text-[14px] font-medium tracking-[-0.01em] ${m.accent ? "text-[var(--st-sale)]" : ""}`}
                    aria-expanded={m.groups ? openMenu === m.key : undefined}
                  >
                    {m.label}
                    {openMenu === m.key && (
                      <motion.span layoutId="st-nav-underline" className="absolute inset-x-4 bottom-[14px] h-[2px] rounded-full bg-current" transition={{ duration: 0.35, ease: EASE }} />
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex items-center justify-end gap-0.5">
            <button type="button" className="st-icon-btn" onClick={() => setSearchOpen(true)} aria-label="Search">
              <Search className="h-5 w-5" />
            </button>
            <Link href={mounted && status === "authenticated" ? "/profile" : "/login"} className="st-icon-btn hidden sm:inline-grid" aria-label="Account">
              <User className="h-5 w-5" />
            </Link>
            <button type="button" data-cart-icon className="st-icon-btn relative -mr-2.5" onClick={() => setIsCartOpen(true)} aria-label={`Bag, ${mounted ? cartCount : 0} items`}>
              <ShoppingBag className="h-5 w-5" />
              {mounted && cartCount > 0 && (
                <span className={`absolute right-1.5 top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold transition-colors duration-500 ${clear ? "bg-white text-[var(--st-ink)]" : "bg-[var(--st-ink)] text-white"}`}>{cartCount}</span>
              )}
            </button>
          </div>
        </div>

        {/* Desktop mega menu */}
        <AnimatePresence>
          {active?.groups && (
            <motion.div
              key="mega"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="absolute inset-x-0 top-full hidden border-b border-[var(--st-line)] bg-white lg:block"
            >
              <motion.div key={active.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} className="st-wrap grid grid-cols-[1fr_1fr_1.6fr] gap-10 py-10">
                {active.groups.map((g) => (
                  <div key={g.title}>
                    <p className="mb-4 text-[13px] text-[var(--st-mute)]">{g.title}</p>
                    <ul className="space-y-2.5">
                      {g.links.map((l) => (
                        <li key={l.href}>
                          <Link href={l.href} onClick={() => setOpenMenu(null)} className="text-[17px] font-medium tracking-[-0.01em] hover:text-[var(--st-mute)]">{l.label}</Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-4">
                  {active.promos.map((p) => (
                    <Link key={p.href} href={p.href} onClick={() => setOpenMenu(null)} className="group relative block aspect-[4/5] overflow-hidden rounded-[14px] bg-[var(--st-surface)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.image} alt="" className="st-zoom absolute inset-0 h-full w-full object-cover object-[70%_center]" />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-4 pt-16 text-[15px] font-semibold text-white">
                        {p.label} <ArrowRight className="ml-1 inline h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </span>
                    </Link>
                  ))}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Mobile menu */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div key="scrim" className="fixed inset-0 z-[60] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside
              key="panel"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className="fixed inset-y-0 left-0 z-[61] flex w-[min(420px,88vw)] flex-col bg-white"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <div className="flex h-16 items-center justify-between px-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={wordmark.src} alt="Pairo" className="h-5 w-auto" />
                <button type="button" className="st-icon-btn" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
              </div>
              <nav className="flex-1 overflow-y-auto px-4 pb-8" aria-label="Main">
                {menu.map((m, idx) => (
                  <motion.div key={m.key} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + idx * 0.04, duration: 0.5, ease: EASE }} className="border-b border-[var(--st-line)]">
                    {m.groups ? (
                      <>
                        <button type="button" className="flex w-full items-center justify-between py-4 text-[22px] font-semibold tracking-[-0.02em]" onClick={() => setMobileSection(mobileSection === m.key ? null : m.key)} aria-expanded={mobileSection === m.key}>
                          {m.label}
                          <ChevronDown className={`h-5 w-5 transition-transform duration-300 ${mobileSection === m.key ? "rotate-180" : ""}`} />
                        </button>
                        <AnimatePresence initial={false}>
                          {mobileSection === m.key && (
                            <motion.ul initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.4, ease: EASE }} className="overflow-hidden">
                              <li className="pb-2"><Link href={m.href} onClick={() => setMobileOpen(false)} className="block py-2 text-[16px] font-medium">Shop all {m.label}</Link></li>
                              {m.groups.flatMap((g) => g.links).map((l) => (
                                <li key={l.href}><Link href={l.href} onClick={() => setMobileOpen(false)} className="block py-2 text-[16px] text-[var(--st-mute)]">{l.label}</Link></li>
                              ))}
                              <li className="h-3" />
                            </motion.ul>
                          )}
                        </AnimatePresence>
                      </>
                    ) : (
                      <Link href={m.href} onClick={() => setMobileOpen(false)} className={`block py-4 text-[22px] font-semibold tracking-[-0.02em] ${m.accent ? "text-[var(--st-sale)]" : ""}`}>{m.label}</Link>
                    )}
                  </motion.div>
                ))}
                <div className="mt-6 space-y-3 text-[15px] text-[var(--st-mute)]">
                  <Link href={mounted && status === "authenticated" ? "/profile" : "/login"} onClick={() => setMobileOpen(false)} className="block">Account</Link>
                  <Link href="/track-order" onClick={() => setMobileOpen(false)} className="block">Track order</Link>
                  <Link href="/contact" onClick={() => setMobileOpen(false)} className="block">Help &amp; contact</Link>
                </div>
              </nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
