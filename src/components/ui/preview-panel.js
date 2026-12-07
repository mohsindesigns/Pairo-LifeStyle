"use client";

/**
 * The app's own preview panel: use it instead of target="_blank" / window.open() for anything the
 * app itself serves (storefront pages, products, blog posts, admin screens, PDFs and receipts from
 * our API, uploaded images and videos).
 *
 *   import { openPreview, PreviewLink } from "@/components/ui/preview-panel";
 *   <PreviewLink href={`/blog/${slug}`} title="Blog post" className="wp-link">View</PreviewLink>
 *   <button onClick={() => openPreview({ url: `/${slug}`, title: "Page preview" })}>Preview</button>
 *
 * A large side panel over the current screen with a title, the address, reload and close
 * (Escape / backdrop also close; focus is trapped and returned). Our own pages and files load in an
 * iframe; images and videos (from any host, e.g. Cloudinary) are shown directly. A page on another
 * site cannot be framed (CSP / X-Frame-Options), so the panel says so and offers the external link;
 * call sites should use <OffsiteLink> for those instead.
 *
 * PreviewLink keeps a real href, so Cmd/Ctrl/Shift/middle-click still do what the browser does
 * for a link (the user's own choice); a plain click opens the panel.
 *
 * printUrl(url) prints one of our documents (an invoice, a PDF) from a hidden iframe without
 * leaving the page or opening a tab.
 */

import { useEffect, useId, useRef, useState } from "react";
import "./app-dialog.css";
import { layerVariant, lockScroll, mountLayer, trapTab } from "./app-layer";

