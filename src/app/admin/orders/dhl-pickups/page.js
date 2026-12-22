"use client";

// Orders › DHL Pickups: book one DHL courier pickup for the day's labels, change or cancel booked pickups, and see which
// ones DHL collected (src/lib/dhl/pickupTracking.js).
// API: /api/admin/orders/dhl-pickups (labels waiting for a pickup, recent pickups, book / change / cancel).

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "react-hot-toast";
import { Loader2, Truck } from "lucide-react";
import { Page, PageHeader, Postbox, Notice, formatDate } from "@/components/admin/ui";
import RequirePermission from "@/components/admin/RequirePermission";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import DhlPickupFields, { pickupFormFrom, pickupWhen, pickupProgress } from "@/components/admin/orders/DhlPickupFields";
import { pickupFormError } from "@/lib/dhl/pickup";

const API = "/api/admin/orders/dhl-pickups";
const MAX_LABELS = 50;
const SETTINGS_HREF = "/admin/settings/shipping/dhl";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function post(body) {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.success, data };
}

function TestBadge() {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color: "#996800", background: "#fcf9e8", border: "1px solid #dba617", borderRadius: 3, padding: "1px 6px" }}>
      TEST
    </span>
  );
}

export default function DhlPickupsPage() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null); // { id, form }
  const [showCancelled, setShowCancelled] = useState(false);

  const load = useCallback(async ({ keepForm = false } = {}) => {
    try {
      const res = await fetch(API, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "The DHL pickups could not be loaded.");
      setData(json);
      setLoadError("");
      setSelected(new Set(json.labels.slice(0, MAX_LABELS).map((l) => l.orderId)));
      if (!keepForm) setForm(pickupFormFrom(json.defaults, json.today));
    } catch (e) {
      setLoadError(e.message || "The DHL pickups could not be loaded.");
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => load());
  }, [load]);

  const labels = useMemo(() => data?.labels || [], [data]);
  const pickups = useMemo(() => (data?.pickups || []).filter((p) => showCancelled || p.status !== "cancelled"), [data, showCancelled]);
  const cancelledCount = (data?.pickups || []).filter((p) => p.status === "cancelled").length;
  const isTest = data && data.environment !== "production";
  const chosen = labels.filter((l) => selected.has(l.orderId));
  const parcels = chosen.reduce((n, l) => n + (l.parcels || 1), 0);

  const toggle = (orderId) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  const allChosen = labels.length > 0 && chosen.length === Math.min(labels.length, MAX_LABELS);
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(labels.slice(0, MAX_LABELS).map((l) => l.orderId)));

  const book = async () => {
    const problem = !chosen.length
      ? "Tick at least one label."
      : chosen.length > MAX_LABELS
        ? `Book at most ${MAX_LABELS} labels in one pickup.`
        : pickupFormError(form, data.today);
    if (problem) return toast.error(problem);
    setBusy("book");
    try {
      const { ok, data: res } = await post({ action: "book", orderIds: chosen.map((l) => l.orderId), ...form });
      if (!ok) return toast.error(res.error || "DHL could not book the pickup.");
      toast.success(`DHL pickup ${res.pickup.confirmationNumber} booked for ${plural(chosen.length, "label")}.`);
      if (res.pickup.warnings?.length) res.pickup.warnings.forEach((w) => toast(w, { icon: "⚠️" }));
      await load({ keepForm: true });
    } catch {
      toast.error("DHL could not be reached. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const saveChange = async () => {
    const problem = pickupFormError(editing.form, data.today);
    if (problem) return toast.error(problem);
    setBusy(`change:${editing.id}`);
    try {
      const { ok, data: res } = await post({ action: "change", pickupId: editing.id, ...editing.form });
      if (!ok) return toast.error(res.error || "DHL could not change the pickup.");
      toast.success(`DHL pickup ${res.pickup.confirmationNumber} changed.`);
      setEditing(null);
      await load({ keepForm: true });
    } catch {
      toast.error("DHL could not be reached. Please try again.");
    } finally {
      setBusy("");
    }
  };

  const cancel = async (p) => {
    const confirmed = await confirmDialog({
      title: "Cancel this DHL pickup?",
      message: `DHL won't come ${pickupWhen(p)} for ${plural(p.shipments.length, "label")}. The labels stay valid: you can book another pickup for them.`,
      confirmLabel: "Cancel pickup",
      danger: true,
    });
    if (!confirmed) return;
    setBusy(`cancel:${p.id}`);
    try {
      const { ok, data: res } = await post({ action: "cancel", pickupId: p.id, reason: "Not needed" });
      if (!ok) return toast.error(res.error || "DHL could not cancel the pickup.");
      toast.success(`DHL pickup ${p.confirmationNumber} cancelled.`);
      await load({ keepForm: true });
    } catch {
      toast.error("DHL could not be reached. Please try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <RequirePermission permission="orders.view">
      <Page>
        <PageHeader title="DHL Pickups" aside={isTest ? <TestBadge /> : null} />

        {loadError && <Notice type="error">{loadError}</Notice>}
        {!data && !loadError && (
          <p className="wp-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Loading…</p>
        )}

        {data && !data.enabled && (
          <Notice type="warning">
            DHL Express is off. Turn it on in <Link href={SETTINGS_HREF}>Settings › Shipping › DHL Express</Link> to book pickups.
          </Notice>
        )}
        {data && isTest && (
          <Notice type="info">
            DHL is in test mode: pickups booked here are test bookings and no courier comes. Labels made in test mode are listed only
            while test mode is on.
          </Notice>
        )}

        {data && (
          <>
            <Postbox
              id="dhl-day-pickup"
              title="Labels waiting for a pickup"
              aside={<span className="wp-muted wp-hide-sm">Labels from the last 14 days that no pickup is booked for or has collected</span>}
            >
              {labels.length === 0 ? (
                <p className="wp-muted" style={{ margin: 0 }}>
                  No labels are waiting. Make a label in an order&rsquo;s DHL box, then book one pickup for all of them here.
                </p>
              ) : (
                <>
                  <div style={{ overflowX: "auto", marginBottom: 14 }}>
                    <table className="wp-list-table">
                      <thead>
                        <tr>
                          <th scope="col" style={{ width: 36 }}>
                            <input type="checkbox" aria-label="Choose all labels" checked={allChosen} onChange={toggleAll} />
                          </th>
                          <th scope="col">Order</th>
                          <th scope="col">Tracking number</th>
                          <th scope="col" className="wp-hide-sm">Ship to</th>
                          <th scope="col" className="wp-num" style={{ textAlign: "right" }}>Parcels</th>
                          <th scope="col" className="wp-hide-sm">Label made</th>
                        </tr>
                      </thead>
                      <tbody>
                        {labels.map((l) => (
                          <tr key={l.orderId}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Include order ${l.orderNumber || l.orderId}`}
                                checked={selected.has(l.orderId)}
                                onChange={() => toggle(l.orderId)}
                              />
                            </td>
                            <td><Link href={`/admin/orders/${l.orderId}`}>#{l.orderNumber || l.orderId.slice(-6)}</Link></td>
                            <td><code>{l.trackingNumber}</code></td>
                            <td className="wp-hide-sm">{[l.customer, l.destination].filter(Boolean).join(" · ")}</td>
                            <td className="wp-num" style={{ textAlign: "right" }}>{l.parcels}</td>
                            <td className="wp-hide-sm">{formatDate(l.createdAt, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {form && (
                    <DhlPickupFields idPrefix="day-pickup" value={form} onChange={setForm} today={data.today} disabled={!!busy || !data.enabled} />
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 14 }}>
                    <button type="button" className="wp-btn wp-btn-primary" disabled={!!busy || !data.enabled || !chosen.length} onClick={book}>
                      {busy === "book" ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Truck className="w-4 h-4" aria-hidden="true" />}
                      {busy === "book" ? "Booking…" : `Book one pickup for ${plural(chosen.length, "label")}`}
                    </button>
                    {chosen.length > 0 && <span className="wp-muted">{plural(parcels, "parcel")} in all</span>}
                    <span className="wp-muted">
                      Defaults from <Link href={SETTINGS_HREF}>Settings › Shipping › DHL Express</Link>.
                    </span>
                  </div>
                </>
              )}
            </Postbox>

            <Postbox
              id="dhl-pickups"
              title="Pickups"
              aside={
                cancelledCount > 0 ? (
                  <button type="button" className="wp-link" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => setShowCancelled((v) => !v)}>
                    {showCancelled ? "Hide cancelled" : `Show cancelled (${cancelledCount})`}
                  </button>
                ) : null
              }
            >
              {pickups.length === 0 ? (
                <p className="wp-muted" style={{ margin: 0 }}>No pickups yet.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
                  {pickups.map((p) => {
                    const cancelled = p.status === "cancelled";
                    const progress = pickupProgress(p);
                    const isEditing = editing?.id === p.id;
                    return (
                      <li key={p.id} style={{ border: "1px solid #dcdcde", borderRadius: 4, padding: 12, opacity: cancelled ? 0.65 : 1 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                          <strong>{pickupWhen(p)}</strong>
                          <span className="wp-muted">#{p.confirmationNumber}</span>
                          {p.environment !== "production" && <TestBadge />}
                          {cancelled && <span style={{ color: "#b32d2e", fontWeight: 600 }}>Cancelled</span>}
                          {progress.collected && <span style={{ color: "#1f7a4d", fontWeight: 600 }}>Collected</span>}
                          {progress.warning && <span style={{ color: "#b32d2e", fontWeight: 600 }}>{progress.locked ? "Parcels missing a scan" : "No scan yet"}</span>}
                          <span style={{ flex: 1 }} />
                          {!cancelled && !progress.locked && !isEditing && (
                            <>
                              <button
                                type="button"
                                className="wp-btn"
                                disabled={!!busy}
                                onClick={() => setEditing({ id: p.id, form: { ...pickupFormFrom(p, p.date < data.today ? data.today : p.date), instructions: p.instructions || "" } })}
                              >
                                Change
                              </button>
                              <button type="button" className="wp-btn" style={{ borderColor: "#b32d2e", color: "#b32d2e" }} disabled={!!busy} onClick={() => cancel(p)}>
                                {busy === `cancel:${p.id}` ? "Cancelling…" : "Cancel pickup"}
                              </button>
                            </>
                          )}
                        </div>
                        <p className="wp-muted" style={{ margin: "6px 0 0" }}>
                          {plural(p.shipments.length, "label")}:{" "}
                          {p.shipments.map((s, i) => (
                            <span key={`${s.orderId}-${s.trackingNumber}`}>
                              {i > 0 && ", "}
                              <Link href={`/admin/orders/${s.orderId}`}>#{s.orderNumber || s.trackingNumber}</Link>
                            </span>
                          ))}
                          {p.bookedBy ? ` · booked by ${p.bookedBy}` : ""}
                          {p.readyByTime ? ` · DHL: ready by ${p.readyByTime}` : ""}
                          {p.instructions ? ` · note: ${p.instructions}` : ""}
                          {cancelled && p.cancelReason ? ` · ${p.cancelReason}` : ""}
                        </p>
                        {progress.note && <p style={{ margin: "4px 0 0" }}>{progress.note}</p>}
                        {progress.warning && <p role="alert" style={{ margin: "4px 0 0", color: "#b32d2e" }}>{progress.warning}</p>}
                        {!cancelled && !progress.collected && p.lastCheckedAt && (
                          <p className="wp-muted" style={{ margin: "4px 0 0" }}>
                            DHL last checked {formatDate(p.lastCheckedAt, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        )}
                        {(p.warnings || []).map((w, i) => (
                          <p key={i} style={{ margin: "4px 0 0", color: "#996800" }}>{w}</p>
                        ))}
                        {isEditing && (
                          <div style={{ marginTop: 12 }}>
                            <DhlPickupFields
                              idPrefix={`edit-${p.id}`}
                              value={editing.form}
                              onChange={(f) => setEditing((e) => ({ ...e, form: f }))}
                              today={data.today}
                              disabled={!!busy}
                            />
                            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                              <button type="button" className="wp-btn wp-btn-primary" disabled={!!busy} onClick={saveChange}>
                                {busy === `change:${p.id}` ? "Saving…" : "Save changes"}
                              </button>
                              <button type="button" className="wp-btn" disabled={!!busy} onClick={() => setEditing(null)}>Keep as it is</button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Postbox>
          </>
        )}
      </Page>
    </RequirePermission>
  );
}
