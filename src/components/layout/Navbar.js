"use client";

// Site header (storefront revamp, docs/revamp/design-system.md): a slim announcement line, then a paper header that
// shrinks on scroll, logo left, navigation centre, search / account / bag right. Desktop dropdowns: full-width
// panels under the header. Phones: a full-screen menu with large rows. Navigation data comes from Settings › Header
// (headerConfig.navItems) exactly as before.

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { Search, ShoppingBag, User, Menu, X, Plus, Minus, ArrowRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useSession } from "next-auth/react";
import logo from '../../assets/png-file.png';
import SearchModal from "./SearchModal";
import { useCart } from "@/context/CartContext";
import { useSiteData } from "@/context/SiteContext";
import { countdownAppliesTo } from "@/components/layout/SaleCountdownBar";
import { getProductUrl, getCategoryUrl } from "@/lib/routes";

const EASE = [0.22, 1, 0.36, 1];
const ICON = { strokeWidth: 1.5, className: "w-5 h-5", "aria-hidden": true };

/**
 * Resolves a nav item href based on its type and value.
 */
function resolveNavHref(item, dbPages, dbCategories, dbProducts) {
  const getHref = () => {
    switch (item.type) {
      case 'product': {
        const product = dbProducts?.find(p => p._id?.toString() === item.value || p.slug === item.value);
        return product ? getProductUrl(product) : (item.href || item.value || '#');
      }
      case 'page': {
        // Value is a page slug or _id; find the actual slug
        const page = dbPages?.find(p => p._id?.toString() === item.value || p.slug === item.value);
        return page ? `/${page.slug}` : (item.href || item.value || '#');
      }
      case 'product_category': {
        const cat = dbCategories?.find(c => c.slug === item.value || c._id?.toString() === item.value || c.name === item.value);
        return cat ? getCategoryUrl(cat) : `/${item.value}`;
      }
      case 'blog_list': {
        return '/blog';
      }
      case 'external_url':
      case 'custom_url':
      case 'mega_menu':
      case 'dropdown_category':
      case 'dropdown_product':
      default:
        return item.value || item.href || '#';
    }
  };

  const href = getHref();
  return href === '/home' || href === 'home' || href === '/pages/home' ? '/' : href;
}


