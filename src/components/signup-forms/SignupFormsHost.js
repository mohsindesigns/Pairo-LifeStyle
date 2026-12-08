"use client";

// Opens the storefront's popup, slide-in and top-bar sign-up forms (Email Marketing › Sign-up
// forms). Mounted where the old single site popup was (LayoutWrapper). On every page it picks at
// most one popup or slide-in (highest priority wins) and one top bar whose display rules allow
// this page and visitor, then arms their trigger (delay, scroll, exit intent, page views, #join
// links). In the admin's "Preview on site" iframe (?pf_preview=1) it instead shows the form the
// editor sends, straight away, without counting views or submitting anything.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSiteData } from "@/context/SiteContext";
import { NEWSLETTER_SUBSCRIBED_KEY } from "@/lib/popupNewsletter";
import { CLOSABLE_TYPES } from "@/lib/signupForms/defaults";
import { normalizeFormDesign } from "@/lib/signupForms/blocks";
import { deviceFromWidth, needsServerContext, pickFormsForPage, utmFromSearch } from "@/lib/signupForms/rules";
import SignupFormView from "./SignupFormView";
import { formMemory, markShown, rememberForm, resetViewTracking, trackView } from "./memory";

const VISITOR_KEY = "pf_visitor_since";
const SESSION_KEY = "pf_session";
const RETURNING_KEY = "pf_returning";
const PAGEVIEWS_KEY = "pf_pageviews";
const UTM_KEY = "pf_utm";
const CTX_KEY = "pf_ctx";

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

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab / Shift+Tab inside the popup while it is open, and starts on its first control. */
function useFocusTrap(ref, active) {
  useEffect(() => {
    if (!active) return undefined;
    const root = ref.current;
    if (!root) return undefined;
    const before = document.activeElement;
    const items = () => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    const t = setTimeout(() => {
      const list = items();
      const first = list.find((el) => el.tagName === "INPUT") || list[0];
      if (first && !root.contains(document.activeElement)) first.focus({ preventScroll: true });
    }, 60);
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      if (before && typeof before.focus === "function" && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [ref, active]);
}

function Overlay({ form, onClose, onSubmitted, preview = false }) {
  const [shown, setShown] = useState(false);
  const isPopup = form.type === "popup";
  const blocks = form.contentMode === "blocks" && form.kind !== "announcement";
  const design = blocks ? normalizeFormDesign(form.blocks?.design) : null;
  const dialogRef = useRef(null);
  useFocusTrap(dialogRef, isPopup);
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(r);
  }, []);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    if (!isPopup) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [isPopup]);

  const wide = form.contentMode !== "html" && form.visual?.image && form.visual?.imagePosition === "left";
  if (form.type === "topbar") {
    return (
      <div role="region" aria-label={form.name || "Sign up"} className="fixed top-0 inset-x-0 z-[99980] shadow-md transition-transform duration-300" style={{ transform: shown ? "translateY(0)" : "translateY(-100%)" }}>
        <SignupFormView form={form} placement="topbar" preview={preview} onClose={onClose} onSubmitted={onSubmitted} />
      </div>
    );
  }
  if (form.type === "slidein") {
    return (
      <div
        role="dialog"
        aria-label={form.name || "Sign up"}
        className={`fixed z-[99985] bottom-3 right-3 left-3 sm:left-auto transition-all duration-300 ${blocks ? "" : "sm:w-[380px] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.4)]"}`}
        style={{ opacity: shown ? 1 : 0, transform: shown ? "translateY(0)" : "translateY(24px)", ...(blocks ? { width: `min(${design.maxWidth}px, calc(100vw - 1.5rem))` } : {}) }}
      >
        <SignupFormView form={form} placement="slidein" preview={preview} onClose={onClose} onSubmitted={onSubmitted} fit={blocks} />
      </div>
    );
  }
  return (
    <>
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 z-[99990] backdrop-blur-sm transition-opacity duration-300 cursor-pointer ${blocks ? "" : "bg-black/65"}`}
        style={{ opacity: shown ? 1 : 0, ...(blocks ? { background: hexToRgba(design.backdropColor, design.backdropOpacity / 100) } : {}) }}
      />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={form.name || "Sign up"} className="fixed inset-0 z-[99991] flex items-center justify-center p-3 sm:p-4 pointer-events-none">
        {blocks ? (
          // Drag & drop forms size themselves (max width, two panels, close button) and scroll inside.
          <div
            className="pointer-events-auto w-full"
            style={{
              opacity: shown ? 1 : 0,
              transform: shown ? "scale(1) translateY(0)" : "scale(0.95) translateY(12px)",
              transition: "opacity 0.35s ease, transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
          >
            <SignupFormView form={form} placement="popup" preview={preview} onClose={onClose} onSubmitted={onSubmitted} fit />
          </div>
        ) : (
        <div
          className={`pointer-events-auto w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto shadow-[0_25px_60px_-15px_rgba(0,0,0,0.35)] ${wide ? "max-w-[780px]" : "max-w-[460px]"}`}
          style={{
            opacity: shown ? 1 : 0,
            transform: shown ? "scale(1) translateY(0)" : "scale(0.95) translateY(12px)",
            transition: "opacity 0.35s ease, transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)",
            borderRadius: form.visual?.style?.corners === "square" ? 0 : 16,
          }}
        >
          <SignupFormView form={form} placement="popup" preview={preview} onClose={onClose} onSubmitted={onSubmitted} />
        </div>
        )}
      </div>
    </>
  );
}

function hexToRgba(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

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
  if (!form || !open) return null;
  if (CLOSABLE_TYPES.includes(form.type)) return <Overlay form={form} preview onClose={() => setOpen(false)} onSubmitted={() => {}} />;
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
  // What is open, for which page: a form opened on one page never shows on the next.
  const [opened, setActive] = useState({ path: null, overlay: null, topbar: null });
  const active = opened.path === pathname ? opened : { path: pathname, overlay: null, topbar: null };
  const timers = useRef([]);
  const pageKey = useRef(0);

  const needsCtx = useMemo(() => needsServerContext(forms), [forms]);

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

  const show = useCallback((path, slot, form) => {
    setActive((cur) => {
      const page = cur.path === path ? cur : { path, overlay: null, topbar: null };
      return page[slot] ? page : { ...page, [slot]: form };
    });
    markShown(form._id);
    trackView(form._id);
  }, []);

  const close = useCallback((slot) => {
    setActive((cur) => {
      const f = cur[slot];
      if (f) rememberForm(f._id, { closedAt: Date.now() });
      return { ...cur, [slot]: null };
    });
  }, []);

  // Pick and arm the forms for this page.
  useEffect(() => {
    if (!forms.length) return;
    if (needsCtx && !serverCtx) return;
    pageKey.current += 1;
    const key = pageKey.current;
    resetViewTracking();
    timers.current.forEach((off) => off());
    timers.current = [];

    const pv = (Number(readSession(PAGEVIEWS_KEY)) || 0) + 1;
    writeSession(PAGEVIEWS_KEY, String(pv));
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
    const picked = pickFormsForPage(forms, ctx, (f) => formMemory(f._id));

    const arm = (slot, form) => {
      const t = form.rules?.trigger || {};
      const open = () => key === pageKey.current && show(pathname, slot, form);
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
        timers.current.push(() => window.removeEventListener("scroll", onScroll));
      } else if (t.type === "exit") {
        if (ctx.device !== "desktop") return;
        const onOut = (e) => {
          if (!e.relatedTarget && e.clientY <= 0) {
            document.removeEventListener("mouseout", onOut);
            open();
          }
        };
        document.addEventListener("mouseout", onOut);
        timers.current.push(() => document.removeEventListener("mouseout", onOut));
      } else if (t.type === "pageviews") {
        if (pv >= (Number(t.pageViews) || 2)) {
          const id = setTimeout(open, 1000);
          timers.current.push(() => clearTimeout(id));
        }
      } else if (t.type !== "click") {
        const id = setTimeout(open, Math.max(0, Number(t.delaySeconds) || 0) * 1000);
        timers.current.push(() => clearTimeout(id));
      }
    };
    if (picked.overlay) arm("overlay", picked.overlay);
    if (picked.topbar) arm("topbar", picked.topbar);

    // "#join" links open the highest-priority click-triggered popup or slide-in.
    if (picked.clickOnly.length) {
      const onClick = (e) => {
        const a = e.target?.closest?.("a[href]");
        if (!a) return;
        const href = a.getAttribute("href") || "";
        if (!/#join$/i.test(href)) return;
        e.preventDefault();
        show(pathname, "overlay", picked.clickOnly[0]);
      };
      document.addEventListener("click", onClick);
      timers.current.push(() => document.removeEventListener("click", onClick));
    }
    return () => {
      timers.current.forEach((off) => off());
      timers.current = [];
    };
  }, [pathname, forms, needsCtx, serverCtx, show]);

  // Auto-close after a sign-up, when the form says so.
  const submitted = useCallback((slot, f) => {
    const secs = Number(f?.afterSignup?.success?.autoCloseSeconds) || 0;
    if (f && secs > 0) setTimeout(() => setActive((cur) => (cur[slot]?._id === f._id ? { ...cur, [slot]: null } : cur)), secs * 1000);
  }, []);

  return (
    <>
      {active.topbar && <Overlay key={`t-${active.topbar._id}`} form={active.topbar} onClose={() => close("topbar")} onSubmitted={() => submitted("topbar", active.topbar)} />}
      {active.overlay && <Overlay key={`o-${active.overlay._id}`} form={active.overlay} onClose={() => close("overlay")} onSubmitted={() => submitted("overlay", active.overlay)} />}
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
