"use client";

// Rendered-email preview: desktop / mobile toggle, sandboxed iframe that grows to its content.
import { useCallback, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { EmptyState, Notice, Skeleton } from "@/components/admin/marketing/ui";
import { previewDoc } from "./utils";

export function DeviceToggle({ value, onChange }) {
  return (
    <div className="mkc-seg" role="group" aria-label="Preview size">
      <button type="button" className="mkc-seg-btn" aria-pressed={value === "desktop"} onClick={() => onChange("desktop")}>
        <Monitor aria-hidden="true" /> Desktop
      </button>
      <button type="button" className="mkc-seg-btn" aria-pressed={value === "mobile"} onClick={() => onChange("mobile")}>
        <Smartphone aria-hidden="true" /> Mobile
      </button>
    </div>
  );
}

export default function EmailPreview({ html, loading, error, device = "desktop", title = "Email preview", minHeight = 420 }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(minHeight);

  const fit = useCallback(() => {
    const doc = ref.current?.contentDocument;
    if (!doc?.body) return;
    const h = Math.max(doc.documentElement?.scrollHeight || 0, doc.body.scrollHeight || 0);
    if (h > 0) setHeight(Math.min(Math.max(h, 200), 6000));
  }, []);

  const onLoad = useCallback(() => {
    fit();
    const doc = ref.current?.contentDocument;
    // images load after the document: refit as they arrive
    doc?.querySelectorAll("img").forEach((img) => {
      if (!img.complete) img.addEventListener("load", fit, { once: true });
    });
  }, [fit]);

  if (error) return <Notice tone="danger" title="The preview could not be rendered">{error}</Notice>;
  if (loading && !html) {
    return (
      <div className="mkc-stage" data-device={device}>
        <div style={{ width: "100%", maxWidth: device === "mobile" ? 375 : 680, display: "grid", gap: 10, background: "#fff", padding: 24, borderRadius: 8 }}>
          <Skeleton height={28} width="40%" />
          <Skeleton height={160} />
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
          <Skeleton height={36} width="35%" />
        </div>
      </div>
    );
  }
  if (!html) return <EmptyState compact title="Nothing to preview yet" body="Add content in the Content step to see the email here." />;
  return (
    <div className="mkc-stage" data-device={device} aria-busy={loading || undefined}>
      <iframe
        ref={ref}
        title={title}
        className="mkc-frame"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={previewDoc(html)}
        onLoad={onLoad}
        style={{ height }}
      />
    </div>
  );
}