function MegaMenuContent({ item, onNavigate }) {
  const megaCategories = item.itemMegaCategories || [];
  const [hoveredImage, setHoveredImage] = useState(null);
  const defaultImage = item.megaBannerImage || (megaCategories[0]?.image || '/placeholder.jpg');
  const columns = megaCategories.length > 6 ? "grid-cols-2 gap-x-12" : "grid-cols-1";

  return (
    <div className="pl-container grid grid-cols-12 gap-10 py-10">
      <div className="col-span-7 xl:col-span-8 flex flex-col justify-between" onMouseLeave={() => setHoveredImage(null)}>
        <div>
          <p className="pl-eyebrow mb-6">{item.name}</p>
          <ul className={`grid ${columns} gap-y-1`}>
            {megaCategories.map((cat) => (
              <li key={cat.slug || cat.name}>
                <Link
                  href={getCategoryUrl(cat)}
                  onClick={onNavigate}
                  onMouseEnter={() => setHoveredImage(cat.image)}
                  className="group/lnk flex items-baseline justify-between gap-4 border-b border-line py-3 font-[family-name:var(--font-display)] text-[22px] leading-tight text-ink"
                >
                  <span className="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/lnk:translate-x-1.5">{cat.name}</span>
                  {Number.isFinite(cat.productCount) && cat.productCount > 0 && (
                    <span className="font-[family-name:var(--font-ui)] text-[11px] text-stone tabular-nums">{cat.productCount}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <Link href={item.labelHref || "/shop"} onClick={onNavigate} className="pl-link mt-8 inline-flex items-center gap-2 self-start">
          Shop all {item.name} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="col-span-5 xl:col-span-4">
        <div className="relative aspect-[4/5] w-full overflow-hidden bg-bone">
          <Image src={defaultImage} alt="" fill sizes="420px" className="object-cover" />
          <div className="absolute inset-0 transition-opacity duration-500" style={{ opacity: hoveredImage ? 1 : 0 }}>
            {hoveredImage && <Image src={hoveredImage} alt="" fill sizes="420px" className="object-cover" />}
          </div>
          {item.megaBannerHeading && (
            <>
              <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" />
              <p className="absolute inset-x-6 bottom-6 font-[family-name:var(--font-display)] text-[28px] leading-tight text-paper">
                {item.megaBannerHeading}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Desktop list dropdown (custom links, categories or products): a narrow square panel under its label. */
function ListPanel({ links }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={{ duration: 0.25, ease: EASE }}
      className="absolute top-full left-1/2 -translate-x-1/2 min-w-[240px] z-50"
    >
      <ul className="bg-paper border border-line py-3">
        {links.map((l) => (
          <li key={l.key}>
            <Link
              href={l.href}
              target={l.newTab ? '_blank' : undefined}
              rel={l.newTab ? 'noopener noreferrer' : undefined}
              className="block px-5 py-2 font-[family-name:var(--font-ui)] text-[14px] text-ink-soft hover:text-ink hover:bg-bone transition-colors truncate"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

/** The links a dropdown item opens (custom links, categories or products), one shape for desktop and phones. */
function dropdownLinks(item) {
  if ((item.type === 'dropdown_custom' || item.dropdownType === 'simple') && item.subItems?.length > 0) {
    return item.subItems.map((sub) => ({ key: sub.id || sub.name, href: sub.href, label: sub.name, newTab: sub.openInNewTab }));
  }
  if (item.type === 'dropdown_category') {
    return (item.itemDropdownCategories || []).map((cat) => ({ key: cat.slug, href: getCategoryUrl(cat), label: cat.name }));
  }
  if (item.type === 'dropdown_product') {
    return (item.itemDropdownProducts || []).map((prod) => ({ key: prod._id, href: getProductUrl(prod), label: prod.name || prod.title }));
  }
  if (item.type === 'mega_menu' || item.dropdownType === 'mega') {
    return (item.itemMegaCategories || []).map((cat) => ({ key: cat.slug || cat.name, href: getCategoryUrl(cat), label: cat.name }));
  }
  return [];
}

export default function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeOffer, setActiveOffer] = useState(0);
  const [activeDropdownId, setActiveDropdownId] = useState(null);
  const [mobileDropdowns, setMobileDropdowns] = useState({});
  const [mounted, setMounted] = useState(false);

  const toggleMobileDropdown = (id) => {
    setMobileDropdowns(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const siteData = useSiteData();
  const pathname = usePathname();
  const saleCountdownShown = countdownAppliesTo(siteData?._saleCountdown, pathname);
  const { data: session, status } = useSession();
  const { cartCount } = useCart();

  const showProfile = mounted && status === "authenticated";

  // --- Resolve dynamic data ---
  const dbCategories = siteData?._dbCategories || [];
  const dbPages = siteData?._dbPages || [];
  const dbProducts = siteData?._dbProducts || [];

  // Top offer bar - prefer new headerConfig, fallback to legacy
  const offers = useMemo(() => {
    const newOffers = siteData?.headerConfig?.topOffers;
    const legacyOffers = siteData?.navigation?.offers;
    return (newOffers?.length > 0 ? newOffers : legacyOffers) || ["Welcome to Pairo Store"];
  }, [siteData]);

  // Navigation menu items - prefer new headerConfig.navItems, fallback to legacy links
  const navItems = useMemo(() => {
    const newItems = siteData?.headerConfig?.navItems;
    if (newItems && newItems.length > 0) {
      return newItems
        .filter(item => item.enabled !== false)
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map(item => {
          const isMega = item.type === 'mega_menu';

          let itemMegaCategories = [];
          if (isMega) {
            const itemMegaCategoryIds = item.megaCategoryIds || [];
            const productCats = dbCategories.filter(c => c.type === 'product' || !c.type);
            if (itemMegaCategoryIds.length > 0) {
              itemMegaCategories = itemMegaCategoryIds
                .map(val => productCats.find(c => c.slug === val || c._id?.toString() === val))
                .filter(Boolean);
            }
            // No fallback — only show what was explicitly selected in admin
          }

          let itemDropdownCategories = [];
          if (item.type === 'dropdown_category') {
            const dropdownCategoryIds = item.dropdownCategoryIds || [];
            const productCats = dbCategories.filter(c => c.type === 'product' || !c.type);
            if (dropdownCategoryIds.length > 0) {
              itemDropdownCategories = dropdownCategoryIds
                .map(val => productCats.find(c => c.slug === val || c._id?.toString() === val))
                .filter(Boolean);
            }
            // No fallback — only show what was explicitly selected in admin
          }

          let itemDropdownProducts = [];
          if (item.type === 'dropdown_product') {
            const dropdownProductIds = item.dropdownProductIds || [];
            itemDropdownProducts = dropdownProductIds.map(id => dbProducts.find(p => p._id === id)).filter(Boolean);
          }

          return {
            ...item,
            name: item.label,
            href: resolveNavHref(item, dbPages, dbCategories, dbProducts),
            openInNewTab: item.type === 'external_url' ? true : (item.openInNewTab || false),
            itemMegaCategories,
            itemDropdownCategories,
            itemDropdownProducts,
            subItems: (item.subItems || [])
              .sort((a, b) => (a.order || 0) - (b.order || 0))
              .map(sub => ({
                ...sub,
                name: sub.label,
                href: resolveNavHref(sub, dbPages, dbCategories, dbProducts),
                openInNewTab: sub.type === 'external_url' ? true : (sub.openInNewTab || false),
              }))
          };
        });
    }
    // Legacy fallback
    return (siteData?.navigation?.links || []).map(l => ({
      ...l,
      name: l.name,
      href: l.href,
      dropdownType: l.hasMegaMenu ? 'mega' : 'none',
      subItems: [],
      itemMegaCategories: siteData?.categories?.items || dbCategories.slice(0, 3),
      openInNewTab: false,
    }));
  }, [siteData, dbPages, dbCategories, dbProducts]);

  // Header logo
  const headerLogoUrl = siteData?.headerConfig?.logoUrl;

  useEffect(() => {
    Promise.resolve().then(() => setMounted(true));
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handleScroll, { passive: true });

    if (offers.length > 0) {
      const offerInterval = setInterval(() => {
        setActiveOffer(prev => (prev + 1) % offers.length);
      }, 4000);
      return () => {
        window.removeEventListener("scroll", handleScroll);
        clearInterval(offerInterval);
      };
    }
    return () => window.removeEventListener("scroll", handleScroll);
  }, [offers]);

  // Close the open dropdown and the phone menu after navigating.
  useEffect(() => {
    Promise.resolve().then(() => { setActiveDropdownId(null); setIsOpen(false); });
  }, [pathname]);

  // The phone menu covers the page: stop the page behind it from scrolling.
  useEffect(() => {
    if (!isOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  const isMega = (item) => item.type === 'mega_menu' || item.dropdownType === 'mega';
  const hasDropdownOf = (item) => ['mega_menu', 'dropdown_category', 'dropdown_product', 'dropdown_custom'].includes(item.type) || item.dropdownType === 'simple' || item.dropdownType === 'mega';
  const activeItem = navItems.find((item) => (item.id || item.name) === activeDropdownId);

  const logoImg = (h) => headerLogoUrl
    ? <Image src={headerLogoUrl} alt={siteData?.brand?.name || "Pairo"} width={120} height={40} className="object-contain w-auto transition-all duration-500" style={{ height: h }} priority />
    : <Image src={logo} alt="Pairo" width={120} height={40} className="object-contain w-auto transition-all duration-500" style={{ height: h }} priority />;

  return (
    <>
      {/* Announcement line (gives way to the sale countdown line while one is shown on this page) */}
      {!saleCountdownShown && offers.length > 0 && (
        <div className="relative h-9 overflow-hidden bg-ink text-paper select-none">
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={activeOffer}
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -10, opacity: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="absolute inset-0 flex items-center justify-center px-4 font-[family-name:var(--font-ui)] text-[12px] tracking-[0.04em] truncate"
            >
              {offers[activeOffer]}
            </motion.p>
          </AnimatePresence>
        </div>
      )}

      <header
        className={`sticky top-0 z-50 w-full bg-paper/95 backdrop-blur-md border-b transition-[height,border-color] duration-500 ${scrolled ? "h-[60px] border-line" : "h-[60px] lg:h-[72px] border-line/70"}`}
        onMouseLeave={() => setActiveDropdownId(null)}
      >
        <div className="pl-container h-full">
          <nav className="relative flex h-full items-center justify-between gap-6" aria-label="Main">
            {/* Phone: menu button */}
            <button
              type="button"
              className="lg:hidden -ml-2 flex h-11 w-11 items-center justify-center text-ink"
              onClick={() => setIsOpen(true)}
              aria-label="Open menu"
              aria-expanded={isOpen}
            >
              <Menu {...ICON} />
            </button>

            {/* Logo: left on desktop, centred on phones */}
            <Link href="/" className="absolute left-1/2 -translate-x-1/2 lg:static lg:translate-x-0 flex items-center shrink-0" aria-label="Pairo home">
              {logoImg(scrolled ? 30 : 34)}
            </Link>

            {/* Desktop navigation */}
            <ul className="hidden lg:flex h-full flex-1 items-center justify-center gap-9 xl:gap-11">
              {navItems.map((item) => {
                const id = item.id || item.name;
                const hasDropdown = hasDropdownOf(item);
                const open = activeDropdownId === id;
                const href = isMega(item) && item.labelHref ? item.labelHref : item.href;
                const links = hasDropdown && !isMega(item) ? dropdownLinks(item) : [];
                return (
                  <li
                    key={id}
                    className="relative flex h-full items-center"
                    onMouseEnter={() => setActiveDropdownId(hasDropdown ? id : null)}
                  >
                    <Link
                      href={href}
                      target={item.openInNewTab ? '_blank' : undefined}
                      rel={item.openInNewTab ? 'noopener noreferrer' : undefined}
                      aria-expanded={hasDropdown ? open : undefined}
                      onFocus={() => hasDropdown && setActiveDropdownId(id)}
                      className="relative py-2 font-[family-name:var(--font-ui)] text-[12px] font-medium uppercase tracking-[0.14em] text-ink after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-px after:bg-ink after:origin-left after:scale-x-0 after:transition-transform after:duration-500 hover:after:scale-x-100 aria-expanded:after:scale-x-100"
                    >
                      {item.name}
                    </Link>
                    <AnimatePresence>{open && links.length > 0 && <ListPanel links={links} />}</AnimatePresence>
                  </li>
                );
              })}
            </ul>

            {/* Icons */}
            <div className="flex items-center gap-1 -mr-2">
              <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search" className="flex h-11 w-11 items-center justify-center text-ink hover:text-saddle transition-colors">
                <Search {...ICON} />
              </button>
              <Link
                href={showProfile ? "/profile" : "/login"}
                aria-label={showProfile ? "Your account" : "Sign in"}
                className="hidden lg:flex h-11 w-11 items-center justify-center text-ink hover:text-saddle transition-colors"
              >
                {showProfile ? (
                  <span className="flex h-6 w-6 items-center justify-center border border-ink font-[family-name:var(--font-ui)] text-[10px] font-medium uppercase">
                    {session?.user?.name?.charAt(0) || 'U'}
                  </span>
                ) : (
                  <User {...ICON} />
                )}
              </Link>
              <Link href="/cart" data-cart-icon aria-label={`Bag${mounted && cartCount > 0 ? `, ${cartCount} items` : ""}`} className="relative flex h-11 w-11 items-center justify-center text-ink hover:text-saddle transition-colors">
                <ShoppingBag {...ICON} />
                {mounted && cartCount > 0 && (
                  <span className="absolute right-1 top-1.5 flex h-[17px] min-w-[17px] items-center justify-center bg-ink px-1 font-[family-name:var(--font-ui)] text-[10px] font-medium text-paper tabular-nums">
                    {cartCount}
                  </span>
                )}
              </Link>
            </div>
          </nav>
        </div>

        {/* Desktop mega menu: a full-width panel under the header */}
        <AnimatePresence>
          {activeItem && isMega(activeItem) && (activeItem.itemMegaCategories?.length > 0) && (
            <motion.div
              key={activeDropdownId}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.35, ease: EASE }}
              className="absolute inset-x-0 top-full hidden lg:block bg-paper border-b border-line"
            >
              <MegaMenuContent item={activeItem} onNavigate={() => setActiveDropdownId(null)} />
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Phone menu: full screen, large rows */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="fixed inset-0 z-[100] flex h-full flex-col bg-paper lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-line px-5">
              <Link href="/" onClick={() => setIsOpen(false)} aria-label="Pairo home">{logoImg(30)}</Link>
              <button type="button" onClick={() => setIsOpen(false)} className="-mr-2 flex h-11 w-11 items-center justify-center text-ink" aria-label="Close menu">
                <X {...ICON} />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-5 pb-8 scrollbar-hide" aria-label="Main">
              <ul>
                {navItems.map((item, i) => {
                  const id = item.id || item.name;
                  const open = !!mobileDropdowns[id];
                  const links = hasDropdownOf(item) ? dropdownLinks(item) : [];
                  return (
                    <motion.li
                      key={id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, ease: EASE, delay: 0.04 * i }}
                      className="border-b border-line"
                    >
                      {links.length > 0 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleMobileDropdown(id)}
                            aria-expanded={open}
                            className="flex w-full items-center justify-between py-5 text-left font-[family-name:var(--font-display)] text-[30px] leading-none text-ink"
                          >
                            {item.name}
                            {open ? <Minus className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" /> : <Plus className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />}
                          </button>
                          <AnimatePresence initial={false}>
                            {open && (
                              <motion.ul
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.35, ease: EASE }}
                                className="overflow-hidden"
                              >
                                {isMega(item) && item.labelHref && (
                                  <li>
                                    <Link href={item.labelHref} onClick={() => setIsOpen(false)} className="block py-2.5 font-[family-name:var(--font-ui)] text-[15px] font-medium text-ink">
                                      Shop all {item.name}
                                    </Link>
                                  </li>
                                )}
                                {links.map((l) => (
                                  <li key={l.key}>
                                    <Link
                                      href={l.href}
                                      target={l.newTab ? '_blank' : undefined}
                                      onClick={() => setIsOpen(false)}
                                      className="block py-2.5 font-[family-name:var(--font-ui)] text-[15px] text-ink-soft truncate"
                                    >
                                      {l.label}
                                    </Link>
                                  </li>
                                ))}
                                <li className="h-4" aria-hidden="true" />
                              </motion.ul>
                            )}
                          </AnimatePresence>
                        </>
                      ) : (
                        <Link
                          href={item.href}
                          target={item.openInNewTab ? '_blank' : undefined}
                          onClick={() => setIsOpen(false)}
                          className="block py-5 font-[family-name:var(--font-display)] text-[30px] leading-none text-ink"
                        >
                          {item.name}
                        </Link>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
            </nav>

            <div className="shrink-0 border-t border-line p-5">
              <Link
                href={showProfile ? "/profile" : "/login"}
                onClick={() => setIsOpen(false)}
                className="pl-btn pl-btn-secondary pl-btn-block"
              >
                <User className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                {showProfile ? "Your account" : "Sign in"}
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