const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)(\?|#|$)/i;
const VIDEO_RE = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;
// Files a browser cannot show from another host inside the panel (CSP frame-src is 'self'): these
// download instead.
const FILE_RE = /\.(pdf|ai|eps|psd|zip|rar|7z|docx?|xlsx?|pptx?|csv|txt|glb|gltf|tiff?)(\?|#|$)/i;

function absolute(url) {
  try {
    return new URL(url, window.location.href);
  } catch {
    return null;
  }
}

/** "frame" (our own origin), "image", "video", "download" (a document file on another host) or
 *  "external" (another site's page). */
export function previewKind(url, { origin = typeof window !== "undefined" ? window.location.origin : "", kind } = {}) {
  if (kind) return kind;
  let u;
  try {
    u = new URL(url, origin || "http://localhost");
  } catch {
    return "external";
  }
  const path = u.pathname;
  if (IMAGE_RE.test(path) || /\/image\/upload\//.test(path) || u.hostname === "api.qrserver.com") return "image";
  if (VIDEO_RE.test(path) || /\/video\/upload\//.test(path)) return "video";
  if (u.protocol === "data:" || u.protocol === "blob:") return "frame";
  if (!origin || u.origin === origin) return "frame";
  if (FILE_RE.test(path) || /\/raw\/upload\//.test(path)) return "download";
  return "external";
}

function displayAddress(url) {
  const u = absolute(url);
  if (!u) return url;
  return u.origin === window.location.origin ? `${u.pathname}${u.search}${u.hash}` : u.href;
}

function PreviewView({ url, title, kind, variant, onClose }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const [loading, setLoading] = useState(kind === "frame");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const restore = document.activeElement;
    const unlock = lockScroll();
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      unlock();
      if (restore && typeof restore.focus === "function" && document.contains(restore)) restore.focus({ preventScroll: true });
    };
  }, []);

  const address = displayAddress(url);
  const heading = title || "Preview";
  return (
    <div className="app-layer app-layer--preview" data-variant={variant}>
      <div className="app-layer__backdrop" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        className="app-preview"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          trapTab(e, panelRef.current);
        }}
      >
        <div className="app-preview__head">
          <h2 id={titleId} className="app-preview__title">
            {heading}
          </h2>
          <div className="app-preview__address" title={address}>
            <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden="true" focusable="false" style={{ flex: "none" }}>
              <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M2.5 10h15M10 2.5c2.2 2.4 2.2 12.6 0 15M10 2.5c-2.2 2.4-2.2 12.6 0 15" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
            <span>{address}</span>
          </div>
          <div className="app-preview__actions">
            {kind === "frame" && (
              <button
                type="button"
                className="app-btn app-btn--icon"
                aria-label="Reload"
                title="Reload"
                onClick={() => {
                  setLoading(true);
                  setNonce((n) => n + 1);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            <button ref={closeRef} type="button" className="app-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="app-preview__stage">
          {kind === "frame" && (
            <>
              <iframe
                key={nonce}
                className="app-preview__frame"
                src={url}
                title={heading}
                onLoad={() => setLoading(false)}
              />
              {loading && <div className="app-preview__loading">Loading…</div>}
            </>
          )}
          {kind === "image" && (
            <div className="app-preview__media">
              {/* eslint-disable-next-line @next/next/no-img-element -- any host, unknown size */}
              <img src={url} alt={heading} />
            </div>
          )}
          {kind === "video" && (
            <div className="app-preview__media">
              <video src={url} controls playsInline />
            </div>
          )}
          {kind === "external" && (
            <div className="app-preview__media" style={{ flexDirection: "column", gap: 12, textAlign: "center" }}>
              <p style={{ margin: 0, maxWidth: 420, fontSize: 14, lineHeight: 1.5 }}>
                This page is on another website, which does not allow itself to be shown inside the dashboard.
              </p>
              {/* External site that refuses framing: the one place the panel hands off to a new tab. */}
              <a className="app-btn app-btn--primary" href={url} target="_blank" rel="noopener noreferrer" onClick={onClose}>
                Open {absolute(url)?.hostname || "site"}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

let closeCurrent = null;

/** Opens the preview panel. kind: "frame" | "image" | "video" | "download" | "external" (default:
 *  from the URL). A "download" never opens the panel: the file is saved instead. */
export function openPreview({ url, title, kind, filename } = {}) {
  if (typeof document === "undefined" || !url) return;
  const resolved = previewKind(url, { kind });
  if (resolved === "download") {
    downloadUrl(url, filename);
    return;
  }
  closeCurrent?.();
  const variant = layerVariant();
  closeCurrent = mountLayer((unmount) => (
    <PreviewView
      url={url}
      title={title}
      kind={resolved}
      variant={variant}
      onClose={() => {
        unmount();
        closeCurrent = null;
      }}
    />
  ));
}

/** True for a plain primary click (no modifier): the one the app takes over. */
export function isPlainClick(e) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/** An <a> that opens its href in the preview panel (or downloads it, for a document file on
 *  another host). Same props as <a>, plus title (panel heading), kind and filename. */
export function PreviewLink({ href, title, kind, filename, onClick, children, ...rest }) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (!isPlainClick(e)) return;
        e.preventDefault();
        openPreview({ url: href, title, kind, filename });
      }}
    >
      {children}
    </a>
  );
}

/** Prints one of our own documents from a hidden iframe (no new tab, no navigation). */
export function printUrl(url) {
  if (typeof document === "undefined" || !url) return;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  frame.src = url;
  frame.onload = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } finally {
      setTimeout(() => frame.remove(), 60000);
    }
  };
  document.body.appendChild(frame);
}

/** Saves a file without leaving the page. Same-origin URLs use <a download>; files on another host
 *  (Cloudinary, which allows CORS) are fetched into a blob first, because browsers ignore the
 *  download attribute across origins. If that fails the file opens through the browser instead. */
export async function downloadUrl(url, filename) {
  if (typeof document === "undefined" || !url) return;
  const u = absolute(url);
  const name = filename || decodeURIComponent((u?.pathname || "").split("/").pop() || "download");
  const save = (href) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  if (!u || u.origin === window.location.origin) {
    save(url);
    return;
  }
  try {
    const res = await fetch(u.href, { mode: "cors", credentials: "omit" });
    if (!res.ok) throw new Error(String(res.status));
    const blobUrl = URL.createObjectURL(await res.blob());
    save(blobUrl);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
  } catch {
    // The host refused a cross-origin fetch: hand the file to the browser in its own tab.
    window.open(u.href, "_blank", "noopener,noreferrer");
  }
}
