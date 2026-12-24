"use client";

// Edit order screen: the "Undertaking for DHL" box. Lists the order's items by the name the customs invoice gives them,
// ticks the ones whose product materials DHL asks about (artificial fur, leather…), and makes the signed letter as a
// PDF on the letterhead (Settings › Shipping › DHL Express › Undertaking): preview, download or print, inside the app.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Postbox } from "@/components/admin/ui";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { downloadUrl, openPreview, printUrl } from "@/components/ui/preview-panel";
import { materialText } from "@/lib/customsMaterials";

const SETTINGS_HREF = "/admin/settings/shipping/dhl#dhl-undertaking";
const AMBER = { background: "#fcf0e3", color: "#8a4b00", padding: "1px 8px", borderRadius: 10, fontSize: 12, whiteSpace: "nowrap" };

export default function DhlUndertakingBox({ order }) {
  const orderId = order?._id;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null); // Set of line indexes, once loaded
  const [signatory, setSignatory] = useState("");

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    fetch(`/api/admin/orders/${orderId}/undertaking`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) { setError(body.error || "The undertaking details could not be loaded."); return; }
        setData(body);
        setPicked(new Set(body.lines.filter((l) => l.needed).map((l) => l.index)));
        setSignatory(body.signatories.length ? "0" : "");
      })
      .catch(() => live && setError("The undertaking details could not be loaded."));
    return () => { live = false; };
    // The lines only change when items are refunded or edited, which reloads the order.
  }, [orderId, order?.updatedAt]);

  const chosen = useMemo(() => (data?.lines || []).filter((l) => picked?.has(l.index)), [data, picked]);
  const needed = (data?.lines || []).filter((l) => l.needed).length;

  if (error) return <Postbox title="Undertaking for DHL"><p className="wp-muted" style={{ margin: 0 }}>{error}</p></Postbox>;
  if (!data || !data.enabled || data.lines.length === 0) return null;

  const query = `lines=${chosen.map((l) => l.index).join(",")}&signatory=${encodeURIComponent(signatory)}`;
  const pdfUrl = `/api/admin/orders/${orderId}/undertaking/pdf?${query}`;
  const filename = `DHL-undertaking-${String(order.orderNumber || orderId).replace(/[^A-Za-z0-9_-]/g, "")}.pdf`;

  const toggle = (index) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });

  // Notes on the order who made the letter; a failed note never blocks the letter itself.
  const record = (how) => {
    fetch(`/api/admin/orders/${orderId}/undertaking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: chosen.map((l) => l.index), signatory, how }),
    }).catch(() => {});
  };

  const run = async (how) => {
    if (chosen.length === 0) { toast.error("Tick at least one item for the letter."); return; }
    if (how === "preview") { openPreview({ url: pdfUrl, title: "Undertaking for DHL" }); return; }
    if (how === "print") { printUrl(pdfUrl); record("print"); return; }
    await downloadUrl(`${pdfUrl}&download=1`, filename);
    record("download");
  };

  return (
    <Postbox
      title="Undertaking for DHL"
      aside={needed > 0 ? <span style={AMBER}>Needed: {needed} item{needed === 1 ? "" : "s"}</span> : <span className="wp-muted wp-small">Not needed</span>}
    >
      <p className="wp-muted" style={{ margin: "0 0 10px" }}>
        {needed > 0
          ? "These items are made with materials DHL asks you to vouch for. Tick what goes on the letter."
          : "No item lists a material DHL asks about (Product › Customs › Materials). Tick items to make a letter anyway."}
      </p>

      <fieldset style={{ border: 0, margin: "0 0 12px", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <legend className="wp-strong" style={{ padding: 0, marginBottom: 6 }}>Items</legend>
        {data.lines.map((l) => (
          <label key={l.index} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 10px", border: "1px solid #dcdcde", borderRadius: 3, cursor: "pointer", minHeight: 44, boxSizing: "border-box" }}>
            <input type="checkbox" className="wp-check" checked={!!picked?.has(l.index)} onChange={() => toggle(l.index)} style={{ marginTop: 3 }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span className="wp-strong">{l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span>
              {l.storeName !== l.name && <span className="wp-muted wp-small">Store name: {l.storeName}</span>}
              <span className="wp-muted wp-small">
                {l.materials.length ? l.materials.map(materialText).join("; ") : "No materials listed on the product"}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="wp-frow" style={{ marginBottom: 12 }}>
        <label htmlFor="undertaking-signatory" className="wp-flabel">Signed by</label>
        <ThemedSelect id="undertaking-signatory" className="wp-select" value={signatory} onChange={(e) => setSignatory(e.target.value)}>
          <option value="">Blank: sign by hand</option>
          {data.signatories.map((s) => <option key={s.index} value={String(s.index)}>{s.name}{s.title ? ` · ${s.title}` : ""}</option>)}
        </ThemedSelect>
        <p className="wp-hint">
          {data.useSignatureImages ? "The signature and stamp images print on the letter." : "Print it, then sign and stamp by hand."}{" "}
          <Link href={SETTINGS_HREF} className="wp-link">Letter settings</Link>
        </p>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="wp-btn wp-btn-primary" disabled={chosen.length === 0} onClick={() => run("download")}>Download PDF</button>
        <button type="button" className="wp-btn" disabled={chosen.length === 0} onClick={() => run("preview")}>Preview</button>
        <button type="button" className="wp-btn" disabled={chosen.length === 0} onClick={() => run("print")}>Print</button>
      </div>
      {!data.hasLiveWaybill && (
        <p className="wp-muted wp-small" style={{ margin: "10px 0 0" }}>No live DHL label yet, so the waybill line stays blank.</p>
      )}
    </Postbox>
  );
}
