"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import { FileText, Download, Send } from "lucide-react";
import { formatMoney } from "@/components/admin/ui";
import { PreviewLink } from "@/components/ui/preview-panel";

const STATUS_STYLE = {
  Pending: { background: "#fcf9e8", color: "#7a5300", border: "1px solid #dba617" },
  Processing: { background: "#f0f6fc", color: "#135e96", border: "1px solid #72aee6" },
  Completed: { background: "#edfaef", color: "#2f6f1a", border: "1px solid #68de7c" },
  Rejected: { background: "#f6f7f7", color: "#50575e", border: "1px solid #c3c4c7" },
  Failed: { background: "#fcf0f1", color: "#b32d2e", border: "1px solid #f86368" },
};

export function RefundStatus({ status }) {
  return (
    <span className="wp-pill wp-pill-sm" style={STATUS_STYLE[status] || undefined}>
      {status === "Pending" ? "Awaiting approval" : status}
    </span>
  );
}

export function refundLinesText(refund) {
  if (!refund.items?.length) return refund.amounts?.shipping > 0 ? "Shipping" : refund.reason || "Amount refund";
  return refund.items.map((l) => `${l.quantity} × ${l.name}${l.variantTitle ? ` (${l.variantTitle})` : ""}`).join(", ");
}

/**
 * Refunds and refund requests on one order (admin order page). Admins approve / reject pending requests here;
 * completed refunds get a receipt to view, download or email to the customer.
 */
export default function OrderRefundsPanel({ order, canApprove, currentUserId, onOrderChange }) {
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [rejectNote, setRejectNote] = useState("");
  const refunds = (order.refunds || []).slice().reverse();
  if (!refunds.length) return null;
  const currency = order.financials?.currency || "USD";
  const money = (n) => formatMoney(n, currency);

  const review = async (refund, action, reviewNote = "") => {
    setBusy(`${refund._id}:${action}`);
    try {
      const res = await fetch(`/api/admin/orders/${order._id}/refunds/${refund._id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reviewNote }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || "Couldn't update the request.");
        return;
      }
      toast.success(action === "approve" ? `Approved — ${money(refund.amounts?.total)} refunded through Stripe.` : "Request rejected.");
      if (data.emailError) toast.error(`Refund done, but the receipt email failed: ${data.emailError}`);
      setRejecting(null);
      setRejectNote("");
      onOrderChange(data.order);
    } finally {
      setBusy(null);
    }
  };

  const emailReceipt = async (refund) => {
    setBusy(`${refund._id}:email`);
    try {
      const res = await fetch(`/api/admin/orders/${order._id}/refunds/${refund._id}/receipt`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || "Couldn't send the receipt.");
        return;
      }
      toast.success(`Receipt emailed to ${order.customer?.email}.`);
      onOrderChange(data.order);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="wp-postbox print:hidden" aria-labelledby="order-refunds-title">
      <div className="wp-postbox-head">
        <h2 id="order-refunds-title">Refunds</h2>
      </div>
      <div>
        {refunds.map((refund) => {
          const receiptUrl = `/api/admin/orders/${order._id}/refunds/${refund._id}/receipt`;
          const own = refund.requestedBy?.staffId && String(refund.requestedBy.staffId) === String(currentUserId);
          return (
            <div key={refund._id} style={{ padding: "12px", borderTop: "1px solid #dcdcde", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <span className="wp-strong">{refund.receiptNumber}</span>
                <RefundStatus status={refund.status} />
                {refund.source === "Stripe" && <span className="wp-muted wp-small">made in Stripe dashboard</span>}
                <span className="wp-spacer" style={{ flex: 1 }} />
                <span className="wp-strong">{money(refund.amounts?.total)}</span>
              </div>
              <div className="wp-small">{refundLinesText(refund)}</div>
              <div className="wp-muted wp-small">
                {refund.reason && <>Reason: {refund.reason} · </>}
                Requested by {refund.requestedBy?.name || "—"}{refund.requestedBy?.roleName ? ` (${refund.requestedBy.roleName})` : ""}
                {refund.requestedAt ? ` · ${new Date(refund.requestedAt).toLocaleString()}` : ""}
                {refund.reviewedBy?.name && refund.status !== "Pending" && <> · {refund.status === "Rejected" ? "Rejected" : "Approved"} by {refund.reviewedBy.name}</>}
                {refund.restockedAt && <> · restocked</>}
              </div>
              {refund.note && <div className="wp-small" style={{ fontStyle: "italic" }}>&ldquo;{refund.note}&rdquo;</div>}
              {refund.reviewNote && <div className="wp-small">Admin note: {refund.reviewNote}</div>}
              {refund.status === "Failed" && refund.failureReason && <div className="wp-small" style={{ color: "#b32d2e" }}>{refund.failureReason}</div>}

              {refund.status === "Completed" && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 }}>
                  <PreviewLink className="wp-btn" href={receiptUrl} title="Refund receipt"><FileText size={14} aria-hidden="true" /> View receipt</PreviewLink>
                  <a className="wp-btn" href={`${receiptUrl}?download=1`}><Download size={14} aria-hidden="true" /> Download PDF</a>
                  <button type="button" className="wp-btn" disabled={busy === `${refund._id}:email` || !order.customer?.email} onClick={() => emailReceipt(refund)}>
                    <Send size={14} aria-hidden="true" /> {busy === `${refund._id}:email` ? "Sending…" : refund.receiptSentAt ? "Email again" : "Email to customer"}
                  </button>
                  {refund.receiptSentAt && (
                    <span className="wp-muted wp-small">Emailed {new Date(refund.receiptSentAt).toLocaleString()}</span>
                  )}
                </div>
              )}

              {refund.status === "Pending" && canApprove && !own && (
                rejecting === String(refund._id) ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 4 }}>
                    <label className="wp-label" htmlFor={`reject-${refund._id}`} style={{ margin: 0 }}>Reason for rejecting</label>
                    <input id={`reject-${refund._id}`} className="wp-input" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} style={{ flex: "1 1 200px" }} />
                    <button type="button" className="wp-btn" style={{ borderColor: "#b32d2e", color: "#b32d2e" }} disabled={!!busy} onClick={() => review(refund, "reject", rejectNote)}>Reject request</button>
                    <button type="button" className="wp-btn" disabled={!!busy} onClick={() => setRejecting(null)}>Cancel</button>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                    <button type="button" className="wp-btn wp-btn-primary" disabled={!!busy} onClick={() => review(refund, "approve")}>
                      {busy === `${refund._id}:approve` ? "Refunding…" : `Approve & refund ${money(refund.amounts?.total)}`}
                    </button>
                    <button type="button" className="wp-btn" style={{ borderColor: "#b32d2e", color: "#b32d2e" }} disabled={!!busy} onClick={() => setRejecting(String(refund._id))}>Reject</button>
                  </div>
                )
              )}
              {refund.status === "Pending" && (!canApprove || own) && (
                <div className="wp-muted wp-small">{own && canApprove ? "You made this request, so another admin has to approve it." : "Waiting for an admin to approve."}</div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
