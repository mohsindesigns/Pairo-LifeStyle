"use client";

// "Preview on site": the storefront page in an in-admin panel (same-origin iframe, ?pf_preview=1).
// The page's sign-up host asks for the form and this panel sends the editor's current (unsaved)
// version, so drafts and changes can be checked before saving. Display rules are not applied.

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/admin/marketing/ui";

export default function SitePreviewPanel({ form, onClose }) {
  const firstPath = form.rules?.pages?.mode === "include" && form.rules.pages.paths?.[0] && !form.rules.pages.paths[0].includes("*") ? form.rules.pages.paths[0] : "/";
  const [path, setPath] = useState(firstPath);
  const [src, setSrc] = useState(`${firstPath}?pf_preview=1`);
  const [device, setDevice] = useState("desktop");
  const frame = useRef(null);
  const closeRef = useRef(null);
  const formRef = useRef(form);

  // A dialog: focus moves into it, and back to what had it (the "Preview on site" button) after.
  useEffect(() => {
    const before = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (before && typeof before.focus === "function" && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const send = useCallback(() => {
    const win = frame.current?.contentWindow;
    if (win) win.postMessage({ type: "pf-preview-form", form: formRef.current }, window.location.origin);
  }, []);

  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "pf-preview-ready") send();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  useEffect(() => {
    send();
  }, [form, send]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const go = (e) => {
    e.preventDefault();
    let p = path.trim() || "/";
    if (!p.startsWith("/")) p = `/${p}`;
    p = p.replace(/\*+$/, "");
    setSrc(`${p}${p.includes("?") ? "&" : "?"}pf_preview=1`);
  };

  return (
    <div className="mkfo-site" role="dialog" aria-modal="true" aria-label="Preview on site" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mkfo-site-box">
        <div className="mkfo-site-bar">
          <h2>Preview on site</h2>
          <form onSubmit={go} className="mk-row" style={{ flex: "1 1 260px" }}>
            <label htmlFor="pf-site-path" className="mk-sr-only">Page to preview</label>
            <input id="pf-site-path" className="mk-input mk-input--sm" style={{ flex: 1, minWidth: 0 }} value={path} onChange={(e) => setPath(e.target.value)} placeholder="/" />
            <Button size="sm" type="submit">Go</Button>
          </form>
          <span className="mk-seg" role="group" aria-label="Preview width">
            {[["desktop", "Desktop"], ["mobile", "Mobile"]].map(([id, t]) => (
              <button key={id} type="button" className="mk-seg-btn" aria-pressed={device === id} onClick={() => setDevice(id)}>
                {t}
              </button>
            ))}
          </span>
          <Button size="sm" onClick={send}>Show again</Button>
          <button ref={closeRef} type="button" className="mk-iconbtn" aria-label="Close preview" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="mkfo-site-stage">
          <iframe ref={frame} title="Storefront preview" src={src} style={{ maxWidth: device === "mobile" ? 390 : "100%" }} />
        </div>
      </div>
    </div>
  );
}
