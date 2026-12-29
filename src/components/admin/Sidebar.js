"use client";

import React, { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  LayoutDashboard,
  ShoppingCart,
  Tag,
  Users,
  BarChart2,
  Megaphone,
  Link2,
  FileText,
  PenLine,
  Image as ImageIcon,
  Paintbrush,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Mail,
  LogOut,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { can } from "@/lib/rbac";
import { visibleModules as visibleTrashModules } from "@/app/admin/trash/trashModules";
import { MENU_BUTTON_ID, SIDEBAR_ID, setMenuFolded } from "./adminNav";

// WordPress-style admin menu (matches the approved mockup): flat top-level items, the current
// one highlighted with its submenu open underneath, other items show their submenu as a flyout
// on hover (desktop) or open in place when tapped (mobile drawer).
//
// Each menu: { id, title, icon, href?, perm?, items?, sepBefore?, badge? }.
// Each item: { href, label, perm?, also?: [extra path prefixes it owns] }.
// `perm` is a "module.action" key (or array: any one). The active item is the one whose href
// (or `also` prefix) is the LONGEST match for the current path.
export const MENUS = [
  { id: "dashboard", title: "Dashboard", icon: LayoutDashboard, items: [
    { href: "/admin", label: "Home", exact: true },
  ] },
  { id: "orders", title: "Orders", icon: ShoppingCart, perm: "orders.view", badge: "pendingOrders", items: [
    { href: "/admin/orders", label: "All Orders" },
    { href: "/admin/orders/new", label: "Add New", perm: "orders.create" },
    { href: "/admin/orders/refunds", label: "Refund Approvals" },
    { href: "/admin/orders/dhl-pickups", label: "DHL Pickups" },
    { href: "/admin/custom-jacket-orders", label: "Custom Orders" },
    { href: "/admin/abandoned-carts", label: "Abandoned Carts" },
    { href: "/admin/abandoned-carts/emails", label: "Cart Reminder Emails" },
    { href: "/admin/orders/feedback-emails", label: "Feedback Emails" },
    { href: "/admin/size-confirmations", label: "Size Confirmations" },
  ] },
  { id: "products", title: "Products", icon: Tag, perm: "products.view", items: [
    { href: "/admin/products", label: "All Products", also: ["/admin/product"] },
    { href: "/admin/products?status=draft", label: "Draft Products" },
    { href: "/admin/products/new", label: "Add New", perm: "products.create" },
    { href: "/admin/categories", label: "Categories", also: ["/admin/category", "/admin/products/categories"] },
    { href: "/admin/products/size-charts", label: "Size Charts" },
    { href: "/admin/rack-3d", label: "3D Rack" },
    { href: "/admin/size-chart-items", label: "Size Chart Items", perm: "products.edit" },
    { href: "/admin/reviews", label: "Reviews", perm: "reviews.view" },
    { href: "/admin/product-questions", label: "Questions" },
    { href: "/admin/product-process", label: "Product Process" },
    { href: "/admin/settings/filters", label: "Shop Filters" },
  ] },
  { id: "customers", title: "Customers", icon: Users, items: [
    { href: "/admin/customers", label: "All Customers", perm: "customers.view" },
    { href: "/admin/customers/new", label: "Add New", perm: "customers.edit" },
    { href: "/admin/custom-jacket-inquiries", label: "Custom Inquiries", perm: "submissions.view" },
    { href: "/admin/corporate-gifting-inquiries", label: "Gifting Inquiries", perm: "submissions.view" },
    { href: "/admin/contact", label: "Contact Forms", perm: "submissions.view" },
  ] },
  { id: "analytics", title: "Analytics", icon: BarChart2, perm: "analytics.view", items: [
    { href: "/admin/analytics", label: "Store Analytics" },
    { href: "/admin/reports/sales", label: "Sales Report" },
    { href: "/admin/reports/sales-tax", label: "Sales Tax Thresholds" },
    { href: "/admin/site-analytics", label: "Visitor Analytics" },
  ] },
  { id: "marketing", title: "Marketing", icon: Megaphone, perm: "promotions.view", items: [
    { href: "/admin/discounts", label: "Coupons" },
    { href: "/admin/promotions", label: "Promotions & BOGO" },
    { href: "/admin/marketing/referrals", label: "Refer a Friend" },
  ] },
  { id: "email-marketing", title: "Email Marketing", icon: Mail, perm: "marketing.view", items: [
    { href: "/admin/marketing", label: "Overview", exact: true },
    { href: "/admin/marketing/campaigns", label: "Campaigns" },
    { href: "/admin/marketing/automations", label: "Automations" },
    { href: "/admin/marketing/contacts", label: "Contacts" },
    { href: "/admin/marketing/lists", label: "Lists" },
    { href: "/admin/marketing/forms", label: "Sign-up forms" },
    { href: "/admin/marketing/templates", label: "Templates" },
    { href: "/admin/marketing/messages", label: "Email Log" },
    { href: "/admin/marketing/settings", label: "Settings" },
  ] },
  // Shipping in its own menu: zones with their methods, rates and conditions, and pickup locations.
  { id: "shipping", title: "Shipping", icon: Truck, perm: "settings.view", items: [
    { href: "/admin/settings/shipping", label: "Shipping Zones" },
    { href: "/admin/settings/shipping/pickup-locations", label: "Pickup Locations" },
    { href: "/admin/settings/shipping/dhl", label: "DHL Express" },
  ] },
  { id: "affiliates", title: "Affiliates", icon: Link2, perm: "affiliates.view", affiliates: true },
  { id: "pages", title: "Pages", icon: FileText, perm: "pages.view", sepBefore: true, items: [
    { href: "/admin/pages", label: "All Pages", also: ["/admin/page"] },
    { href: "/admin/pages/new", label: "Add New", perm: "pages.create" },
    { href: "/admin/gallery-items", label: "Gallery Items", perm: "pages.edit" },
  ] },
  { id: "blog", title: "Blog", icon: PenLine, perm: "blogs.view", items: [
    { href: "/admin/blogs", label: "All Posts", also: ["/admin/blog"] },
    { href: "/admin/blogs/new", label: "Add New", perm: "blogs.create" },
    { href: "/admin/blogs/categories", label: "Categories" },
  ] },
  { id: "media", title: "Media", icon: ImageIcon, perm: "media.manage", items: [
    { href: "/admin/media", label: "Library" },
  ] },
  { id: "appearance", title: "Appearance", icon: Paintbrush, perm: "settings.view", items: [
    { href: "/admin/appearance", label: "Themes" },
  ] },
  { id: "team", title: "Team & Roles", icon: ShieldCheck, sepBefore: true, items: [
    { href: "/admin/settings/team", label: "All Users", perm: ["staff.view", "staff.manage_roles"], also: ["/admin/team", "/admin/users"] },
    { href: "/admin/settings/team/new", label: "Add New", perm: "staff.create", also: ["/admin/team/new", "/admin/users/new"] },
    { href: "/admin/settings/roles", label: "Roles", perm: ["staff.view", "staff.manage_roles"], also: ["/admin/roles"] },
  ] },
  { id: "settings", title: "Settings", icon: SlidersHorizontal, items: [
    { href: "/admin/settings/site", label: "General", perm: "settings.view" },
    { href: "/admin/settings/tax", label: "Tax", perm: "settings.view" },
    { href: "/admin/settings/emails", label: "Emails", perm: "settings.view" },
    { href: "/admin/settings/notices", label: "Notices & Consent", perm: "settings.view" },
    { href: "/admin/settings/scripts", label: "Custom Scripts", perm: "scripts.view" },
    { href: "/admin/settings/logs", label: "Audit Log", perm: "settings.view" },
    { href: "/admin/trash", label: "Trash", perm: "__trash" },
  ] },
];

const AFFILIATE_VIEWS = [
  ["overview", "Overview"],
  ["requests", "Applications"],
  ["list", "All Affiliates"],
  ["links", "Referral Links"],
  ["orders", "Orders"],
  ["conversions", "Conversions"],
  ["commissions", "Commissions"],
  ["payouts", "Payouts"],
  ["analytics", "Analytics"],
  ["settings", "Settings"],
];

/** What the signed-in staff member may do, for screens that show links to other screens (Dashboard). */
export function menuPerms(user) {
  return {
    analyticsView: can(user, "analytics.view"),
    ordersView: can(user, "orders.view"),
    ordersCreate: can(user, "orders.create"),
    productsView: can(user, "products.view"),
    productsCreate: can(user, "products.create"),
    promotionsManage: can(user, "promotions.manage"),
    pagesCreate: can(user, "pages.create"),
  };
}

const matchLength = (pathname, prefix, exact) =>
  pathname === prefix || (!exact && pathname.startsWith(prefix + "/")) ? prefix.length : -1;

/** { groupId, href } of the best-matching menu item for a path. */
export function resolveActive(pathname, menus = MENUS) {
  let best = { groupId: "", href: "", len: -1 };
  for (const m of menus) {
    if (m.affiliates) {
      const len = matchLength(pathname, "/admin/affiliates");
      if (len > best.len) best = { groupId: m.id, href: "/admin/affiliates", len };
    }
    for (const it of m.items || []) {
      for (const prefix of [it.href, ...(it.also || [])]) {
        const len = matchLength(pathname, prefix, it.exact);
        if (len > best.len) best = { groupId: m.id, href: it.href, len };
      }
    }
  }
  return best;
}

// Reads ?view= for the affiliate sub-links (useSearchParams needs its own Suspense boundary).
function AffiliateLinks({ onAffiliates, linkClass }) {
  const searchParams = useSearchParams();
  const raw = searchParams.get("view");
  const current = AFFILIATE_VIEWS.some(([v]) => v === raw) ? raw : "overview";
  return AFFILIATE_VIEWS.map(([view, label]) => {
    const on = onAffiliates && current === view;
    return (
      <Link key={view} href={`/admin/affiliates?view=${view}`} className={linkClass(on)} aria-current={on ? "page" : undefined}>{label}</Link>
    );
  });
}

/**
 * The admin menu. `mode` comes from AdminLayoutClient (see adminNav.js):
 *   "full"   160px menu: the current menu's submenu open in place, others as hover/focus flyouts
 *   "rail"   36px icon-only menu: every menu's submenu is a flyout, the current icon highlighted
 *   "drawer" off-canvas panel opened by the top bar's Menu button: submenus are tap accordions
 */
export default function AdminSidebar({ open = false, onClose, mode = "full", canFold = false, folded = false }) {
  const pathname = usePathname() || "";
  const { data: session } = useSession();
  const user = session?.user;

  // Mirrors the permission keys enforced server-side on each section's API routes — a nav
  // entry pointing at a page the role can't use is worse than no entry, so it is hidden.
  const has = (perm) => {
    if (!perm) return true;
    if (perm === "__trash") return visibleTrashModules((k) => can(user, k)).length > 0;
    return (Array.isArray(perm) ? perm : [perm]).some((k) => can(user, k));
  };

  const active = resolveActive(pathname);

  const isDrawer = mode === "drawer";
  const isRail = mode === "rail";
  const menuWidth = isRail ? 36 : 160;

  // Drawer accordion: which menu is expanded. null = the current menu (default), "" = none.
  const [expanded, setExpanded] = useState(null);
  // Flyout submenu: { id, top } (fixed position so the scrolling menu can't clip it)
  const [flyout, setFlyout] = useState(null);
  const closeTimer = useRef(null);
  const asideRef = useRef(null);

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setExpanded(null);
    setFlyout(null);
  }
  const [lastMode, setLastMode] = useState(mode);
  if (lastMode !== mode) {
    setLastMode(mode);
    setFlyout(null);
  }

  // Orders bubble: orders awaiting processing (Pending, Confirmed, Processing), the same number the
  // Dashboard's "Needs your attention" shows. Refreshed on navigation.
  const canOrders = can(user, "orders.view");
  const [pendingOrders, setPendingOrders] = useState(0);
  useEffect(() => {
    if (!canOrders) return;
    let cancelled = false;
    fetch("/api/admin/dashboard?part=badge", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d) setPendingOrders(Number(d.awaitingProcessing) || 0); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [canOrders, pathname]);

  // Close the drawer whenever navigation happens
  useEffect(() => {
    if (open && typeof onClose === "function") onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Drawer open: Escape closes it, and Tab cycles through the Menu button and the drawer only
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (typeof onClose === "function") onClose();
        return;
      }
      if (e.key !== "Tab" || !asideRef.current) return;
      const items = [document.getElementById(MENU_BUTTON_ID), ...asideRef.current.querySelectorAll("a[href], button:not([disabled])")]
        .filter((el) => el && el.tabIndex >= 0 && el.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = items.includes(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Drawer focus: into the menu when it opens (the current page's link), back to the Menu button when it closes
  const wasOpen = useRef(false);
  useEffect(() => {
    const aside = asideRef.current;
    if (open) {
      wasOpen.current = true;
      const target = aside?.querySelector('a[aria-current="page"]') || aside?.querySelector("a[href], button");
      target?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      const focused = document.activeElement;
      if (!focused || focused === document.body || aside?.contains(focused)) {
        document.getElementById(MENU_BUTTON_ID)?.focus();
      }
    }
  }, [open]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const showFlyout = (id, li) => {
    if (isDrawer || !li) return;
    clearTimeout(closeTimer.current);
    setFlyout({ id, top: li.getBoundingClientRect().top });
  };
  const hideFlyout = () => {
    clearTimeout(closeTimer.current);
    setFlyout(null);
  };
  const hideFlyoutSoon = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setFlyout(null), 120);
  };
  // Keep a flyout that would run past the bottom of the window inside it
  const placeFlyout = (node) => {
    if (!node) return;
    const r = node.getBoundingClientRect();
    const maxTop = window.innerHeight - r.height - 4;
    if (r.top > maxTop) node.style.top = `${Math.max(4, maxTop)}px`;
  };

  const subLinkClass = (on) =>
    `block ${isDrawer ? "py-2.5 pl-11 text-[14px]" : "py-[5px] pl-[34px] text-[13px]"} pr-3 leading-5 ${on ? "text-white font-semibold" : "text-[#c3c4c7] hover:text-[#72aee6]"} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#72aee6]`;
  const flyLinkClass = (on) =>
    `block px-3 py-[6px] text-[13px] leading-5 ${on ? "text-white font-semibold" : "text-[#c3c4c7] hover:text-[#72aee6]"} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#72aee6]`;

  const visibleMenus = MENUS.map((m) => {
    if (m.affiliates) return has(m.perm) ? { ...m, links: null } : null;
    if (!has(m.perm)) return null;
    const links = (m.items || []).filter((it) => has(it.perm));
    return links.length ? { ...m, links } : null;
  }).filter(Boolean);

  const badgeCount = (m) => (m.badge === "pendingOrders" ? pendingOrders : 0);

  const renderSubLinks = (m, linkClass) =>
    m.affiliates ? (
      <Suspense fallback={null}>
        <AffiliateLinks onAffiliates={active.groupId === m.id} linkClass={linkClass} />
      </Suspense>
    ) : (
      m.links.map((it) => {
        const on = active.href === it.href;
        return (
          <Link key={it.href} href={it.href} className={linkClass(on)} aria-current={on ? "page" : undefined}>{it.label}</Link>
        );
      })
    );

  // In the drawer, following any link closes it (also covers ?view= links that keep the same path)
  const closeOnLink = (e) => {
    if (isDrawer && typeof onClose === "function" && e.target.closest?.("a[href]")) onClose();
  };

  const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#72aee6]";
  const sideButton = `flex items-center gap-2 w-full text-[#c3c4c7] hover:text-[#72aee6] transition-colors ${isDrawer ? "min-h-10 px-4 text-[14px]" : isRail ? "min-h-[34px] justify-center" : "min-h-[30px] px-[12px] text-[13px]"} ${focusRing}`;

  return (
    <>
      {/* Drawer backdrop (only shown in drawer mode, see admin-shell.css) */}
      <div aria-hidden="true" onClick={onClose} className={`adm-backdrop ${open ? "is-open" : ""}`} />
      <aside
        id={SIDEBAR_ID}
        ref={asideRef}
        aria-label="Admin navigation"
        onClick={closeOnLink}
        className={`adm-sidebar ${open ? "is-open" : ""} bg-[#1d2327] text-[#f0f0f1] font-sans select-none`}
      >
        <div className="flex-1 overflow-y-auto overflow-x-hidden admin-menu-scroll pt-3 pb-6" onScroll={() => setFlyout(null)}>
          <nav aria-label="Main menu">
            <ul className="m-0 p-0 list-none">
              {visibleMenus.map((m) => {
                const Icon = m.icon;
                const isCurrent = active.groupId === m.id;
                const firstHref = m.affiliates ? "/admin/affiliates" : m.links[0].href;
                const count = badgeCount(m);
                const hasSub = m.affiliates || m.links.length > 1;
                const subId = `admin-submenu-${m.id}`;

                // full: flyout for other menus with a submenu; rail: flyout for every menu (its name + submenu)
                const canFly = !isDrawer && (isRail || (hasSub && !isCurrent));
                const flyOpen = canFly && flyout?.id === m.id;
                const drawerOpen = isDrawer && hasSub && (expanded === null ? isCurrent : expanded === m.id);
                const inlineOpen = hasSub && (isDrawer ? drawerOpen : !isRail && isCurrent);

                const rowClass = `relative flex items-center w-full leading-[18px] text-left ${isDrawer
                  ? "gap-2 min-h-11 px-4 text-[15px]"
                  : isRail
                    ? "justify-center h-[34px] px-0"
                    : "gap-2 min-h-[34px] px-[10px] text-[14px]"} ${isCurrent
                  ? "bg-[#2271b1] text-white"
                  : flyOpen
                    ? "bg-[#2c3338] text-[#72aee6]"
                    : "text-[#f0f0f1] hover:bg-[#2c3338] hover:text-[#72aee6]"} ${focusRing}`;

                const rowContent = (
                  <>
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${isCurrent ? "opacity-100" : "opacity-60"}`} aria-hidden="true" />
                    <span className={isRail ? "sr-only" : "flex-1 min-w-0 truncate"}>{m.title}</span>
                    {count > 0 && (
                      <>
                        <span
                          aria-hidden="true"
                          className={`rounded-full bg-[#d63638] text-white font-bold text-center ${isRail ? "absolute top-[1px] right-[1px] min-w-[14px] h-[14px] px-[3px]" : "min-w-[18px] h-[18px] px-[5px] text-[10px] leading-[18px]"}`}
                          style={isRail ? { fontSize: 9, lineHeight: "14px" } : undefined}
                        >
                          {count > 99 ? "99+" : count}
                        </span>
                        <span className="sr-only">, {count} pending</span>
                      </>
                    )}
                    {isDrawer && hasSub && (
                      <ChevronDown className={`adm-sub-chevron ${drawerOpen ? "is-open" : ""} w-4 h-4 shrink-0 opacity-70`} aria-hidden="true" />
                    )}
                    {/* WordPress's little arrow pointing at the content for the current menu */}
                    {isCurrent && !isDrawer && (
                      <span aria-hidden="true" className="absolute right-0 top-1/2 -translate-y-1/2 border-y-[8px] border-y-transparent border-r-[8px] border-r-[#f0f0f1]" />
                    )}
                  </>
                );

                return (
                  <li
                    key={m.id}
                    className={m.sepBefore ? "mt-3" : ""}
                    onMouseEnter={canFly ? (e) => showFlyout(m.id, e.currentTarget) : undefined}
                    onMouseLeave={canFly ? hideFlyoutSoon : undefined}
                    onBlur={canFly ? (e) => { if (flyOpen && !e.currentTarget.contains(e.relatedTarget)) hideFlyout(); } : undefined}
                    onKeyDown={canFly ? (e) => {
                      if (e.key === "Escape" && flyOpen) {
                        hideFlyout();
                        e.currentTarget.querySelector("a")?.focus();
                      }
                    } : undefined}
                  >
                    {isDrawer && hasSub ? (
                      // No hover on touch: tapping a menu opens / closes its submenu in place (accordion)
                      <button
                        type="button"
                        aria-expanded={drawerOpen}
                        aria-controls={subId}
                        onClick={() => setExpanded(drawerOpen ? "" : m.id)}
                        className={rowClass}
                      >
                        {rowContent}
                      </button>
                    ) : (
                      <Link
                        href={firstHref}
                        aria-current={isCurrent && active.href === firstHref ? "page" : undefined}
                        aria-expanded={canFly && hasSub ? flyOpen : undefined}
                        aria-controls={flyOpen && hasSub ? subId : undefined}
                        onFocus={canFly ? (e) => showFlyout(m.id, e.currentTarget.parentElement) : undefined}
                        className={rowClass}
                      >
                        {rowContent}
                      </Link>
                    )}

                    {inlineOpen && (
                      <div id={subId} className="bg-[#2c3338] py-[7px]">
                        {renderSubLinks(m, subLinkClass)}
                      </div>
                    )}

                    {/* Hover / focus flyout (WordPress style). position:fixed escapes the scrolling menu;
                        it stays inside this <li> so hovering it keeps it open and Tab reaches its links. */}
                    {flyOpen && (
                      <>
                        <span aria-hidden="true" className="adm-flyout-arrow" style={{ left: menuWidth - 8, top: flyout.top + 9 }} />
                        <div id={hasSub ? subId : undefined} ref={placeFlyout} className="adm-flyout" style={{ left: menuWidth, top: flyout.top }}>
                          {isRail && (
                            // The menu's name, hidden from the icon rail; the icon link above is the accessible one
                            <Link href={firstHref} tabIndex={-1} aria-hidden="true" className="block px-3 pt-[3px] pb-[6px] text-[14px] leading-5 font-semibold text-white hover:text-[#72aee6]">
                              {m.title}
                            </Link>
                          )}
                          {hasSub && renderSubLinks(m, flyLinkClass)}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        <div className="py-2 border-t border-white/5 shrink-0 bg-[#1d2327]">
          {canFold && (
            <button
              type="button"
              onClick={() => setMenuFolded(!folded)}
              aria-expanded={!folded}
              aria-controls={SIDEBAR_ID}
              className={sideButton}
            >
              <span className="flex items-center justify-center w-[18px] h-[18px] rounded-full border border-current opacity-80 shrink-0" aria-hidden="true">
                {folded ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
              </span>
              <span className={isRail ? "sr-only" : ""}>Collapse menu</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/" })}
            className={sideButton}
          >
            <LogOut className="w-4 h-4 opacity-60 shrink-0" aria-hidden="true" />
            <span className={isRail ? "sr-only" : ""}>Log Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
