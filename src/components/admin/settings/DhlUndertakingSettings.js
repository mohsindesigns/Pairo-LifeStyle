"use client";

// Settings › Shipping › DHL Express › Undertaking: the letterhead, wording and signatories of the undertaking letter
// the Edit order screen makes for DHL (src/lib/undertaking.js). Saved on its own, through
// /api/admin/shipping/dhl/undertaking, so it never mixes with the DHL connection form.

import { useEffect, useState } from "react";
import { Loader2, Save, Plus, Trash2 } from "lucide-react";
import { toast } from "react-hot-toast";
import MediaPicker from "@/components/admin/MediaPicker";

const inp = "wp-input";
const MAX_SIGNATORIES = 5;

function Row({ label, htmlFor, hint, children }) {
  return (
    <div className="wp-frow">
      {htmlFor ? <label className="wp-flabel" htmlFor={htmlFor}>{label}</label> : <span className="wp-flabel">{label}</span>}
      <div className="min-w-0" style={{ flex: "1 1 320px", maxWidth: 620 }}>{children}</div>
      {hint && <p className="wp-hint">{hint}</p>}
    </div>
  );
}

function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className="inline-flex items-center min-h-[40px] bg-transparent border-0 p-0 cursor-pointer">
      <span className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${on ? "bg-[#2271b1]" : "bg-[#8c8f94]"}`}>
        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
      </span>
    </button>
  );
}

const toForm = (s) => ({
  ...s,
  letterhead: { ...s.letterhead },
  materialClauses: { ...s.materialClauses },
  generalPointsText: (s.generalPoints || []).join("\n"),
  signatories: (s.signatories || []).map((x) => ({ ...x })),
});

const toPayload = (f) => ({
  enabled: f.enabled,
  letterhead: f.letterhead,
  addressee: f.addressee,
  intro: f.intro,
  materialClauses: f.materialClauses,
  generalPoints: f.generalPointsText.split("\n").map((l) => l.trim()).filter(Boolean),
  signatories: f.signatories.filter((s) => s.name.trim() || s.title.trim() || s.signatureUrl),
  useSignatureImages: f.useSignatureImages,
  stampUrl: f.stampUrl,
});

export default function DhlUndertakingSettings() {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState("");
  const [materials, setMaterials] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = (body) => {
    const f = toForm(body.settings);
    setForm(f);
    setSaved(JSON.stringify(toPayload(f)));
    setMaterials(body.materials || []);
  };

  useEffect(() => {
    fetch("/api/admin/shipping/dhl/undertaking", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "The undertaking settings could not be loaded.");
        load(body);
      })
      .catch((e) => setError(e.message));
  }, []);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setHead = (key, value) => setForm((f) => ({ ...f, letterhead: { ...f.letterhead, [key]: value } }));
  const setClause = (code, value) => setForm((f) => ({ ...f, materialClauses: { ...f.materialClauses, [code]: value } }));
  const setSig = (i, key, value) => setForm((f) => ({ ...f, signatories: f.signatories.map((s, j) => (j === i ? { ...s, [key]: value } : s)) }));

  const dirty = form && JSON.stringify(toPayload(form)) !== saved;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/shipping/dhl/undertaking", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(form)),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "The undertaking settings could not be saved.");
      load(body);
      toast.success("Undertaking settings saved.");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="dhl-undertaking" className="wp-postbox" aria-labelledby="dhl-undertaking-title" style={{ scrollMarginTop: 56 }}>
      <div className="wp-postbox-head"><h2 id="dhl-undertaking-title">Undertaking letter</h2></div>
      <div className="wp-inside">
        {error ? <p className="wp-muted" style={{ margin: 0 }}>{error}</p> : !form ? (
          <p className="wp-muted flex items-center gap-2" style={{ margin: 0 }}><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Loading…</p>
        ) : (
          <>
            <p className="wp-muted" style={{ marginTop: 0 }}>
              The signed letter DHL asks for when goods contain artificial fur, leather, down or similar. Staff make it from
              the order&rsquo;s Undertaking box. Which items need one comes from each product&rsquo;s Customs › Materials; items are
              named as on the customs invoice.
            </p>

            <Row label="Undertaking box on orders" hint="Off hides the box on the Edit order screen.">
              <Switch on={form.enabled} onChange={(v) => set({ enabled: v })} label="Show the undertaking box on orders" />
            </Row>

            <h3 className="wp-strong" style={{ fontSize: 14, margin: "18px 0 6px" }}>Letterhead</h3>
            <Row label="Company" htmlFor="ut-company" hint="The letter is written by this company (We, …).">
              <input id="ut-company" className={inp} maxLength={100} value={form.letterhead.companyName} onChange={(e) => setHead("companyName", e.target.value)} />
            </Row>
            <Row label="Address" htmlFor="ut-address" hint="Printed in the footer, under the navy bar.">
              <input id="ut-address" className={inp} maxLength={160} value={form.letterhead.address} onChange={(e) => setHead("address", e.target.value)} />
            </Row>
            <Row label="Phone" htmlFor="ut-phone">
              <input id="ut-phone" className={inp} maxLength={40} value={form.letterhead.phone} onChange={(e) => setHead("phone", e.target.value)} />
            </Row>
            <Row label="Email" htmlFor="ut-email">
              <input id="ut-email" type="email" className={inp} maxLength={100} value={form.letterhead.email} onChange={(e) => setHead("email", e.target.value)} />
            </Row>
            <Row label="Logo" hint="Empty uses the Farman Traders logo. PNG or JPG, shown centred at the top.">
              <MediaPicker value={form.letterhead.logoUrl} onChange={(url) => setHead("logoUrl", url || "")} />
            </Row>

            <h3 className="wp-strong" style={{ fontSize: 14, margin: "18px 0 6px" }}>Wording</h3>
            <Row label="Addressed to" htmlFor="ut-to">
              <input id="ut-to" className={inp} maxLength={120} value={form.addressee} onChange={(e) => set({ addressee: e.target.value })} />
            </Row>
            <Row label="Opening paragraph" htmlFor="ut-intro" hint="{company} becomes the company name.">
              <textarea id="ut-intro" className={inp} rows={3} maxLength={600} value={form.intro} onChange={(e) => set({ intro: e.target.value })} />
            </Row>
            {materials.map((m) => (
              <Row key={m.code} label={m.label} htmlFor={`ut-m-${m.code}`} hint="Printed only when an item on the letter has this material.">
                <textarea id={`ut-m-${m.code}`} className={inp} rows={2} maxLength={400} value={form.materialClauses[m.code] || ""} placeholder={m.clause}
                  onChange={(e) => setClause(m.code, e.target.value)} />
              </Row>
            ))}
            <Row label="Points on every letter" htmlFor="ut-points" hint="One per line, numbered after the material points.">
              <textarea id="ut-points" className={inp} rows={5} value={form.generalPointsText} onChange={(e) => set({ generalPointsText: e.target.value })} />
            </Row>

            <h3 className="wp-strong" style={{ fontSize: 14, margin: "18px 0 6px" }}>Signing</h3>
            <Row label="Print signature and stamp" hint="Off: the letter leaves a line to sign and blank space to stamp by hand. On: prints the images below.">
              <Switch on={form.useSignatureImages} onChange={(v) => set({ useSignatureImages: v })} label="Print the signature and stamp images" />
            </Row>
            <Row label="People who sign">
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {form.signatories.map((s, i) => (
                  <div key={i} style={{ border: "1px solid #dcdcde", padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input aria-label={`Signatory ${i + 1} name`} placeholder="Name" className={inp} style={{ flex: "1 1 160px" }} maxLength={80} value={s.name} onChange={(e) => setSig(i, "name", e.target.value)} />
                      <input aria-label={`Signatory ${i + 1} title`} placeholder="Title, e.g. Shipping Manager" className={inp} style={{ flex: "1 1 160px" }} maxLength={80} value={s.title} onChange={(e) => setSig(i, "title", e.target.value)} />
                      <button type="button" className="wp-btn" aria-label={`Remove signatory ${i + 1}`} onClick={() => set({ signatories: form.signatories.filter((_, j) => j !== i) })}>
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    {form.useSignatureImages && (
                      <MediaPicker label="Signature image" value={s.signatureUrl} onChange={(url) => setSig(i, "signatureUrl", url || "")} />
                    )}
                  </div>
                ))}
                {form.signatories.length < MAX_SIGNATORIES && (
                  <button type="button" className="wp-btn" style={{ alignSelf: "flex-start" }}
                    onClick={() => set({ signatories: [...form.signatories, { name: "", title: "", signatureUrl: "" }] })}>
                    <Plus className="w-4 h-4" aria-hidden="true" />Add a person
                  </button>
                )}
              </div>
            </Row>
            {form.useSignatureImages && (
              <Row label="Company stamp" hint="A PNG with a plain background works best.">
                <MediaPicker value={form.stampUrl} onChange={(url) => set({ stampUrl: url || "" })} />
              </Row>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
              <button type="button" className="wp-btn wp-btn-primary" disabled={!dirty || saving} onClick={save}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
                {saving ? "Saving…" : "Save undertaking settings"}
              </button>
              <span className={dirty ? "wp-strong wp-small" : "wp-muted wp-small"}>{dirty ? "Unsaved changes." : "All changes saved."}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
