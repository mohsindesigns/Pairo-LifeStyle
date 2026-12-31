"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { toast } from "react-hot-toast";
import { formatMoney } from "@/components/admin/ui";
import { plainAmount } from "@/lib/money";
import ThemedSelect from "@/components/ui/ThemedSelect";
import { quoteRefund, reservedQuantities } from "@/lib/refunds/calc";

const REASONS = [
  "Customer ordered wrong quantity",
  "Wrong product ordered",
  "Customer changed their mind",
  "Out of stock",
  "Damaged or defective",
  "Other",
];

/**
 * "Refund items" dialog on the admin order page. Admins (`canRefundNow`) refund straight away through Stripe;
 * other staff with "orders.refund_request" submit the same form as a request for an admin to approve.
 */
export default function RefundItemsDialog({ order, canRefundNow, onClose, onDone }) {
  const currency = order.financials?.currency || "USD";
  const money = (n) => formatMoney(n, currency);
  const reserved = useMemo(() => reservedQuantities(order), [order]);

  const rows = (order.items || []).map((item, i) => {
    const key = item._id ? String(item._id) : String(i);
    return { item, key, available: Math.max(0, (item.quantity || 0) - (reserved.get(key) || 0)) };
  });

  const [qty, setQty] = useState(() => Object.fromEntries(rows.map((r) => [r.key, 0])));
  const [includeShipping, setIncludeShipping] = useState(false);
  const [restock, setRestock] = useState(true);
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const selection = rows.filter((r) => qty[r.key] > 0).map((r) => ({ itemId: r.key, quantity: qty[r.key] }));
  const quote = quoteRefund(order, { items: selection, includeShipping, amount: customAmount === "" ? undefined : customAmount });
  const autoQuote = quoteRefund(order, { items: selection, includeShipping });
  const shippingLeft = Math.max(0, (order.financials?.shippingCost || 0) - (order.refunds || [])
    .filter((r) => ["Completed", "Pending", "Processing"].includes(r.status))
    .reduce((s, r) => s + (r.amounts?.shipping || 0), 0));
  const unitsSelected = selection.reduce((s, l) => s + l.quantity, 0);

  const setLineQty = (key, value, max) => setQty((q) => ({ ...q, [key]: Math.min(max, Math.max(0, value)) }));

  const submit = async () => {
    if (!quote.ok) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/orders/${order._id}/refunds`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: selection,
          includeShipping,
          amount: customAmount === "" ? undefined : Number(customAmount),
          reason,
          note,
          restock,
          notifyCustomer,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.error || "The refund didn't go through.");
        return;
      }
      if (data.executed) {
        toast.success(`Refunded ${money(data.refund?.amounts?.total)} through Stripe.`);
        if (data.emailError) toast.error(`Refund done, but the receipt email failed: ${data.emailError}`);
      } else {
        toast.success("Refund request sent to an admin for approval.");
      }
      onDone(data.order);
    } catch {
      setError("The refund didn't go through. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const total = quote.ok ? quote.amounts.total : 0;

  return (
    <div className="wp-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="wp-modal" role="dialog" aria-modal="true" aria-labelledby="refund-items-title" style={{ maxWidth: 860 }}>
        <div className="wp-modal-head">
          <div>
            <h2 id="refund-items-title">{canRefundNow ? "Refund items" : "Request item refund"}</h2>
            <div className="wp-muted wp-small">
              Order #{order.orderNumber} · Paid {money(order.financials?.total)}
              {order.payment?.refundedAmount > 0 ? ` · Already refunded ${money(order.payment.refundedAmount)}` : ""}
            </div>
          </div>
          <button type="button" className="wp-btn" aria-label="Close" onClick={onClose} disabled={submitting} style={{ border: 0, background: "transparent" }}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="wp-modal-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {!canRefundNow && (
            <div className="wp-notice wp-notice-warning" role="status">
              <p>You can&rsquo;t send refunds directly. This request goes to an admin, and no money moves until they approve it.</p>
            </div>
          )}

          <div style={{ overflowX: "auto", border: "1px solid #c3c4c7" }}>
            <table className="wp-list-table" style={{ border: 0 }}>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col" className="wp-num" style={{ textAlign: "right" }}>Price</th>
                  <th scope="col" className="wp-num" style={{ textAlign: "center" }}>Ordered</th>
                  <th scope="col" style={{ textAlign: "center" }}>Refund qty</th>
                  <th scope="col" className="wp-num" style={{ textAlign: "right" }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ item, key, available }) => {
                  const value = qty[key] || 0;
                  const done = (item.refundedQuantity || 0);
                  return (
                    <tr key={key} style={available === 0 ? { opacity: 0.55 } : undefined}>
                      <td>
                        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                          <div className="wp-thumb">{item.image && <img src={item.image} alt="" />}</div>
                          <div style={{ minWidth: 0 }}>
                            <div className="wp-strong">{item.name}</div>
                            {item.selectedVariant?.title && item.selectedVariant.title !== "Standard" && (
                              <div className="wp-muted wp-small">{item.selectedVariant.title}</div>
                            )}
                            {done > 0 && <div className="wp-small" style={{ color: "#7a5300" }}>{done} already refunded</div>}
                            {available < (item.quantity || 0) - done && (
                              <div className="wp-small" style={{ color: "#7a5300" }}>{(item.quantity || 0) - done - available} waiting on a refund request</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="wp-num">{money(item.priceAtPurchase)}</td>
                      <td style={{ textAlign: "center" }}>{item.quantity}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                          <button type="button" className="wp-btn" aria-label={`Refund one fewer ${item.name}`} disabled={value <= 0} onClick={() => setLineQty(key, value - 1, available)} style={{ minWidth: 30, padding: 0 }}>−</button>
                          <span className="wp-strong" style={{ minWidth: 22, textAlign: "center" }} aria-live="polite">{value}</span>
                          <button type="button" className="wp-btn" aria-label={`Refund one more ${item.name}`} disabled={value >= available} onClick={() => setLineQty(key, value + 1, available)} style={{ minWidth: 30, padding: 0 }}>+</button>
                          <span className="wp-muted wp-small">of {available}</span>
                        </div>
                      </td>
                      <td className="wp-num wp-strong">{money((item.priceAtPurchase || 0) * value)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 20 }}>
            <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
              <div>
                <label className="wp-label" htmlFor="refund-reason">Reason</label>
                <ThemedSelect id="refund-reason" className="wp-select" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: "100%" }}>
                  {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </ThemedSelect>
              </div>
              <label className="wp-check">
                <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} disabled={!unitsSelected} />
                <span>Put {unitsSelected || ""} {unitsSelected === 1 ? "item" : "items"} back in stock</span>
              </label>
              <label className="wp-check">
                <input type="checkbox" checked={includeShipping} onChange={(e) => setIncludeShipping(e.target.checked)} disabled={shippingLeft <= 0} />
                <span>Also refund shipping ({money(shippingLeft)})</span>
              </label>
              <label className="wp-check">
                <input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotifyCustomer(e.target.checked)} />
                <span>Email the customer a refund receipt (PDF)</span>
              </label>
              <div>
                <label className="wp-label" htmlFor="refund-note">Internal note (optional)</label>
                <textarea id="refund-note" className="wp-textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} placeholder="e.g. Customer emailed: meant to order 1 pc." />
              </div>
            </div>

            <div style={{ flex: "0 1 300px", background: "#f6f7f7", border: "1px solid #dcdcde", padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="wp-muted wp-small wp-strong" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>Refund summary</span>
              <SumRow label={`Items (${unitsSelected})`} value={money(autoQuote.amounts.items)} />
              {autoQuote.amounts.discount > 0 && <SumRow label="Discount share" value={`−${money(autoQuote.amounts.discount)}`} />}
              {autoQuote.amounts.tax > 0 && <SumRow label="Tax share" value={money(autoQuote.amounts.tax)} />}
              <SumRow label="Shipping" value={money(autoQuote.amounts.shipping)} />
              <div style={{ height: 1, background: "#c3c4c7", margin: "4px 0" }} />
              <SumRow label="Refund total" value={money(total)} strong />
              <div>
                <label className="wp-label wp-small" htmlFor="refund-custom">Change amount (optional)</label>
                <input
                  id="refund-custom"
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={quote.remainingBefore}
                  className="wp-input"
                  style={{ width: "100%" }}
                  placeholder={autoQuote.ok ? plainAmount(autoQuote.amounts.total, currency) : plainAmount(0, currency)}
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                />
              </div>
              <div className="wp-muted wp-small">
                Still refundable {money(quote.remainingBefore)}{quote.ok ? ` · left after this ${money(quote.remainingAfter)}` : ""}
              </div>
            </div>
          </div>

          {quote.ok ? (
            <div className="wp-notice wp-notice-info" role="status">
              <p>
                {canRefundNow
                  ? `${money(total)} goes back to the customer's original card through Stripe as soon as you confirm. It usually shows on their statement in 5–10 business days.`
                  : `Once an admin approves, ${money(total)} goes back to the customer's original card through Stripe automatically.`}
              </p>
            </div>
          ) : (selection.length || includeShipping || customAmount) ? (
            <p className="wp-desc" style={{ color: "#b32d2e" }} role="alert">{quote.error}</p>
          ) : null}
          {error && <p className="wp-desc" style={{ color: "#b32d2e" }} role="alert">{error}</p>}
        </div>

        <div className="wp-modal-foot">
          <button type="button" className="wp-btn" onClick={onClose} disabled={submitting}>Cancel</button>
          <button
            type="button"
            className="wp-btn wp-btn-primary"
            onClick={submit}
            disabled={!quote.ok || submitting}
            style={canRefundNow ? { background: "#b32d2e", borderColor: "#b32d2e" } : undefined}
          >
            {submitting ? "Working…" : canRefundNow ? `Refund ${money(total)} via Stripe` : "Submit for admin approval"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SumRow({ label, value, strong = false }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: strong ? 15 : 13, fontWeight: strong ? 600 : 400, color: strong ? "#1d2327" : "#3c434a" }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
