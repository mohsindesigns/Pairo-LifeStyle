"use client";

// Opens the storefront's popup, slide-in and top-bar sign-up forms (Email Marketing › Sign-up
// forms). Mounted at the top of the page (LayoutWrapper). On every page it picks at most one popup
// or slide-in (highest priority wins) and one top bar whose display rules allow this page and
// visitor, then arms their trigger (delay, scroll, exit intent, page views, #join links). In the
// admin's "Preview on site" iframe (?pf_preview=1) it instead shows the form the editor sends,
// straight away, without counting views or submitting anything.
//
// - Top bar: in the page flow above the header (it pushes the page down and scrolls away), so it
//   never covers the logo, menu or cart.
// - Slide-in: a card in the bottom corner, above the page but under drawers, menus and dialogs.
// - Popup: a modal dialog named by its title; focus moves in and is kept inside, Escape or the
//   backdrop closes it, the page does not scroll behind it, and focus returns where it was.
// - A popup or slide-in that is due while the shopper is busy (typing, another window or the cart
//   open, tab hidden; for the slide-in also the cookie notice in the same corner) waits for that.
// - Click (#join) forms open on every click: "once per visit" and "closed recently" do not apply
//   to an explicit request.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSiteData } from "@/context/SiteContext";
import { NEWSLETTER_SUBSCRIBED_KEY } from "@/lib/popupNewsletter";
import { CLOSABLE_TYPES } from "@/lib/signupForms/defaults";
import { normalizeFormDesign } from "@/lib/signupForms/blocks";
import { deviceFromWidth, needsServerContext, pickFormsForPage, utmFromSearch } from "@/lib/signupForms/rules";
import SignupFormView, { formTitle } from "./SignupFormView";
import { FIT_MAX_HEIGHT, hexToRgba } from "./BlocksForm";
import { formMemory, markShown, rememberForm, resetViewTracking, trackView } from "./memory";

const VISITOR_KEY = "pf_visitor_since";
const SESSION_KEY = "pf_session";
const RETURNING_KEY = "pf_returning";
const PAGEVIEWS_KEY = "pf_pageviews";
const UTM_KEY = "pf_utm";
const CTX_KEY = "pf_ctx";
// Set by the cookie notice (src/components/common/CookieConsent.js) once the shopper answers it.
const COOKIE_CONSENT_KEY = "pairo_cookie_consent";

function readSession(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeSession(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // storage off
  }
}

/** Visitor facts kept for the visit: returning or new, pages viewed, utm of the landing page. */
function visitFacts() {
  let returning = false;
  if (!readSession(SESSION_KEY)) {
    writeSession(SESSION_KEY, "1");
    try {
      if (localStorage.getItem(VISITOR_KEY)) returning = true;
      else localStorage.setItem(VISITOR_KEY, String(Date.now()));
    } catch {
      // storage off
    }
    writeSession(RETURNING_KEY, returning ? "1" : "0");
  } else {
    returning = readSession(RETURNING_KEY) === "1";
  }
  const utmNow = utmFromSearch(window.location.search);
  let utm = {};
  try {
    utm = JSON.parse(readSession(UTM_KEY) || "{}") || {};
  } catch {
    utm = {};
  }
  if (Object.keys(utmNow).length) {
    utm = { ...utm, ...utmNow };
    writeSession(UTM_KEY, JSON.stringify(utm));
  }
  let subscribed = false;
  try {
    subscribed = Boolean(localStorage.getItem(NEWSLETTER_SUBSCRIBED_KEY));
  } catch {
    // storage off
  }
  return { returning, utm, subscribed };
}

// ── "is the shopper busy?" ──────────────────────────────────────────────────────────────────────

const TYPING =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="file"]):not([type="image"]), textarea, [contenteditable=""], [contenteditable="true"]';

