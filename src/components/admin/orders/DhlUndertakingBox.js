"use client";

// Edit order screen: the "Undertaking for DHL" box. Lists the order's items by the name the customs invoice gives them,
// ticks the ones whose product materials DHL asks about (artificial fur, leather…), and makes the signed letter as a
// PDF on the letterhead (Settings › Shipping › DHL Express › Undertaking): preview, download or print, inside the app.
// "Edit wording" changes an item's name or material text on this order's letter only (saved on the order, so every
// reprint matches); the product is left as it is.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Postbox } from "@/components/admin/ui";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { downloadUrl, openPreview, printUrl } from "@/components/ui/preview-panel";

const SETTINGS_HREF = "/admin/settings/shipping/dhl#dhl-undertaking";
const AMBER = { background: "#fcf0e3", color: "#8a4b00", padding: "1px 8px", borderRadius: 10, fontSize: 12, whiteSpace: "nowrap" };
const BLUE = { background: "#e7f1fa", color: "#135e96", padding: "0 7px", borderRadius: 10, fontSize: 11, whiteSpace: "nowrap" };
const LINK_BTN = { background: "none", border: 0, padding: 0, cursor: "pointer" };
const CARD = { display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 10px", border: "1px solid #dcdcde", borderRadius: 3, boxSizing: "border-box" };

/** The box's data from /api/admin/orders/[id]/undertaking (throws with the server's message). */
async function fetchBox(orderId) {
  const res = await fetch(`/api/admin/orders/${orderId}/undertaking`, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "The undertaking details could not be loaded.");
  return body;
}

export default function DhlUndertakingBox({ order }) {
  const orderId = order?._id;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null); // Set of line indexes, once loaded
  const [signatory, setSignatory] = useState("");
  const [draft, setDraft] = useState(null); // { [index]: { name, declared } } while editing the wording
  const [saving, setSaving] = useState(false);

  const applyBody = useCallback((body, keepChoices) => {
    setData(body);
    if (!keepChoices) {
      setPicked(new Set(body.lines.filter((l) => l.needed).map((l) => l.index)));
      setSignatory(body.signatories.length ? "0" : "");
    }
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    fetchBox(orderId)
      .then((body) => live && applyBody(body, false))
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
    // The lines only change when items are refunded or edited, which reloads the order.
  }, [orderId, order?.updatedAt, applyBody]);

  const chosen = useMemo(() => (data?.lines || []).filter((l) => picked?.has(l.index)), [data, picked]);
  const needed = (data?.lines || []).filter((l) => l.needed).length;

  if (error) return <Postbox title="Undertaking for DHL"><p className="wp-muted" style={{ margin: 0 }}>{error}</p></Postbox>;
  if (!data || !data.enabled || data.lines.length === 0) return null;

  const query = `lines=${chosen.map((l) => l.index).join(",")}&signatory=${encodeURIComponent(signatory)}`;
  const pdfUrl = `/api/admin/orders/${orderId}/undertaking/pdf?${query}`;
  const filename = `DHL-undertaking-${String(order.orderNumber || orderId).replace(/[^A-Za-z0-9_-]/g, "")}.pdf`;
  const editing = draft !== null;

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

  const startEditing = () => setDraft(Object.fromEntries(data.lines.map((l) => [l.index, { name: l.name, declared: l.declared }])));
  const setField = (index, key, value) => setDraft((d) => ({ ...d, [index]: { ...d[index], [key]: value } }));
  const resetLine = (l) => setDraft((d) => ({ ...d, [l.index]: { name: l.productName, declared: l.productDeclared } }));

  const saveEdits = async () => {
    for (const l of data.lines) {
      if (!draft[l.index].name.trim()) { toast.error("An item name can't be empty. Use “Use product wording” to go back to the product's."); return; }
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/undertaking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit", edits: data.lines.map((l) => ({ index: l.index, ...draft[l.index] })) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "The changes could not be saved.");
      applyBody(await fetchBox(orderId), true);
      setDraft(null);
      toast.success("Saved for this order. Download the letter again to print the new wording.");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const editedCount = data.lines.filter((l) => l.edited).length;

  return (
    <Postbox
      title="Undertaking for DHL"
      aside={needed > 0 ? <span style={AMBER}>Needed: {needed} item{needed === 1 ? "" : "s"}</span> : <span className="wp-muted wp-small">Not needed</span>}
    >
      <p className="wp-muted" style={{ margin: "0 0 10px" }}>
        {editing
          ? "Change what this order's letter says. The product stays as it is; “Use product wording” goes back to it."
          : needed > 0
            ? "These items are made with materials DHL asks you to vouch for. Tick what goes on the letter."
            : "No item lists a material DHL asks about (Product › Customs › Materials). Tick items to make a letter anyway."}
      </p>

      <fieldset style={{ border: 0, margin: "0 0 12px", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <legend className="wp-strong" style={{ padding: 0, marginBottom: 6, display: "flex", gap: 8, alignItems: "center", width: "100%" }}>
          Items
          {!editing && data.canEdit && (
            <button type="button" className="wp-link" style={{ ...LINK_BTN, marginLeft: "auto", fontWeight: 400 }} onClick={startEditing}>Edit wording</button>
          )}
        </legend>

        {data.lines.map((l) => editing ? (
          <div key={l.index} style={{ ...CARD, flexDirection: "column", gap: 6 }}>
            <span className="wp-muted wp-small">Store name: {l.storeName}{l.quantity > 1 ? ` × ${l.quantity}` : ""}</span>
            <label className="wp-small wp-strong" htmlFor={`ut-name-${l.index}`}>Item name on the letter</label>
            <input id={`ut-name-${l.index}`} className="wp-input" maxLength={200} value={draft[l.index].name} onChange={(e) => setField(l.index, "name", e.target.value)} />
            <label className="wp-small wp-strong" htmlFor={`ut-decl-${l.index}`}>Material declared</label>
            <textarea id={`ut-decl-${l.index}`} className="wp-input" rows={2} maxLength={300} value={draft[l.index].declared} onChange={(e) => setField(l.index, "declared", e.target.value)} />
            {(draft[l.index].name !== l.productName || draft[l.index].declared !== l.productDeclared) && (
              <button type="button" className="wp-link wp-small" style={{ ...LINK_BTN, alignSelf: "flex-start" }} onClick={() => resetLine(l)}>Use product wording</button>
            )}
          </div>
        ) : (
          <label key={l.index} style={{ ...CARD, cursor: "pointer", minHeight: 44 }}>
            <input type="checkbox" className="wp-check" checked={!!picked?.has(l.index)} onChange={() => toggle(l.index)} style={{ marginTop: 3 }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span className="wp-strong">
                {l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ""}
                {l.edited && <> <span style={BLUE}>Edited for this order</span></>}
              </span>
              {l.storeName !== l.name && <span className="wp-muted wp-small">Store name: {l.storeName}</span>}
              <span className="wp-muted wp-small">{l.declared}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {editing ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="wp-btn wp-btn-primary" disabled={saving} onClick={saveEdits}>{saving ? "Saving…" : "Save for this order"}</button>
          <button type="button" className="wp-btn" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
        </div>
      ) : (
        <>
          {editedCount > 0 && data.editedBy && (
            <p className="wp-muted wp-small" style={{ margin: "0 0 10px" }}>
              Wording changed for this order by {data.editedBy.name || "staff"} on {new Date(data.editedBy.at).toLocaleDateString()}.
            </p>
          )}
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
        </>
      )}
    </Postbox>
  );
}
