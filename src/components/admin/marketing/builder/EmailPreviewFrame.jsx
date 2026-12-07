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

  // autoHeight needs to read the document, so that mode keeps same-origin access (scripts stay off).
  useEffect(() => {
    if (!autoHeight) return undefined;
    const frame = frameRef.current;
    if (!frame) return undefined;
    const measure = () => {
      const doc = frame.contentDocument;
      if (doc?.body) setContentHeight(Math.max(200, doc.documentElement.scrollHeight));
    };
    frame.addEventListener("load", measure);
    const t = setTimeout(measure, 400);
    const t2 = setTimeout(measure, 1500);
    return () => {
      frame.removeEventListener("load", measure);
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [autoHeight, html]);

  const scale = width ? Math.min(1, width / frameWidth) : 0;
  const boxHeight = autoHeight ? contentHeight * (scale || 1) : height;
  return (
    <div ref={boxRef} className={`eb-thumb ${className}`} style={{ height: boxHeight, ...style }}>
      {html && scale > 0 && (
        <iframe
          ref={frameRef}
          title={title}
          srcDoc={html}
          sandbox={autoHeight ? "allow-same-origin" : ""}
          loading="lazy"
          tabIndex={-1}
          aria-hidden={autoHeight ? undefined : true}
          style={{ width: frameWidth, height: autoHeight ? contentHeight : height / scale, transform: `scale(${scale})` }}
        />
      )}
    </div>
  );
}