/** A full-screen layer (menu, cart drawer, search, gallery, another popup) over the middle of the page. */
function coveredByLayer() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  let el = document.elementFromPoint(w / 2, h / 2);
  for (let i = 0; el && i < 50 && el !== document.body && el !== document.documentElement; i += 1) {
    if (getComputedStyle(el).position === "fixed") {
      const r = el.getBoundingClientRect();
      if (r.width >= w * 0.85 && r.height >= h * 0.85) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function cookieNoticeOpen() {
  try {
    return !localStorage.getItem(COOKIE_CONSENT_KEY);
  } catch {
    return false;
  }
}

/** Reasons to hold a popup or slide-in back for now (checked again every second). */
function shopperBusy(type) {
  if (document.hidden) return true;
  const focused = document.activeElement;
  if (focused && focused !== document.body && focused.matches?.(TYPING)) return true;
  if (document.body.style.overflow === "hidden" || document.documentElement.style.overflow === "hidden") return true;
  if (document.querySelector('[aria-modal="true"]')) return true;
  if (coveredByLayer()) return true;
  // The cookie notice sits in the same bottom corner: the slide-in waits until it is answered.
  if (type === "slidein" && cookieNoticeOpen()) return true;
  return false;
}

// ── shared behaviour ────────────────────────────────────────────────────────────────────────────

const usesBlocks = (form) => form.contentMode === "blocks" && form.kind !== "announcement";
const usesHtml = (form) => form.contentMode === "html" && form.kind !== "announcement";

/** False on the first frames, then true: drives the enter transition (instant with reduced motion). */
function useEntered() {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  return entered;
}

/** Escape closes it while the focus is inside it (`always`: wherever the focus is, for the modal popup). */
function useEscape(ref, onClose, always = false) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (!always && !ref.current?.contains(document.activeElement)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref, onClose, always]);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps Tab / Shift+Tab inside the popup and returns the focus where it was when it closes. Starts
 * on the first text box with a mouse; on touch screens on the dialog itself (focusing the email box
 * would bring the keyboard up over the form).
 */
function useFocusTrap(ref, active) {
  useEffect(() => {
    if (!active) return undefined;
    const root = ref.current;
    if (!root) return undefined;
    const before = document.activeElement;
    const items = () => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    const t = setTimeout(() => {
      if (root.contains(document.activeElement)) return;
      let coarse = false;
      try {
        coarse = window.matchMedia("(pointer: coarse)").matches;
      } catch {
        // old browser: treat as a mouse
      }
      const first = coarse ? null : items().find((el) => el.tagName === "INPUT" && el.type !== "checkbox");
      (first || root).focus({ preventScroll: true });
    }, 60);
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const current = document.activeElement;
      const inside = root.contains(current);
      if (e.shiftKey && (current === first || current === root || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      if (before && before !== document.body && typeof before.focus === "function" && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [ref, active]);
}

/** The page does not scroll behind the popup (html has scrollbar-gutter: stable, so nothing shifts). */
function useScrollLock() {
  useEffect(() => {
    const body = document.body;
    const before = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      // Only undo our own lock: something else may have changed it since.
      if (body.style.overflow === "hidden") body.style.overflow = before;
    };
  }, []);
}

// ── the three frames ────────────────────────────────────────────────────────────────────────────

function TopBar({ form, preview = false, onClose, onSubmitted }) {
  const ref = useRef(null);
  const entered = useEntered();
  useEscape(ref, onClose);
  return (
    <div
      ref={ref}
      role="region"
      aria-label={formTitle(form)}
      data-entered={entered ? "true" : "false"}
      className="relative grid grid-rows-[0fr] data-[entered=true]:grid-rows-[1fr] transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none"
    >
      <div className="min-h-0 overflow-hidden">
        <SignupFormView form={form} placement="topbar" preview={preview} onClose={onClose} onSubmitted={onSubmitted} />
      </div>
    </div>
  );
}

function SlideIn({ form, preview = false, onClose, onSubmitted }) {
  const ref = useRef(null);
  const entered = useEntered();
  useEscape(ref, onClose);
  const blocks = usesBlocks(form);
  const html = usesHtml(form);
  const maxWidth = blocks ? normalizeFormDesign(form.blocks?.design).maxWidth : 380;
  const radius = blocks || html || form.visual?.style?.corners === "square" ? 0 : 16;
  const view = <SignupFormView form={form} placement="slidein" preview={preview} onClose={onClose} onSubmitted={onSubmitted} fit={!html} />;
  return (
    // Left and right edges with a max width and margin-left auto: full width on phones, in the corner on wider screens.
    <div
      ref={ref}
      role="dialog"
      aria-label={formTitle(form)}
      data-entered={entered ? "true" : "false"}
      className={`fixed z-[90] ml-auto [--pf-gap:0.75rem] sm:[--pf-gap:1rem] transition duration-300 ease-out motion-reduce:transition-none data-[entered=false]:opacity-0 data-[entered=false]:translate-y-6 ${blocks ? "" : "shadow-[0_20px_50px_-15px_rgba(0,0,0,0.4)]"}`}
      style={{
        left: "calc(var(--pf-gap) + env(safe-area-inset-left, 0px))",
        right: "calc(var(--pf-gap) + env(safe-area-inset-right, 0px))",
        bottom: "calc(var(--pf-gap) + env(safe-area-inset-bottom, 0px))",
        maxWidth,
        borderRadius: radius,
      }}
    >
      {html ? (
        <div className="overflow-y-auto overscroll-contain" style={{ maxHeight: FIT_MAX_HEIGHT }}>
          {view}
        </div>
      ) : (
        view
      )}
    </div>
  );
}

function PopupDialog({ form, preview = false, onClose, onSubmitted }) {
  const ref = useRef(null);
  const entered = useEntered();
  useFocusTrap(ref, true);
  useScrollLock();
  useEscape(ref, onClose, true);
  const blocks = usesBlocks(form);
  const html = usesHtml(form);
  const design = blocks ? normalizeFormDesign(form.blocks?.design) : null;
  const wide = !blocks && !html && form.visual?.image && form.visual?.imagePosition === "left";
  const radius = form.visual?.style?.corners === "square" ? 0 : 16;
  const shadow = "shadow-[0_25px_60px_-15px_rgba(0,0,0,0.35)]";
  const view = <SignupFormView form={form} placement="popup" preview={preview} onClose={onClose} onSubmitted={onSubmitted} fit={!html} />;
  const state = entered ? "true" : "false";
  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        data-entered={state}
        className="fixed inset-0 z-[99990] backdrop-blur-sm cursor-pointer transition-opacity duration-300 motion-reduce:transition-none data-[entered=false]:opacity-0"
        style={{ background: blocks ? hexToRgba(design.backdropColor, design.backdropOpacity / 100) : "rgba(0,0,0,0.65)" }}
      />
      <div
        className="fixed inset-0 z-[99991] flex items-center justify-center pointer-events-none [--pf-gap:0.75rem] sm:[--pf-gap:1rem]"
        style={{
          padding:
            "calc(var(--pf-gap) + env(safe-area-inset-top, 0px)) calc(var(--pf-gap) + env(safe-area-inset-right, 0px)) calc(var(--pf-gap) + env(safe-area-inset-bottom, 0px)) calc(var(--pf-gap) + env(safe-area-inset-left, 0px))",
        }}
      >
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={formTitle(form)}
          tabIndex={-1}
          data-entered={state}
          className={`pointer-events-auto w-full outline-none transition duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none data-[entered=false]:opacity-0 data-[entered=false]:scale-95 data-[entered=false]:translate-y-3 ${blocks ? "" : wide ? "max-w-[780px]" : "max-w-[460px]"}`}
        >
          {html ? (
            // The admin's own markup: scroll the whole of it inside the screen.
            <div className={`overflow-y-auto overscroll-contain ${shadow}`} style={{ maxHeight: FIT_MAX_HEIGHT, borderRadius: radius }}>
              {view}
            </div>
          ) : blocks ? (
            view
          ) : (
            <div className={shadow} style={{ borderRadius: radius }}>
              {view}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function FormOverlay(props) {
  if (props.form.type === "topbar") return <TopBar {...props} />;
  if (props.form.type === "slidein") return <SlideIn {...props} />;
  return <PopupDialog {...props} />;
}

// ── hosts ───────────────────────────────────────────────────────────────────────────────────────

const noop = () => {};

function PreviewHost() {
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data?.type === "pf-preview-form" && e.data.form) {
        setForm(e.data.form);
        setOpen(true);
      }
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "pf-preview-ready" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  if (!form || !open) return null;
  if (CLOSABLE_TYPES.includes(form.type)) return <FormOverlay form={form} preview onClose={close} onSubmitted={noop} />;
  // Footer columns and page sections are placed by the admin: show them in a panel at the bottom.
  return (
    <div className="fixed z-[99985] bottom-3 inset-x-3 max-w-[720px] mx-auto shadow-[0_20px_50px_-15px_rgba(0,0,0,0.4)]" style={{ background: (form.contentMode === "blocks" ? form.blocks?.design?.background : form.visual?.style?.background) || "#fff" }}>
      <p className="m-0 px-4 pt-3 text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: (form.contentMode === "blocks" ? form.blocks?.design?.textColor : form.visual?.style?.textColor) || "#171717", opacity: 0.6 }}>
        Preview: {form.type === "footer" ? "footer column" : "page section"}
      </p>
      <div className="p-4">
        <SignupFormView form={form} placement={form.type} preview />
      </div>
    </div>
  );
}

const NOTHING_OPEN = Object.freeze({ path: null, overlay: null, topbar: null });

function LiveHost({ forms }) {
  const pathname = usePathname();
  // Cached for the visit; LiveHost renders nothing on the first paint, so reading storage here is safe.
  const [serverCtx, setServerCtx] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(readSession(CTX_KEY) || "null");
    } catch {
      return null;
    }
  });
  // What is open, for which page: a form opened on one page never shows on the next. The ref is the
  // same value for timers and listeners (which run outside rendering).
  const [opened, setOpened] = useState(NOTHING_OPEN);
  const openedRef = useRef(NOTHING_OPEN);
  const active = opened.path === pathname ? opened : NOTHING_OPEN;
  const pageKey = useRef(0);
  const countedPath = useRef(null);
  const closeTimers = useRef([]);

  const needsCtx = useMemo(() => needsServerContext(forms), [forms]);

  const commit = useCallback((next) => {
    openedRef.current = next;
    setOpened(next);
  }, []);

  // Country / signed-in opt-in, once per visit and only when a form's rules use them.
  useEffect(() => {
    if (!needsCtx || serverCtx) return;
    let alive = true;
    fetch("/api/signup-forms/context", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { country: "", customerOptedIn: false }))
      .catch(() => ({ country: "", customerOptedIn: false }))
      .then((ctx) => {
        if (!alive) return;
        writeSession(CTX_KEY, JSON.stringify(ctx));
        setServerCtx(ctx);
      });
    return () => {
      alive = false;
    };
  }, [needsCtx, serverCtx]);

  /** Opens `form` in `slot` on `path` unless that slot is taken; a view is counted only when it really shows. */
  const show = useCallback(
    (path, slot, form) => {
      const cur = openedRef.current.path === path ? openedRef.current : { path, overlay: null, topbar: null };
      if (cur[slot]) return false;
      commit({ ...cur, [slot]: form });
      markShown(form._id);
      trackView(form._id);
      return true;
    },
    [commit]
  );

  const close = useCallback(
    (slot) => {
      const cur = openedRef.current;
      const f = cur[slot];
      if (!f) return;
      rememberForm(f._id, { closedAt: Date.now() });
      commit({ ...cur, [slot]: null });
    },
    [commit]
  );

  // Pick and arm the forms for this page.
  useEffect(() => {
    if (!forms.length) return undefined;
    if (needsCtx && !serverCtx) return undefined;
    pageKey.current += 1;
    const key = pageKey.current;
    const offs = [];

    // A page view counts once per page (not again when the site data refreshes).
    let pv = Number(readSession(PAGEVIEWS_KEY)) || 0;
    if (countedPath.current !== pathname) {
      countedPath.current = pathname;
      pv += 1;
      writeSession(PAGEVIEWS_KEY, String(pv));
      resetViewTracking();
    }
    const facts = visitFacts();
    const ctx = {
      pathname,
      device: deviceFromWidth(window.innerWidth),
      returning: facts.returning,
      subscribed: facts.subscribed,
      utm: facts.utm,
      customerOptedIn: Boolean(serverCtx?.customerOptedIn),
      country: serverCtx?.country || "",
      now: Date.now(),
    };
    // A #join link is an explicit request: only signing up stops it from opening.
    const memoryOf = (f) => {
      const m = formMemory(f._id);
      return f.rules?.trigger?.type === "click" ? { submitted: m.submitted } : m;
    };
    const picked = pickFormsForPage(forms, ctx, memoryOf);

    const arm = (slot, form) => {
      const t = form.rules?.trigger || {};
      let retry = 0;
      offs.push(() => clearTimeout(retry));
      const open = () => {
        if (key !== pageKey.current) return;
        const cur = openedRef.current;
        if (cur.path === pathname && cur[slot]) return;
        if (slot === "overlay" && shopperBusy(form.type)) {
          retry = setTimeout(open, 1000);
          return;
        }
        show(pathname, slot, form);
      };
      if (t.type === "scroll") {
        const onScroll = () => {
          const doc = document.documentElement;
          const max = Math.max(1, doc.scrollHeight - window.innerHeight);
          if ((window.scrollY / max) * 100 >= (Number(t.scrollPercent) || 50)) {
            window.removeEventListener("scroll", onScroll);
            open();
          }
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        offs.push(() => window.removeEventListener("scroll", onScroll));
      } else if (t.type === "exit") {
        if (ctx.device !== "desktop") return;
        const onOut = (e) => {
          if (!e.relatedTarget && e.clientY <= 0) {
            document.removeEventListener("mouseout", onOut);
            open();
          }
        };
        document.addEventListener("mouseout", onOut);
        offs.push(() => document.removeEventListener("mouseout", onOut));
      } else if (t.type === "pageviews") {
        if (pv >= (Number(t.pageViews) || 2)) {
          const id = setTimeout(open, 1000);
          offs.push(() => clearTimeout(id));
        }
      } else if (t.type !== "click") {
        const id = setTimeout(open, Math.max(0, Number(t.delaySeconds) || 0) * 1000);
        offs.push(() => clearTimeout(id));
      }
    };
    if (picked.overlay) arm("overlay", picked.overlay);
    if (picked.topbar) arm("topbar", picked.topbar);

    // "#join" links open the highest-priority click-triggered popup or slide-in.
    if (picked.clickOnly.length) {
      const onClick = (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab / window
        const a = e.target?.closest?.("a[href]");
        if (!a) return;
        const href = a.getAttribute("href") || "";
        if (!/#join$/i.test(href)) return;
        e.preventDefault();
        show(pathname, "overlay", picked.clickOnly[0]);
      };
      document.addEventListener("click", onClick);
      offs.push(() => document.removeEventListener("click", onClick));
    }
    return () => offs.forEach((off) => off());
  }, [pathname, forms, needsCtx, serverCtx, show]);

  // Auto-close after a sign-up, when the form says so.
  const submitted = useCallback(
    (slot, f) => {
      const secs = Number(f?.afterSignup?.success?.autoCloseSeconds) || 0;
      if (!f || secs <= 0) return;
      const id = setTimeout(() => {
        const cur = openedRef.current;
        if (cur[slot]?._id === f._id) commit({ ...cur, [slot]: null });
      }, secs * 1000);
      closeTimers.current.push(id);
    },
    [commit]
  );
  useEffect(() => {
    const ids = closeTimers.current;
    return () => ids.forEach((id) => clearTimeout(id));
  }, []);

  const closeOverlay = useCallback(() => close("overlay"), [close]);
  const closeTopbar = useCallback(() => close("topbar"), [close]);
  const overlay = active.overlay;
  const topbar = active.topbar;
  const overlayDone = useCallback(() => submitted("overlay", overlay), [submitted, overlay]);
  const topbarDone = useCallback(() => submitted("topbar", topbar), [submitted, topbar]);

  return (
    <>
      {topbar && <TopBar key={`t-${topbar._id}`} form={topbar} onClose={closeTopbar} onSubmitted={topbarDone} />}
      {overlay && <FormOverlay key={`o-${overlay._id}`} form={overlay} onClose={closeOverlay} onSubmitted={overlayDone} />}
    </>
  );
}

export default function SignupFormsHost() {
  const site = useSiteData();
  const forms = useMemo(() => (Array.isArray(site?._signupForms) ? site._signupForms : []).filter((f) => CLOSABLE_TYPES.includes(f.type)), [site]);
  // Both hosts render nothing on the first paint, so reading the URL here cannot cause a hydration mismatch.
  const [preview] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return new URLSearchParams(window.location.search).get("pf_preview") === "1" && window.parent !== window;
    } catch {
      return false;
    }
  });
  if (preview) return <PreviewHost />;
  return <LiveHost forms={forms} />;
}
