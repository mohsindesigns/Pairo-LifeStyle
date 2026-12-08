"use client";

// The email builder's canvas: the real email HTML (same renderer as the send) in an iframe, under
// the shared canvas shell (selection overlay, drop line, scaling), with the inbox line on top.

import CanvasShell, { IframeSurface } from "./CanvasShell";
import { applySampleMerge } from "./email-html";

export const FRAME_WIDTH = { desktop: 680, mobile: 375 };

export default function BuilderCanvas({ kit, html, device, subject, preheader, storeName, baseUrl, ready, ...shell }) {
  const frameWidth = FRAME_WIDTH[device] || FRAME_WIDTH.desktop;
  const subjectShown = applySampleMerge(subject || "", { base: baseUrl, storeName, attr: false });
  const preShown = applySampleMerge(preheader || "", { base: baseUrl, storeName, attr: false });
  return (
    <CanvasShell
      {...shell}
      kit={kit}
      device={device}
      frameWidth={frameWidth}
      ariaLabel="Email preview. Click a block to edit it; Alt+Arrow keys move the selected block."
      header={(scale) => <Inbox width={frameWidth * scale} storeName={storeName} subjectShown={subjectShown} preShown={preShown} />}
      footer={
        !ready && (
          <p className="eb-hint" style={{ marginTop: 12 }} role="status">
            Loading products and journal posts…
          </p>
        )
      }
      renderSurface={(s) => <IframeSurface html={html} {...s} />}
    />
  );
}

function Inbox({ width, storeName, subjectShown, preShown }) {
  return (
    <div className="eb-inbox" style={{ maxWidth: width }}>
      <span className="eb-inbox-avatar" aria-hidden="true">
        {String(storeName || "PAIRO Lifestyle").trim().charAt(0).toUpperCase()}
      </span>
      <div className="eb-inbox-line1">
        <span className="eb-inbox-from">{storeName || "PAIRO Lifestyle"}</span>
        {subjectShown ? <span className="eb-inbox-subject">{subjectShown}</span> : <span className="eb-inbox-empty">No subject yet</span>}
      </div>
      <div className="eb-inbox-pre">{preShown || "Add preview text: it shows after the subject in most inboxes."}</div>
    </div>
  );
}
