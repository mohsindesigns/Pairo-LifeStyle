"use client";

// Read-only email preview: the HTML in a fully sandboxed iframe, scaled to the container width.
//   <EmailPreviewFrame html={html} frameWidth={680} height={360} />      (thumbnail, cropped)
//   <EmailPreviewFrame html={html} frameWidth={375} autoHeight />         (full email, no scaling)
// Usable by campaigns / automations to show a template or a sent email.

import { useEffect, useRef, useState } from "react";
import "./builder.css";

export default function EmailPreviewFrame({ html, frameWidth = 680, height = 360, autoHeight = false, title = "Email preview", className = "", style }) {
  const boxRef = useRef(null);
  const frameRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(800);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0].contentRect.width);
      setWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = width ? Math.min(1, width / frameWidth) : 0;
  const shown = Boolean(html) && scale > 0;

  // autoHeight needs to read the document, so that mode keeps same-origin access (scripts stay off).
  // The iframe only exists once the box has a width, so measuring waits for it (and its load event,
  // and late images, below).
  const measure = () => {
    const doc = frameRef.current?.contentDocument;
    if (autoHeight && doc?.body) setContentHeight(Math.max(200, doc.documentElement.scrollHeight));
  };
  const measureRef = useRef(measure);
  useEffect(() => {
    measureRef.current = measure;
  });
  useEffect(() => {
    if (!autoHeight || !shown) return undefined;
    const run = () => measureRef.current();
    const t = setTimeout(run, 400);
    const t2 = setTimeout(run, 1500);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [autoHeight, html, shown, frameWidth]);

  const boxHeight = autoHeight ? contentHeight * (scale || 1) : height;
  return (
    <div ref={boxRef} className={`eb-thumb ${className}`} style={{ height: boxHeight, ...style }}>
      {shown && (
        <iframe
          ref={frameRef}
          title={title}
          srcDoc={html}
          sandbox={autoHeight ? "allow-same-origin" : ""}
          loading={autoHeight ? undefined : "lazy"}
          tabIndex={-1}
          aria-hidden={autoHeight ? undefined : true}
          onLoad={() => {
            measure();
            // Images and the web font arriving after the document loaded change its height too.
            const doc = frameRef.current?.contentDocument;
            doc?.querySelectorAll("img").forEach((img) => {
              if (!img.complete) img.addEventListener("load", () => measureRef.current(), { once: true });
            });
            doc?.fonts?.addEventListener?.("loadingdone", () => measureRef.current());
          }}
          style={{ width: frameWidth, height: autoHeight ? contentHeight : height / scale, transform: `scale(${scale})` }}
        />
      )}
    </div>
  );
}
