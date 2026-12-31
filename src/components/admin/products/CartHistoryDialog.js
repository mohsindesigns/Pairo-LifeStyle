"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatDate, formatMoney, timeAgo, Skeleton } from "@/components/admin/ui";
import { useStoreCurrency } from "@/lib/useStoreCurrency";

const when = (d) => formatDate(d, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

function Tile({ label, value, hint }) {
  return (
    <div style={{ border: "1px solid var(--wp-border-2, #dcdcde)", padding: "10px 12px", minWidth: 0 }}>
      <div className="wp-muted wp-small">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.25 }}>{value}</div>
      {hint && <div className="wp-muted wp-small">{hint}</div>}
    </div>
  );
}

function Breakdown({ title, rows, total }) {
  if (!rows?.length) return null;
  return (
    <div style={{ minWidth: 0 }}>
      <div className="wp-strong" style={{ marginBottom: 6 }}>{title}</div>
      {rows.slice(0, 6).map((r) => (
        <div key={r.label} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center", marginBottom: 4 }}>
          <div style={{ minWidth: 0 }}>
            <div className="wp-small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</div>
            <div style={{ height: 4, background: "#f0f0f1", marginTop: 2 }}>
              <div style={{ height: 4, width: `${Math.max(4, (r.count / total) * 100)}%`, background: "#2271b1" }} />
            </div>
          </div>
          <span className="wp-small" style={{ fontVariantNumeric: "tabular-nums" }}>{r.count}</span>
        </div>
      ))}
    </div>
  );
}

/** Complete add-to-cart history of one product (opened from the "Added to cart" column of Products). */
export default function CartHistoryDialog({ productId, productName, onClose }) {
  const [data, setData] = useState(null);
  const storeCurrency = useStoreCurrency();
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/products/cart-stats?productId=${encodeURIComponent(productId)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setError(json.error || "Could not load the cart history.");
        else setData(json);
      })
      .catch(() => { if (!cancelled) setError("Could not load the cart history."); });
    return () => { cancelled = true; };
  }, [productId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const s = data?.summary;

  return (
    <div className="wp-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="wp-modal" role="dialog" aria-modal="true" aria-labelledby="cart-history-title" style={{ maxWidth: 980 }}>
        <div className="wp-modal-head">
          <div style={{ minWidth: 0 }}>
            <h2 id="cart-history-title">Added to cart: {data?.product?.name || productName}</h2>
            <div className="wp-muted wp-small">
              {data?.trackingSince ? `Complete history since tracking started on ${formatDate(data.trackingSince)}.` : "Complete history."}
              {" "}Visitors who declined cookies are not counted.
            </div>
          </div>
          <button type="button" className="wp-btn" onClick={onClose} aria-label="Close"><X className="w-4 h-4" /></button>
        </div>

        <div className="wp-modal-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {error && <div className="wp-notice wp-notice-error" role="alert"><p>{error}</p></div>}

          {!data && !error && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
              {[1, 2, 3, 4].map((i) => <Skeleton key={i} height={64} />)}
            </div>
          )}

          {s && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                <Tile label="Added to cart" value={s.adds} hint={s.units !== s.adds ? `${s.units} units` : "all time"} />
                <Tile label="Last 7 / 30 days" value={`${s.adds7} / ${s.adds30}`} hint={s.lastAt ? `last ${timeAgo(s.lastAt)}` : "never"} />
                <Tile label="Shoppers" value={s.visitors} hint="different visitors" />
                <Tile label="Bought in same visit" value={s.purchasedAdds} hint={`${pct(s.purchasedAdds, s.adds)} of adds`} />
                <Tile label="Ordered (all orders)" value={s.orderedUnits} hint={`${s.orders} order${s.orders === 1 ? "" : "s"}`} />
                <Tile label="Removed from cart" value={s.removes} hint={pct(s.removes, s.adds) + " of adds"} />
              </div>

              {s.adds > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
                  <Breakdown title="Sizes" rows={s.bySize} total={s.adds} />
                  <Breakdown title="Traffic source" rows={s.bySource} total={s.adds} />
                  <Breakdown title="Device" rows={s.byDevice} total={s.adds} />
                  <Breakdown title="Country" rows={s.byCountry} total={s.adds} />
                </div>
              )}

              <div className="wp-table-wrap" style={{ overflowX: "auto" }}>
                <table className="wp-list-table">
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Size</th>
                      <th scope="col" className="wp-num">Qty</th>
                      <th scope="col" className="wp-num">Price</th>
                      <th scope="col">Shopper</th>
                      <th scope="col">Source</th>
                      <th scope="col">Device</th>
                      <th scope="col">Country</th>
                      <th scope="col">Added from</th>
                      <th scope="col">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.length === 0 ? (
                      <tr><td colSpan={10} className="wp-empty" style={{ padding: "14px 10px" }}>No one has added this product to the cart yet.</td></tr>
                    ) : data.events.map((r, i) => (
                      <tr key={i}>
                        <td style={{ whiteSpace: "nowrap" }} title={new Date(r.at).toISOString()}>{when(r.at)}</td>
                        <td>{r.variant || <span className="wp-muted">—</span>}</td>
                        <td className="wp-num">{r.quantity}</td>
                        <td className="wp-num" style={{ whiteSpace: "nowrap" }}>{r.price ? formatMoney(r.price, storeCurrency) : "—"}</td>
                        <td>{r.shopper}{r.shopper === "Guest" && r.visitor && <span className="wp-muted wp-small"> · {r.visitor}</span>}</td>
                        <td>{r.source}{r.campaign && <div className="wp-muted wp-small">{r.campaign}</div>}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{[r.device, r.browser].filter(Boolean).join(" · ") || "—"}</td>
                        <td>{r.country || "—"}</td>
                        <td className="wp-muted" style={{ wordBreak: "break-all" }}>{r.path || r.page || "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {r.purchased
                            ? <span className="wp-pill wp-st-published">Bought{r.orderNumber ? ` · ${r.orderNumber}` : ""}</span>
                            : <span className="wp-muted">Not bought</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.truncated && <p className="wp-muted wp-small">Showing the newest 500 adds; the totals above include all of them.</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
